import { Body, Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import { BaseController } from '@fsiaonma/elpis/nest';
import { ReportFormatError } from '../../evidence/report';
import { generateAnalysisPdf, PdfExportError } from '../../export/pdf-export';
import { RepoError } from '../../repo/errors';
import { AnalysisService } from './analysis.service';
import { AnalysisMeta, AnalysisStore } from './analysis.store';
import { ProgressEvent, ProgressHub } from './progress';

/** How often a line is sent to a watcher when nothing happens, so that the connection is not taken for dead. */
const KEEP_ALIVE_MS = 15_000;

/** The parts of the request and response that the progress stream uses. */
interface StreamRequest {
  on(event: 'close', listener: () => void): unknown;
}
interface StreamResponse {
  setHeader(name: string, value: string): unknown;
  flushHeaders?(): void;
  write(chunk: string | Buffer): unknown;
  end(chunk?: string | Buffer): unknown;
  json(body: unknown): unknown;
}

const DEFAULT_PAGE_SIZE = 50;

/** The elpis front end shows the server's message only for this code (app/pages/common/curl.js). */
const BUSINESS_ERROR = 50000;

function toPositiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** A row of the list page: the stored meta plus display fields. */
function toRow(meta: AnalysisMeta) {
  let commit = '-';
  if (meta.commit) {
    commit = meta.commit.slice(0, 7);
    if (meta.dirty === true) {
      commit += ' + local changes';
    } else if (meta.dirty === null) {
      commit += ' (changes unknown)';
    }
  }
  return {
    ...meta,
    commitShort: commit,
    detail: meta.error ? meta.error.message : '',
  };
}

/**
 * Follows the elpis schema-view contract: `GET {api}/list` returns rows in
 * `data` and the count in `metadata.total`; `POST {api}` creates.
 */
@Controller('api/proj/analysis')
export class AnalysisController extends BaseController {
  constructor(
    private readonly analysisStore: AnalysisStore,
    private readonly analysisService: AnalysisService,
    private readonly progress: ProgressHub,
  ) {
    super();
  }

  @Get('list')
  async getList(@Query('page') pageRaw?: string, @Query('size') sizeRaw?: string) {
    const page = toPositiveInt(pageRaw, 1);
    const size = toPositiveInt(sizeRaw, DEFAULT_PAGE_SIZE);

    const all = await this.analysisStore.list();
    const list = all.slice((page - 1) * size, page * size).map(toRow);

    return this.success(list, { total: all.length, page, size });
  }

  /**
   * One analysis and its report (when ready). Used by the report page.
   * Registered after `list` so that path does not capture the word "list".
   */
  @Get(':id')
  async getOne(@Param('id') id: string) {
    const meta = await this.analysisStore.get(id);
    if (!meta) {
      return this.fail('Analysis not found.', BUSINESS_ERROR);
    }
    try {
      const report = await this.analysisStore.getReport(id);
      return this.success({ meta: toRow(meta), report });
    } catch (error) {
      if (error instanceof ReportFormatError) {
        return this.fail(error.message, BUSINESS_ERROR);
      }
      throw error;
    }
  }

  /** What one agent run of an analysis did, step by step; `data` is null when no copy was kept. Used by the trace page. */
  @Get(':id/run/:runId')
  async getRun(@Param('id') id: string, @Param('runId') runId: string) {
    const run = await this.analysisStore.getRun(id, runId);
    // Null, not a failure: the page then looks for the elpis trace of an older run.
    return this.success(run);
  }

  /**
   * Export a RAG-friendly, single-column PDF containing the report, all claims,
   * rejected claims, cited code snippets, agent run summaries, and key docs/configs
   * from the local snapshot.
   */
  @Get(':id/pdf')
  async exportPdf(@Param('id') id: string, @Query('lang') langRaw: string | undefined, @Res() response: StreamResponse) {
    const meta = await this.analysisStore.get(id);
    if (!meta) {
      response.json(this.fail('Analysis not found.', BUSINESS_ERROR));
      return;
    }
    try {
      const report = await this.analysisStore.getReport(id);
      if (!report) {
        response.json(this.fail('Report is not ready yet.', BUSINESS_ERROR));
        return;
      }
      const { buffer, filename } = await generateAnalysisPdf(
        this.analysisStore,
        id,
        meta,
        report as unknown as Record<string, any>,
        langRaw,
      );
      response.setHeader('Content-Type', 'application/pdf');
      response.setHeader('Content-Length', String(buffer.byteLength));
      response.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename.replaceAll('"', '')}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      );
      response.setHeader('Cache-Control', 'no-store');
      response.end(buffer);
    } catch (error) {
      if (error instanceof PdfExportError) {
        response.json({ ...this.fail(error.message, BUSINESS_ERROR), errorCode: error.code });
        return;
      }
      if (error instanceof ReportFormatError) {
        response.json(this.fail(error.message, BUSINESS_ERROR));
        return;
      }
      throw error;
    }
  }

  /**
   * Progress of an analysis as a stream of server-sent events, with the
   * three event names elpis streams with: `step` (a stage changed state),
   * `delta` (something happened inside the running stage), `done` (the
   * analysis ended). It starts with where every stage stands now, so a page
   * can join at any time. For an analysis that is over it sends the stages
   * as recorded and `done`, then closes.
   */
  @Get(':id/events')
  async events(@Param('id') id: string, @Req() request: StreamRequest, @Res() response: StreamResponse) {
    const open = (): void => {
      response.setHeader('Content-Type', 'text/event-stream');
      response.setHeader('Cache-Control', 'no-cache, no-transform');
      response.setHeader('Connection', 'keep-alive');
      response.setHeader('X-Accel-Buffering', 'no');
      response.flushHeaders?.();
    };
    const send = (event: ProgressEvent): void => {
      response.write(`event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`);
    };

    // Looked at before anything is awaited: a running analysis cannot end between this and the subscription.
    const live = this.progress.snapshot(id);
    if (!live) {
      const meta = await this.analysisStore.get(id);
      if (!meta) {
        response.json(this.fail('Analysis not found.', BUSINESS_ERROR));
        return;
      }
      open();
      for (const stage of meta.progress ?? []) {
        send({ event: 'step', data: stage });
      }
      send({
        event: 'done',
        data: {
          // "running" without being live: the record is about to be updated, or the server restarted.
          status: meta.status === 'running' ? 'failed' : meta.status,
          ...(meta.error ? { error: meta.error } : {}),
        },
      });
      response.end();
      return;
    }

    open();
    for (const stage of live.stages) {
      send({ event: 'step', data: stage });
    }
    if (live.activity) {
      send({ event: 'delta', data: live.activity });
    }
    let closed = false;
    const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), KEEP_ALIVE_MS);
    const close = (): void => {
      if (closed) {
        return;
      }
      closed = true;
      clearInterval(keepAlive);
      unsubscribe?.();
      response.end();
    };
    const unsubscribe = this.progress.subscribe(id, (event) => {
      send(event);
      if (event.event === 'done') {
        close();
      }
    });
    request.on('close', close);
  }

  /** Stop a running analysis. What was ready by then is kept. */
  @Post(':id/cancel')
  async cancel(@Param('id') id: string) {
    const meta = await this.analysisStore.get(id);
    if (!meta) {
      return this.fail('Analysis not found.', BUSINESS_ERROR);
    }
    return this.success({ stopping: this.analysisService.cancel(id), status: meta.status });
  }

  /**
   * Give a finished report its second language (`npm run translate`). For
   * reports written before there were two. Answers when it is done.
   */
  @Post(':id/translate')
  async translate(@Param('id') id: string) {
    try {
      return this.success(await this.analysisService.addSecondLanguage(id));
    } catch (error) {
      if (error instanceof RepoError) {
        return { ...this.fail(error.message, BUSINESS_ERROR), errorCode: error.code };
      }
      throw error;
    }
  }

  /** Start an analysis. Returns at once; progress is read from the list. */
  @Post()
  async create(@Body() body: { input?: unknown; language?: unknown } | undefined) {
    const input = body?.input;
    if (typeof input !== 'string') {
      return this.fail('Enter a GitHub repository URL or a local directory path.', BUSINESS_ERROR);
    }
    // The language the report is written in. English unless Chinese is asked for.
    const language = body?.language === 'zh' ? 'zh' : 'en';

    try {
      return this.success(toRow(await this.analysisService.create(input, language)));
    } catch (error) {
      if (error instanceof RepoError) {
        return { ...this.fail(error.message, BUSINESS_ERROR), errorCode: error.code };
      }
      throw error;
    }
  }
}
