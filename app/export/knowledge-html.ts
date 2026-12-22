/**
 * Build a single-column, clean, searchable HTML document containing everything
 * known about an analysis (report sections, all claims, rejected claims, cited
 * code snippets, agent run summaries, and optional snapshot documentation /
 * config files).
 *
 * The layout is intentionally tailored for PDF text extractors such as
 * `elpis-rag` (`pdf-parse` + `getTextContent`):
 *   - pure vector text (no rasterised charts or decorative SVGs),
 *   - single-column linear flow (no multi-column grids that fuse columns),
 *   - page breaks before major chapters so per-page chunking aligns cleanly
 *     with topic boundaries and produces accurate page citations,
 *   - no running headers/footers that pollute every page's extracted text,
 *   - repository name and section/entity context repeated inside each block so
 *     isolated retrieved chunks remain self-contained.
 *
 * Zero Node dependencies: imported both by the backend PDF renderer
 * (`app/export/pdf-export.ts`) and by the browser print fallback / static
 * gallery (`app/pages/dashboard/report/pdf-export.js`).
 */

export type KnowledgeLanguage = 'en' | 'zh';

export interface KnowledgeExtraFile {
  path: string;
  category: 'doc' | 'config';
  lines?: number;
  size: number;
  truncated?: boolean;
  content: string;
}

export interface KnowledgeSnapshotInfo {
  branch?: string | null;
  commit?: string | null;
  contentDigest?: string | null;
  dirty?: boolean | null;
  totals?: { files?: number; lines?: number; textFiles?: number; textBytes?: number };
  skipped?: { sensitive?: number; symlinks?: number; other?: number };
  files?: Array<{ path: string; kind?: string; lines?: number; size?: number }>;
}

export interface KnowledgeRun {
  runId: string;
  agentName?: string;
  output?: string;
  steps?: unknown[];
}

export interface KnowledgeInput {
  meta?: Record<string, any> | null;
  report: Record<string, any>;
  runs?: KnowledgeRun[];
  snapshot?: KnowledgeSnapshotInfo | null;
  extraFiles?: KnowledgeExtraFile[];
  language?: KnowledgeLanguage;
}

const MAX_TREE_FILES = 1500;
const MAX_INLINE_DEP_EDGES = 1500;
const MAX_TOP_HUB_FILES = 200;
const MAX_STATIC_CLAIMS_IN_APPENDIX = 1000;

function esc(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtNum(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '0';
}

function fmtPct(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0%';
  return `${(n * 100).toFixed(n > 0 && n < 0.01 ? 1 : 0)}%`;
}

function fmtDuration(ms: unknown): string {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '-';
  const sec = Math.round(n / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${min}m ${rem}s` : `${min}m`;
}

function fmtBytes(bytes: unknown): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '-';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function slugifyName(name: string): string {
  const slug = String(name || 'report')
    .toLowerCase()
    .replaceAll(/[^a-z0-9._-]+/g, '-')
    .replaceAll(/^[-.]+|[-.]+$/g, '');
  return slug || 'report';
}

export function knowledgePdfFilename(repoName: string, commit?: string | null): string {
  const base = slugifyName(repoName);
  const short = commit ? `-${String(commit).slice(0, 7)}` : '';
  return `${base}${short}-knowledge.pdf`;
}

function makeTranslator(report: Record<string, any>, lang: KnowledgeLanguage) {
  const baseLang: KnowledgeLanguage = report?.language === 'zh' ? 'zh' : 'en';
  const trans = lang !== baseLang ? report?.translations?.[lang] : null;
  const altLang: KnowledgeLanguage = lang === 'zh' ? 'en' : 'zh';
  const altTrans = altLang !== baseLang ? report?.translations?.[altLang] : null;

  const claimText = (claim: any): string => {
    if (!claim) return '';
    return (trans?.claims?.[claim.id] as string | undefined) || String(claim.text ?? '');
  };

  const labelText = (claimId: string | undefined, fallback: string): string => {
    if (claimId && trans?.labels?.[claimId]) return String(trans.labels[claimId]);
    return fallback;
  };

  /** Include the alternate language in parentheses when distinct, boosting cross-lingual RAG recall. */
  const bilingualLabel = (claimId: string | undefined, rawFallback: string): string => {
    const primary = labelText(claimId, rawFallback);
    const secondary = claimId
      ? (altLang === baseLang ? rawFallback : (altTrans?.labels?.[claimId] as string | undefined))
      : undefined;
    if (secondary && secondary.trim() && secondary.trim().toLowerCase() !== primary.trim().toLowerCase()) {
      return `${primary} (${secondary})`;
    }
    return primary;
  };

  const stepTitle = (step: any): string => {
    if (!step) return '';
    return (trans?.steps?.[step.id]?.title as string | undefined) || String(step.title ?? '');
  };

  const stepNote = (step: any): string => {
    if (!step) return '';
    return (trans?.steps?.[step.id]?.note as string | undefined) || String(step.note ?? '');
  };

  const isZh = lang === 'zh';
  const L = (zh: string, en: string) => (isZh ? zh : en);

  return { baseLang, hasTranslation: Boolean(trans), claimText, labelText, bilingualLabel, stepTitle, stepNote, isZh, L };
}

function formatEvidenceList(evidence: any[]): string {
  if (!Array.isArray(evidence) || evidence.length === 0) return '';
  const items = evidence.map((ev) => {
    const loc =
      ev.startLine !== undefined
        ? ev.endLine !== undefined && ev.endLine !== ev.startLine
          ? `${ev.file}:${ev.startLine}-${ev.endLine}`
          : `${ev.file}:${ev.startLine}`
        : String(ev.file ?? '');
    const quote = ev.quote ? ` — "${String(ev.quote).trim()}"` : '';
    return `<li><code>${esc(loc)}</code>${esc(quote)}</li>`;
  });
  return `<ul class="ev-list">${items.join('')}</ul>`;
}

function stripNodePrefix(id: string): string {
  return String(id || '').replace(/^[a-z]:/, '');
}

function renderTree(root: any, maxFiles: number): { lines: string[]; totalFiles: number; truncated: boolean } {
  const lines: string[] = [];
  let shownFiles = 0;
  let totalFiles = 0;
  let truncated = false;

  const walk = (node: any, depth: number) => {
    if (!node) return;
    const indent = '  '.repeat(depth);
    if (node.type === 'directory') {
      const label = depth === 0 ? `${node.name || '.'}/` : `${node.name}/`;
      const metaParts: string[] = [];
      if (node.files !== undefined) metaParts.push(`${node.files} files`);
      if (node.lines !== undefined) metaParts.push(`${node.lines} lines`);
      lines.push(`${indent}${label}${metaParts.length ? ` (${metaParts.join(', ')})` : ''}`);
      const children = Array.isArray(node.children) ? node.children : [];
      for (const child of children) {
        walk(child, depth + 1);
      }
    } else if (node.type === 'file') {
      totalFiles += 1;
      if (shownFiles < maxFiles) {
        shownFiles += 1;
        const metaParts: string[] = [];
        if (node.language) metaParts.push(node.language);
        if (node.lines !== undefined) metaParts.push(`${node.lines} lines`);
        lines.push(`${indent}${node.name}${metaParts.length ? ` [${metaParts.join(', ')}]` : ''}`);
      } else {
        truncated = true;
      }
    }
  };

  walk(root, 0);
  return { lines, totalFiles, truncated };
}

function renderRunMeta(run: any, runDetail: KnowledgeRun | undefined, L: (zh: string, en: string) => string): string {
  if (!run && !runDetail) return '';
  const parts: string[] = [];
  if (run?.model) parts.push(`${L('模型', 'Model')}: ${esc(run.model)}`);
  if (run?.endpoint) parts.push(`${L('服务地址', 'Endpoint')}: ${esc(run.endpoint)}`);
  if (run?.modelCalls !== undefined) parts.push(`${L('调用次数', 'Model calls')}: ${fmtNum(run.modelCalls)}`);
  if (run?.usage?.totalTokens) {
    parts.push(
      `Tokens: ${fmtNum(run.usage.totalTokens)} (${L('输入', 'in')} ${fmtNum(run.usage.inputTokens)}, ${L('输出', 'out')} ${fmtNum(run.usage.outputTokens)})`,
    );
  }
  if (run?.durationMs !== undefined) parts.push(`${L('耗时', 'Duration')}: ${fmtDuration(run.durationMs)}`);
  if (run?.runId) parts.push(`Run ID: ${esc(run.runId)}`);
  const summaryHtml = runDetail?.output
    ? `<p class="run-output"><strong>${L('Agent 总结', 'Agent Summary')}:</strong> ${esc(runDetail.output)}</p>`
    : '';
  const metaHtml = parts.length ? `<p class="meta-line">${parts.join(' | ')}</p>` : '';
  return `<div class="note-box">${metaHtml}${summaryHtml}</div>`;
}

export function buildKnowledgeHtml(input: KnowledgeInput): string {
  const { meta, report, runs = [], snapshot = null, extraFiles = [] } = input;
  const lang: KnowledgeLanguage = input.language === 'zh' ? 'zh' : 'en';
  const { claimText, labelText, bilingualLabel, stepTitle, stepNote, L } = makeTranslator(report, lang);

  const repoName = String(report?.repo?.name || meta?.repoName || 'Repository');
  const repoUrl = report?.repo?.url || (meta?.source === 'github' ? meta?.input : '');
  const commit = report?.repo?.commit || meta?.commit || '';
  const shortCommit = commit ? String(commit).slice(0, 7) : '';
  const createdAt = report?.createdAt || meta?.createdAt || '';
  const tag = `[${repoName}]`;

  const claimsById = new Map<string, any>();
  for (const c of Array.isArray(report?.claims) ? report.claims : []) {
    claimsById.set(c.id, c);
  }
  const graphsById = new Map<string, any>();
  for (const g of Array.isArray(report?.graphs) ? report.graphs : []) {
    graphsById.set(g.id, g);
  }
  const runsById = new Map<string, KnowledgeRun>();
  for (const r of runs) {
    if (r?.runId) runsById.set(r.runId, r);
  }

  const coveredClaimIds = new Set<string>();
  const sections = report?.sections || {};
  const stats = report?.stats || {};
  const claimStats = stats.claims || {};

  // 1. Overview & Metadata
  const overviewRows: Array<[string, string]> = [
    [L('仓库名称', 'Repository'), repoName],
    ...(repoUrl ? [[L('仓库地址', 'URL'), String(repoUrl)] as [string, string]] : []),
    [L('来源类型', 'Source'), String(report?.repo?.source || meta?.source || '-')],
    ...(snapshot?.branch ? [[L('分支', 'Branch'), String(snapshot.branch)] as [string, string]] : []),
    ...(commit ? [[L('Commit', 'Commit'), `${commit}${report?.repo?.dirty ? ' (dirty)' : ''}`] as [string, string]] : []),
    ...(report?.repo?.contentDigest ? [[L('内容摘要', 'Content Digest'), String(report.repo.contentDigest)] as [string, string]] : []),
    [L('分析 ID', 'Analysis ID'), String(report?.id || meta?.id || '-')],
    [L('生成时间', 'Analysed At'), String(createdAt || '-')],
    [L('耗时', 'Duration'), fmtDuration(stats.durationMs)],
    ...(stats.usage?.totalTokens
      ? [[L('Token 消耗', 'Tokens'), `${fmtNum(stats.usage.totalTokens)} (${L('输入', 'in')} ${fmtNum(stats.usage.inputTokens)}, ${L('输出', 'out')} ${fmtNum(stats.usage.outputTokens)})`] as [string, string]]
      : []),
    [
      L('结论统计', 'Claims'),
      `static: ${fmtNum(claimStats.static)}, inferred: ${fmtNum(claimStats.inferred)}, verified: ${fmtNum(claimStats.verified)}, rejected: ${fmtNum(stats.rejected)}`,
    ],
  ];

  const structTotals = sections.structure?.data?.totals || snapshot?.totals;
  if (structTotals) {
    overviewRows.push([
      L('代码规模', 'Size'),
      `${fmtNum(structTotals.directories)} ${L('个目录', 'directories')}, ${fmtNum(structTotals.files)} ${L('个文件', 'files')}, ${fmtNum(structTotals.lines)} ${L('行', 'lines')}`,
    ]);
  }
  if (snapshot?.skipped) {
    const sk = snapshot.skipped;
    overviewRows.push([
      L('快照跳过', 'Snapshot Skipped'),
      `sensitive: ${fmtNum(sk.sensitive)}, symlinks: ${fmtNum(sk.symlinks)}, other: ${fmtNum(sk.other)}`,
    ]);
  }

  const stageLines = Array.isArray(meta?.progress)
    ? meta.progress
        .map((p: any) => {
          const dur =
            p.startedAt && p.endedAt
              ? ` (${fmtDuration(Date.parse(p.endedAt) - Date.parse(p.startedAt))})`
              : '';
          return `<li>${esc(p.key)}: ${esc(p.state)}${esc(dur)}</li>`;
        })
        .join('')
    : '';

  const agentOutputsHtml = runs
    .filter((r) => r?.output)
    .map(
      (r) =>
        `<div class="entry"><h3>${esc(tag)} ${L('分析 Agent 总结', 'Agent Summary')}: ${esc(r.agentName || r.runId)}</h3><p>${esc(r.output)}</p></div>`,
    )
    .join('');

  const tocItems = [
    L('1. 总览与元数据', '1. Overview & Metadata'),
    L('2. 技术栈与清单文件', '2. Technology Stack & Manifests'),
    L('3. 目录结构与文件索引', '3. Repository Structure & File Index'),
    L('4. 架构设计：组件与关系', '4. Architecture: Components & Relations'),
    L('5. 核心业务流程', '5. Core Business Flows'),
    L('6. 模块依赖关系', '6. Module Dependencies'),
    L('7. 启动与开发指南', '7. Setup & Development Guide'),
    L('8. 结论索引与未采纳项', '8. Claims Index & Rejected Claims'),
    L('9. 引用源码片段', '9. Cited Code Snippets'),
  ];
  if (extraFiles.length > 0) {
    tocItems.push(L('10. 仓库文档与关键配置（快照原文）', '10. Repository Documentation & Key Configs'));
  }

  const chapter1 = `
    <section class="chapter cover">
      <h1>${esc(repoName)} — ${L('代码库知识库文档', 'Repository Knowledge Base')}</h1>
      <p class="subtitle">${L(
        '由 elpis-repomap 自动生成，专用于 RAG 知识库检索（如 elpis-rag）。所有静态结论由程序解析，所有推断结论均附带经过校验的源码行号与引文。',
        'Generated by elpis-repomap for RAG knowledge-base ingestion (e.g. elpis-rag). Static claims were parsed directly from code; inferred claims include verified file-line citations.',
      )}</p>
      <p class="meta-line"><strong>${L('章节目录', 'Contents')}:</strong> ${tocItems.map(esc).join(' · ')}</p>
      <h2>${L('1. 总览与元数据', '1. Overview & Metadata')}</h2>
      <ul class="kv-list">
        ${overviewRows.map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`).join('')}
      </ul>
      ${stageLines ? `<h3>${L('分析阶段', 'Pipeline Stages')}</h3><ul class="compact-list">${stageLines}</ul>` : ''}
      ${agentOutputsHtml}
    </section>
  `;

  // 2. Stack
  let chapter2 = '';
  const stackSec = sections.stack;
  if (stackSec?.status === 'ready' && stackSec.data) {
    const sd = stackSec.data;
    const langsHtml = (sd.languages || [])
      .map((l: any) => `<li>${esc(l.name)} (${esc(l.type || '-')}) — ${fmtPct(l.share)}</li>`)
      .join('');
    const itemsHtml = (sd.items || [])
      .map((item: any) => {
        const claim = item.claimId ? claimsById.get(item.claimId) : null;
        if (claim) coveredClaimIds.add(claim.id);
        const ver = item.version ? ` v${item.version}` : '';
        const text = claim ? claimText(claim) : '';
        return `
          <div class="entry">
            <p><strong>${esc(tag)} ${esc(item.name)}${esc(ver)}</strong> [${esc(item.category || '-')}, ${esc(item.scope || '-')}]</p>
            ${text ? `<p>${esc(text)}</p>` : ''}
            ${claim?.evidence ? formatEvidenceList(claim.evidence) : ''}
          </div>
        `;
      })
      .join('');
    const manifestsHtml = (sd.manifests || [])
      .map((m: any) => `<li><code>${esc(m.file)}</code> (${esc(m.ecosystem || '-')}${m.name ? `, name: ${esc(m.name)}` : ''})</li>`)
      .join('');
    chapter2 = `
      <section class="chapter">
        <h2>${L('2. 技术栈与清单文件', '2. Technology Stack & Manifests')} — ${esc(repoName)}</h2>
        ${langsHtml ? `<h3>${L('语言分布', 'Languages')}</h3><ul class="compact-list">${langsHtml}</ul>` : ''}
        ${manifestsHtml ? `<h3>${L('清单文件', 'Manifests')} (${fmtNum(sd.manifestCount ?? sd.manifests?.length)})</h3><ul class="compact-list">${manifestsHtml}</ul>` : ''}
        ${itemsHtml ? `<h3>${L('检测到的技术项', 'Detected Stack Items')}</h3>${itemsHtml}` : ''}
      </section>
    `;
  } else {
    chapter2 = `
      <section class="chapter">
        <h2>${L('2. 技术栈与清单文件', '2. Technology Stack & Manifests')} — ${esc(repoName)}</h2>
        <p>${esc(stackSec?.reason || L('不可用', 'Unavailable'))}</p>
      </section>
    `;
  }

  // 3. Structure
  let chapter3 = '';
  const structSec = sections.structure;
  if (structSec?.status === 'ready' && structSec.data?.root) {
    const totals = structSec.data.totals || {};
    const tree = renderTree(structSec.data.root, MAX_TREE_FILES);
    const truncNote = tree.truncated
      ? `<p class="note-line">${L(
          `注：仓库共 ${fmtNum(tree.totalFiles)} 个文件，为控制 PDF 体积仅展开前 ${fmtNum(MAX_TREE_FILES)} 个文件；所有目录节点均已保留。`,
          `Note: ${fmtNum(tree.totalFiles)} files total; showing the first ${fmtNum(MAX_TREE_FILES)} files to keep PDF size manageable. All directories are listed.`,
        )}</p>`
      : '';
    chapter3 = `
      <section class="chapter">
        <h2>${L('3. 目录结构与文件索引', '3. Repository Structure & File Index')} — ${esc(repoName)}</h2>
        <p>${esc(tag)} ${L('总计', 'Total')}: ${fmtNum(totals.directories)} ${L('个目录', 'directories')}, ${fmtNum(totals.files)} ${L('个文件', 'files')}, ${fmtNum(totals.lines)} ${L('行代码/文本', 'lines')}.</p>
        ${truncNote}
        <pre class="code-block">${esc(tree.lines.join('\n'))}</pre>
      </section>
    `;
  } else {
    chapter3 = `
      <section class="chapter">
        <h2>${L('3. 目录结构与文件索引', '3. Repository Structure & File Index')} — ${esc(repoName)}</h2>
        <p>${esc(structSec?.reason || L('不可用', 'Unavailable'))}</p>
      </section>
    `;
  }

  // 4. Architecture
  let chapter4 = '';
  const archSec = sections.architecture;
  if (archSec?.status === 'ready' && archSec.data) {
    const ad = archSec.data;
    const graph = graphsById.get(ad.graphId) || Array.from(graphsById.values()).find((g) => g.kind === 'architecture');
    const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
    const edges = Array.isArray(graph?.edges) ? graph.edges : [];
    const nodeLabelMap = new Map<string, string>();
    for (const n of nodes) {
      nodeLabelMap.set(n.id, bilingualLabel(n.claimId, String(n.label || n.id)));
    }
    const componentsHtml = nodes
      .map((n: any, idx: number) => {
        const claim = n.claimId ? claimsById.get(n.claimId) : null;
        if (claim) coveredClaimIds.add(claim.id);
        const title = nodeLabelMap.get(n.id) || n.label || n.id;
        return `
          <div class="entry">
            <h3>4.1.${idx + 1} ${esc(tag)} ${L('组件', 'Component')}: ${esc(title)}</h3>
            <p class="meta-line">ID: ${esc(n.id)}${n.claimId ? ` | Claim: ${esc(n.claimId)}` : ''} | ${L('来源', 'Source')}: ${esc(claim?.source || 'inferred')}</p>
            ${claim ? `<p>${esc(claimText(claim))}</p>` : ''}
            ${claim?.evidence ? formatEvidenceList(claim.evidence) : ''}
          </div>
        `;
      })
      .join('');
    const relationsHtml = edges
      .map((e: any, idx: number) => {
        const claim = e.claimId ? claimsById.get(e.claimId) : null;
        if (claim) coveredClaimIds.add(claim.id);
        const from = nodeLabelMap.get(e.from) || e.from;
        const to = nodeLabelMap.get(e.to) || e.to;
        const rel = labelText(e.claimId, String(e.label || '->'));
        return `
          <div class="entry">
            <p><strong>4.2.${idx + 1} ${esc(tag)}</strong> ${esc(from)} <strong>--[${esc(rel)}]--&gt;</strong> ${esc(to)}</p>
            ${claim ? `<p>${esc(claimText(claim))}</p>` : ''}
            ${claim?.evidence ? formatEvidenceList(claim.evidence) : ''}
          </div>
        `;
      })
      .join('');
    const archRunDetail = ad.run?.runId ? runsById.get(ad.run.runId) : undefined;
    chapter4 = `
      <section class="chapter">
        <h2>${L('4. 架构设计：组件与关系', '4. Architecture: Components & Relations')} — ${esc(repoName)}</h2>
        <p>${esc(tag)} ${L('共识别', 'Identified')} ${fmtNum(ad.components ?? nodes.length)} ${L('个核心组件', 'components')}, ${fmtNum(ad.relations ?? edges.length)} ${L('条组件关系', 'relations')}.</p>
        ${renderRunMeta(ad.run, archRunDetail, L)}
        <h3>${L('4.1 架构组件', '4.1 Components')}</h3>
        ${componentsHtml || `<p>${L('无组件记录', 'No components')}</p>`}
        <h3>${L('4.2 组件间关系', '4.2 Relations')}</h3>
        ${relationsHtml || `<p>${L('无关系记录', 'No relations')}</p>`}
      </section>
    `;
  } else {
    chapter4 = `
      <section class="chapter">
        <h2>${L('4. 架构设计：组件与关系', '4. Architecture: Components & Relations')} — ${esc(repoName)}</h2>
        <p>${esc(archSec?.reason || L('不可用（可能未配置模型 API Key）', 'Unavailable (model API key may not be configured)'))}</p>
      </section>
    `;
  }

  // 5. Core Business Flows
  let chapter5 = '';
  const flowsSec = sections.flows;
  if (flowsSec?.status === 'ready' && flowsSec.data) {
    const fd = flowsSec.data;
    const flowsRunDetail = fd.run?.runId ? runsById.get(fd.run.runId) : undefined;
    const flowsHtml = (fd.flows || [])
      .map((flow: any, fIdx: number) => {
        const flowClaim = flow.claimId ? claimsById.get(flow.claimId) : null;
        if (flowClaim) coveredClaimIds.add(flowClaim.id);
        const flowTitle = bilingualLabel(flow.claimId, String(flow.title || flow.id));
        const fg = graphsById.get(flow.graphId);
        const nodes = Array.isArray(fg?.nodes) ? fg.nodes : [];
        const stepsHtml = nodes
          .map((n: any) => {
            const sc = n.claimId ? claimsById.get(n.claimId) : null;
            if (sc) coveredClaimIds.add(sc.id);
            const sLabel = bilingualLabel(n.claimId, String(n.label || n.id));
            return `
              <div class="entry">
                <p><strong>${esc(tag)} [${esc(flowTitle)}]</strong> ${esc(sLabel)}</p>
                ${sc ? `<p>${esc(claimText(sc))}</p>` : ''}
                ${sc?.evidence ? formatEvidenceList(sc.evidence) : ''}
              </div>
            `;
          })
          .join('');
        return `
          <div class="flow-block">
            <h3>5.${fIdx + 1} ${esc(tag)} ${L('流程', 'Flow')}: ${esc(flowTitle)}</h3>
            <p class="meta-line">ID: ${esc(flow.id)} | ${L('步骤数', 'Steps')}: ${fmtNum(flow.steps ?? nodes.length)} | ${L('缺口', 'Gaps')}: ${fmtNum(flow.gaps ?? 0)}</p>
            ${flowClaim ? `<p>${esc(claimText(flowClaim))}</p>` : ''}
            ${flowClaim?.evidence ? formatEvidenceList(flowClaim.evidence) : ''}
            ${stepsHtml}
          </div>
        `;
      })
      .join('');
    chapter5 = `
      <section class="chapter">
        <h2>${L('5. 核心业务流程', '5. Core Business Flows')} — ${esc(repoName)}</h2>
        <p>${esc(tag)} ${L('共梳理', 'Documented')} ${fmtNum(fd.flows?.length ?? 0)} ${L('条核心业务流程', 'core flows')}.</p>
        ${renderRunMeta(fd.run, flowsRunDetail, L)}
        ${flowsHtml || `<p>${L('无流程记录', 'No flows')}</p>`}
      </section>
    `;
  } else {
    chapter5 = `
      <section class="chapter">
        <h2>${L('5. 核心业务流程', '5. Core Business Flows')} — ${esc(repoName)}</h2>
        <p>${esc(flowsSec?.reason || L('不可用', 'Unavailable'))}</p>
      </section>
    `;
  }

  // 6. Dependencies
  let chapter6 = '';
  const depSec = sections.dependencies;
  if (depSec?.status === 'ready' && depSec.data) {
    const dd = depSec.data;
    const depGraph = graphsById.get(dd.graphId) || Array.from(graphsById.values()).find((g) => g.kind === 'dependencies');
    const edges = Array.isArray(depGraph?.edges) ? depGraph.edges : [];
    const externals = Array.isArray(dd.externals) ? [...dd.externals].sort((a, b) => (b.importers || 0) - (a.importers || 0)) : [];
    const unresolved = Array.isArray(dd.unresolved) ? dd.unresolved : [];

    const importsByFile = new Map<string, string[]>();
    const importedByFile = new Map<string, string[]>();
    for (const e of edges) {
      if (e.claimId) coveredClaimIds.add(e.claimId);
      const from = stripNodePrefix(e.from);
      const to = stripNodePrefix(e.to);
      if (!importsByFile.has(from)) importsByFile.set(from, []);
      importsByFile.get(from)!.push(to);
      if (!importedByFile.has(to)) importedByFile.set(to, []);
      importedByFile.get(to)!.push(from);
    }

    const allFiles = Array.from(new Set([...importsByFile.keys(), ...importedByFile.keys()])).sort();
    let internalHtml = '';
    if (edges.length <= MAX_INLINE_DEP_EDGES) {
      internalHtml = allFiles
        .map((file) => {
          const out = (importsByFile.get(file) || []).sort();
          const inc = (importedByFile.get(file) || []).sort();
          return `<div class="entry"><p><strong>${esc(tag)} <code>${esc(file)}</code></strong></p>${
            out.length ? `<p class="dep-line">${L('依赖 (imports)', 'Imports')} (${out.length}): ${out.map((x) => `<code>${esc(x)}</code>`).join(', ')}</p>` : ''
          }${
            inc.length ? `<p class="dep-line">${L('被依赖 (imported by)', 'Imported by')} (${inc.length}): ${inc.map((x) => `<code>${esc(x)}</code>`).join(', ')}</p>` : ''
          }</div>`;
        })
        .join('');
    } else {
      // Directory-level dependency summary + top hub files for large repositories
      const dirEdges = new Map<string, number>();
      const topDir = (p: string) => {
        const parts = p.split('/');
        return parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts.length > 1 ? parts[0] : '.';
      };
      for (const e of edges) {
        const a = topDir(stripNodePrefix(e.from));
        const b = topDir(stripNodePrefix(e.to));
        if (a !== b) {
          const key = `${a} -> ${b}`;
          dirEdges.set(key, (dirEdges.get(key) || 0) + 1);
        }
      }
      const dirLines = Array.from(dirEdges.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 300)
        .map(([k, count]) => `<li><code>${esc(k)}</code> (${count})</li>`)
        .join('');
      const hubs = allFiles
        .map((f) => ({ file: f, inCount: (importedByFile.get(f) || []).length, outCount: (importsByFile.get(f) || []).length }))
        .sort((a, b) => b.inCount + b.outCount - (a.inCount + a.outCount))
        .slice(0, MAX_TOP_HUB_FILES)
        .map((h) => `<li><code>${esc(h.file)}</code> — ${L('被引用', 'in')}: ${h.inCount}, ${L('引用', 'out')}: ${h.outCount}</li>`)
        .join('');
      internalHtml = `
        <p class="note-line">${L(
          `注：内部依赖边共 ${fmtNum(edges.length)} 条，超过明细阈值（${fmtNum(MAX_INLINE_DEP_EDGES)}），此处输出目录级依赖矩阵与前 ${fmtNum(MAX_TOP_HUB_FILES)} 个核心枢纽文件。`,
          `Note: ${fmtNum(edges.length)} internal dependency edges exceed the inline cap (${fmtNum(MAX_INLINE_DEP_EDGES)}); showing directory-level edges and the top ${fmtNum(MAX_TOP_HUB_FILES)} hub files.`,
        )}</p>
        <h4>${L('目录级依赖汇总', 'Directory-Level Dependencies')}</h4>
        <ul class="compact-list">${dirLines}</ul>
        <h4>${L('核心枢纽文件', 'Top Hub Files')}</h4>
        <ul class="compact-list">${hubs}</ul>
      `;
    }

    const extHtml = externals
      .map((x: any) => `<li><code>${esc(x.name)}</code> (${fmtNum(x.importers)} ${L('处引用', 'importers')})</li>`)
      .join('');
    const unresHtml = unresolved
      .slice(0, 300)
      .map((u: any) => `<li><code>${esc(u.file)}:${esc(u.line)}</code> → <code>${esc(u.specifier)}</code></li>`)
      .join('');

    chapter6 = `
      <section class="chapter">
        <h2>${L('6. 模块依赖关系', '6. Module Dependencies')} — ${esc(repoName)}</h2>
        <p>${esc(tag)} ${L('分析文件', 'Files')}: ${fmtNum(dd.files)} | ${L('内部引用', 'Internal imports')}: ${fmtNum(dd.imports?.internal)} | ${L('外部引用', 'External imports')}: ${fmtNum(dd.imports?.external)}${
          Array.isArray(dd.adapters) && dd.adapters.length ? ` | ${L('解析器', 'Adapters')}: ${esc(dd.adapters.join(', '))}` : ''
        }</p>
        ${extHtml ? `<h3>${L('6.1 外部依赖', '6.1 External Dependencies')} (${fmtNum(externals.length)})</h3><ul class="compact-list">${extHtml}</ul>` : ''}
        ${unresHtml ? `<h3>${L('6.2 未解析引用', '6.2 Unresolved Imports')} (${fmtNum(unresolved.length)})</h3><ul class="compact-list">${unresHtml}</ul>` : ''}
        <h3>${L('6.3 内部文件依赖', '6.3 Internal Dependencies')} (${fmtNum(edges.length)})</h3>
        ${internalHtml || `<p>${L('无内部依赖边', 'No internal dependency edges')}</p>`}
      </section>
    `;
  } else {
    chapter6 = `
      <section class="chapter">
        <h2>${L('6. 模块依赖关系', '6. Module Dependencies')} — ${esc(repoName)}</h2>
        <p>${esc(depSec?.reason || L('不可用', 'Unavailable'))}</p>
      </section>
    `;
  }

  // 7. Setup Guide
  let chapter7 = '';
  const setupSec = sections.setup;
  if (setupSec?.status === 'ready' && setupSec.data) {
    const sd = setupSec.data;
    const metaParts: string[] = [];
    if (sd.ecosystem) metaParts.push(`${L('生态', 'Ecosystem')}: ${sd.ecosystem}`);
    if (sd.packageManager) metaParts.push(`${L('包管理器', 'Package Manager')}: ${sd.packageManager}`);
    if (sd.nodeRequirement) metaParts.push(`Node: ${sd.nodeRequirement}`);
    if (sd.pythonRequirement) metaParts.push(`Python: ${sd.pythonRequirement}`);
    if (sd.goRequirement) metaParts.push(`Go: ${sd.goRequirement}`);
    if (sd.javaRequirement) metaParts.push(`Java: ${sd.javaRequirement}`);

    const stepsHtml = (sd.steps || [])
      .map((step: any, idx: number) => {
        const sc = step.claimId ? claimsById.get(step.claimId) : null;
        if (sc) coveredClaimIds.add(sc.id);
        const title = stepTitle(step);
        const note = stepNote(step);
        return `
          <div class="entry">
            <h3>7.${idx + 1} ${esc(tag)} ${esc(title)}${step.kind ? ` [${esc(step.kind)}]` : ''}</h3>
            ${step.command ? `<pre class="code-block">$ ${esc(step.command)}</pre>` : ''}
            ${note ? `<p>${esc(note)}</p>` : ''}
            ${sc ? `<p>${esc(claimText(sc))}</p>` : ''}
            ${sc?.evidence ? formatEvidenceList(sc.evidence) : ''}
          </div>
        `;
      })
      .join('');
    chapter7 = `
      <section class="chapter">
        <h2>${L('7. 启动与开发指南', '7. Setup & Development Guide')} — ${esc(repoName)}</h2>
        ${metaParts.length ? `<p class="meta-line">${esc(tag)} ${esc(metaParts.join(' | '))}</p>` : ''}
        ${stepsHtml || `<p>${L('无启动步骤', 'No setup steps')}</p>`}
      </section>
    `;
  } else {
    chapter7 = `
      <section class="chapter">
        <h2>${L('7. 启动与开发指南', '7. Setup & Development Guide')} — ${esc(repoName)}</h2>
        <p>${esc(setupSec?.reason || L('不可用', 'Unavailable'))}</p>
      </section>
    `;
  }

  // 8. Remaining Claims & Rejected Claims
  const remainingClaims = (Array.isArray(report?.claims) ? report.claims : []).filter((c: any) => !coveredClaimIds.has(c.id));
  const shownRemaining = remainingClaims.slice(0, MAX_STATIC_CLAIMS_IN_APPENDIX);
  const remainingHtml = shownRemaining
    .map(
      (c: any) =>
        `<div class="entry"><p><strong>${esc(tag)} [${esc(c.source)}] <code>${esc(c.id)}</code></strong>: ${esc(claimText(c))}</p>${
          c.evidence ? formatEvidenceList(c.evidence) : ''
        }</div>`,
    )
    .join('');

  const rejected = Array.isArray(report?.rejected) ? report.rejected : [];
  const rejectedHtml = rejected
    .map((r: any) => {
      const reasons = (r.reasons || []).map((x: any) => `${x.code}: ${x.message}`).join('; ');
      return `
        <div class="entry rejected-entry">
          <p><strong>${esc(tag)} [REJECTED / ${L('非事实', 'NOT FACT')}] <code>${esc(r.id || '-')}</code></strong> (${esc(r.section || '-')})</p>
          ${r.text ? `<p>${esc(r.text)}</p>` : ''}
          ${reasons ? `<p class="meta-line">${L('拒绝原因', 'Reasons')}: ${esc(reasons)}</p>` : ''}
        </div>
      `;
    })
    .join('');

  const chapter8 = `
    <section class="chapter">
      <h2>${L('8. 结论索引与未采纳项', '8. Claims Index & Rejected Claims')} — ${esc(repoName)}</h2>
      <p>${esc(tag)} ${L('报告共含结论', 'Total claims')}: ${fmtNum(report?.claims?.length ?? 0)}（${L('前文已展开', 'covered above')} ${fmtNum(coveredClaimIds.size)}，${L('此处补充其余', 'remaining listed here')} ${fmtNum(remainingClaims.length)}）。</p>
      ${
        remainingClaims.length > MAX_STATIC_CLAIMS_IN_APPENDIX
          ? `<p class="note-line">${L(`注：仅展示前 ${fmtNum(MAX_STATIC_CLAIMS_IN_APPENDIX)} 条补充结论。`, `Note: showing first ${fmtNum(MAX_STATIC_CLAIMS_IN_APPENDIX)} remaining claims.`)}</p>`
          : ''
      }
      ${remainingHtml}
      <h3>${L('被拒绝 / 未采纳的结论（非事实，仅供参考）', 'Rejected Claims (NOT FACT, for audit only)')} (${fmtNum(rejected.length)})</h3>
      ${rejectedHtml || `<p>${L('无被拒绝的结论。', 'No rejected claims.')}</p>`}
    </section>
  `;

  // 9. Cited Code Snippets
  const snippets = Array.isArray(report?.snippets) ? report.snippets : [];
  const snippetsHtml = snippets
    .map((s: any, idx: number) => {
      const start = Number(s.startLine) || 1;
      const numbered = (Array.isArray(s.lines) ? s.lines : [])
        .map((line: string, i: number) => `${String(start + i).padStart(4, ' ')} | ${line}`)
        .join('\n');
      return `
        <div class="entry">
          <h3>9.${idx + 1} ${esc(tag)} <code>${esc(s.file)}:${esc(s.startLine)}-${esc(s.endLine)}</code></h3>
          <pre class="code-block">${esc(numbered)}</pre>
        </div>
      `;
    })
    .join('');

  const chapter9 = `
    <section class="chapter">
      <h2>${L('9. 引用源码片段', '9. Cited Code Snippets')} — ${esc(repoName)}</h2>
      <p>${esc(tag)} ${L('以下为报告证据引用的全部源码原文片段（共', 'Verbatim source excerpts cited by report evidence (total')} ${fmtNum(snippets.length)}${L(' 段）。', ').')}</p>
      ${snippetsHtml || `<p>${L('无源码片段。', 'No code snippets.')}</p>`}
    </section>
  `;

  // 10. Optional Snapshot Docs & Key Configs
  let chapter10 = '';
  if (extraFiles.length > 0) {
    const filesHtml = extraFiles
      .map((f, idx) => {
        const catLabel = f.category === 'doc' ? L('文档', 'Doc') : L('配置/清单', 'Config/Manifest');
        const trunc = f.truncated ? ` | ${L('已截断', 'truncated')}` : '';
        return `
          <div class="entry">
            <h3>10.${idx + 1} ${esc(tag)} [${catLabel}] <code>${esc(f.path)}</code></h3>
            <p class="meta-line">${L('大小', 'Size')}: ${fmtBytes(f.size)}${f.lines !== undefined ? ` | ${fmtNum(f.lines)} ${L('行', 'lines')}` : ''}${trunc}</p>
            <pre class="code-block">${esc(f.content)}</pre>
          </div>
        `;
      })
      .join('');
    chapter10 = `
      <section class="chapter">
        <h2>${L('10. 仓库文档与关键配置（快照原文）', '10. Repository Documentation & Key Configs')} — ${esc(repoName)}</h2>
        <p>${esc(tag)} ${L(
          `以下文件直接取自本次分析的本地快照（已自动排除 .env、密钥等敏感文件），共收录 ${fmtNum(extraFiles.length)} 个文件，为知识库提供更丰富的背景原料。`,
          `Taken directly from this analysis snapshot (sensitive files such as .env and keys are excluded). ${fmtNum(extraFiles.length)} files included for richer RAG context.`,
        )}</p>
        ${filesHtml}
      </section>
    `;
  }

  const title = `${repoName}${shortCommit ? ` (${shortCommit})` : ''} · Knowledge Base`;

  return `<!DOCTYPE html>
<html lang="${lang === 'zh' ? 'zh-CN' : 'en'}">
<head>
  <meta charset="utf-8">
  <title>${esc(title)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 15mm 14mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Helvetica Neue", Arial, sans-serif;
      font-size: 9.5pt;
      line-height: 1.5;
    }
    .chapter {
      break-before: page;
      page-break-before: always;
    }
    .chapter.cover {
      break-before: auto;
      page-break-before: auto;
    }
    h1 {
      font-size: 18pt;
      line-height: 1.25;
      margin: 0 0 8pt;
      padding-bottom: 6pt;
      border-bottom: 1.5pt solid #1f2937;
    }
    h2 {
      font-size: 13pt;
      line-height: 1.3;
      margin: 14pt 0 6pt;
      padding-bottom: 3pt;
      border-bottom: 0.8pt solid #9ca3af;
      break-after: avoid;
      page-break-after: avoid;
    }
    h3 {
      font-size: 10.5pt;
      line-height: 1.35;
      margin: 10pt 0 4pt;
      break-after: avoid;
      page-break-after: avoid;
    }
    h4 {
      font-size: 9.5pt;
      margin: 8pt 0 3pt;
      break-after: avoid;
    }
    p {
      margin: 0 0 5pt;
      overflow-wrap: anywhere;
    }
    .subtitle {
      color: #374151;
      font-size: 9.5pt;
      margin-bottom: 8pt;
    }
    .meta-line {
      color: #4b5563;
      font-size: 8.5pt;
      margin-bottom: 4pt;
    }
    .note-line {
      color: #4b5563;
      font-size: 8.5pt;
      font-style: italic;
      margin-bottom: 6pt;
    }
    .note-box {
      border-left: 2pt solid #6b7280;
      padding: 4pt 8pt;
      margin: 6pt 0 10pt;
      background: #f9fafb;
    }
    .run-output {
      margin-top: 3pt;
      color: #1f2937;
    }
    .entry {
      margin: 0 0 8pt;
      padding-bottom: 5pt;
      border-bottom: 0.4pt solid #e5e7eb;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .rejected-entry {
      border-left: 2pt solid #b91c1c;
      padding-left: 6pt;
    }
    .flow-block {
      margin-bottom: 12pt;
    }
    ul {
      margin: 0 0 6pt;
      padding-left: 16pt;
    }
    li {
      margin: 0 0 2pt;
      overflow-wrap: anywhere;
    }
    .ev-list {
      font-size: 8.5pt;
      color: #374151;
      margin-top: 2pt;
    }
    .dep-line {
      font-size: 8.5pt;
      margin-bottom: 2pt;
    }
    code {
      font-family: "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      font-size: 8.2pt;
      background: #f3f4f6;
      padding: 0 2pt;
      border-radius: 2pt;
    }
    pre.code-block {
      font-family: "SFMono-Regular", Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
      font-size: 7.5pt;
      line-height: 1.38;
      background: #f9fafb;
      border: 0.5pt solid #d1d5db;
      padding: 5pt 6pt;
      margin: 3pt 0 6pt;
      white-space: pre-wrap;
      word-break: break-word;
      overflow-wrap: anywhere;
    }
  </style>
</head>
<body>
  ${chapter1}
  ${chapter2}
  ${chapter3}
  ${chapter4}
  ${chapter5}
  ${chapter6}
  ${chapter7}
  ${chapter8}
  ${chapter9}
  ${chapter10}
</body>
</html>
`;
}
