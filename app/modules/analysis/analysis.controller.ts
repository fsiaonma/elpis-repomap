import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { BaseController } from '@fsiaonma/elpis/nest';
import { ReportFormatError } from '../../evidence/report';
import { RepoError } from '../../repo/errors';
import { AnalysisService } from './analysis.service';
import { AnalysisMeta, AnalysisStore } from './analysis.store';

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
