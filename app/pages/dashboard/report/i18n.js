// The language of the report page, the replay page and an exported report.
//
// A report is analysed once and can be read in English or in Chinese. The
// reader picks the language on the page; the choice is kept in the browser.
// Two things change with it:
//   - the words of the page itself (`t`), from the two tables below;
//   - the texts of the report (`localize`), from `report.translations`.
// Evidence, code, paths, commands, ids and names of technologies stay as
// they are in both.

import { ref } from 'vue';

export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '中文' },
];

const STORAGE_KEY = 'repomap.language';

function initialLanguage() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'en' || stored === 'zh') {
      return stored;
    }
  } catch {
    // No storage (private mode, file://): fall back to English.
  }
  return 'en';
}

function syncDocumentLang(value) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = value === 'zh' ? 'zh-CN' : 'en';
  }
}

/** The language the page is shown in: `en` or `zh` (defaults to English). */
export const lang = ref(typeof window !== 'undefined' ? initialLanguage() : 'en');
syncDocumentLang(lang.value);

export function setLang(next) {
  if (next !== 'en' && next !== 'zh') {
    return;
  }
  lang.value = next;
  syncDocumentLang(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // The choice then lasts until the page is closed.
  }
}

const plural = (count, one, many) => (Number(count) === 1 ? one : many);

const en = {
  'common.close': 'Close',
  'source.static': 'static',
  'source.inferred': 'inferred',
  'source.verified': 'verified',

  // header & list page
  'nav.home': 'Back to analyses list',
  'nav.breadcrumb': 'Page path',
  'crumb.report': 'Report',
  'list.title': 'Analyses',
  'list.subtitle': 'Onboarding reports you can verify: every arrow cites a line of code, every setup step shows where it was read.',
  'list.new': 'New analysis',
  'list.open': 'Open',
  'list.col.repoName': 'Repository',
  'list.col.source': 'Source',
  'list.col.commitShort': 'Commit',
  'list.col.status': 'Status',
  'list.col.detail': 'Detail',
  'list.col.createdAt': 'Created',
  'list.col.actions': 'Actions',

  // new analysis drawer
  'new.title': 'New analysis',
  'new.intro': 'Give it a repository. That is the only thing it asks for.',
  'new.label': 'Repository',
  'new.placeholder': 'GitHub URL or local path',
  'new.github': 'GitHub',
  'new.local': 'Local',
  'new.note': 'The code is read first by programs, then by a model. The report opens at once and fills in as each part is ready.',
  'new.cancel': 'Cancel',
  'new.start': 'Start analysis',
  'new.startedTitle': 'Analysis started',
  'new.startedMessage': 'Started',

  // report page
  'report.nav': 'Parts of this report',
  'report.status.running': 'running',
  'report.status.done': 'done',
  'report.status.failed': 'failed',
  'report.status.cancelled': 'stopped',
  'report.failed': 'Analysis failed',
  'report.running': 'Running… This page refreshes automatically.',
  'report.missing': 'Report is missing.',
  'report.exportPdf': 'Export PDF',
  'report.exportingPdf': 'Exporting…',
  'report.exportPdfHint': 'Export a single-column, RAG-ready PDF containing the full report, claims, code snippets, run summaries, and key repo docs/configs.',
  'report.exportPdfDownloaded': 'Knowledge-base PDF downloaded.',
  'report.exportPdfPrintHint': 'In the print dialog, choose "Save as PDF" and disable headers and footers for cleaner RAG ingestion.',
  'report.exportPdfFallback': 'Local headless Chrome was not found; opened the browser print dialog instead ("Save as PDF").',
  'report.exportPdfFailed': 'PDF export failed: {message}',
  'report.legend.static': '{count} read from the code by a program',
  'report.legend.inferred': '{count} concluded by a model, each citing code that a program checked',
  'report.legend.verified': '{count} confirmed by running',
  'report.legend.rejected': '{count} rejected, not shown as fact',
  'report.single': 'This report was written in {language} only, before reports came in two languages. The page is shown in the language you chose; the texts of the report stay as written. Analyse the repository again to get both.',
  'report.untranslated': ({ count }) =>
    `${count} ${plural(count, 'text', 'texts')} written by the model ${plural(count, 'has', 'have')} no translation and ${plural(count, 'is', 'are')} shown as written.`,
  'language.en': 'English',
  'language.zh': 'Chinese',
  'translation.by': 'Second language: what the model wrote was translated into {language} by',
  'translation.byUnknown': 'Second language: what the model wrote was translated into {language} by a model',
  'translation.sentTo': 'For this the texts of its conclusions, not the files of the repository, were sent to',
  'translation.code': 'The rest of the {language} text is written by code, without a model.',
  'section.stack': 'Technology stack',
  'section.structure': 'Directory structure',
  'section.architecture': 'System architecture',
  'section.dependencies': 'Module dependencies',
  'section.flows': 'Core business flows',
  'section.setup': 'Setup guide',
  'section.status.pending': 'pending',
  'section.status.unavailable': 'unavailable',
  'section.status.failed': 'failed',
  'section.pending': 'A model is writing this part. It appears here when it is ready.',
  'deps.summary': '{files} files · {internal} internal imports · {external} external',

  // technology stack
  'stack.languageMeta': '{files} files · {lines} lines',
  'stack.empty': 'No stack items',
  'stack.column.name': 'Technology',
  'stack.column.category': 'Category',
  'stack.column.version': 'Version',
  'stack.column.scope': 'Scope',
  'stack.column.evidence': 'Evidence',
  'stack.scope.primary': 'primary',
  'stack.scope.auxiliary': 'auxiliary',

  // directory structure
  'structure.summary': '{files} files · {lines} lines · {directories} directories',
  'structure.directory': '{files} files · {lines} lines',
  'structure.lines': '{lines} lines',
  'structure.kind.file': 'file',
  'structure.kind.binary': 'binary',
  'structure.kind.oversized': 'oversized',

  // parts written by a model
  'model.ended.timeout': 'The model run was stopped at the time limit. What it had submitted by then is shown.',
  'model.ended.max-iterations': 'The model used up its steps. What it had submitted by then is shown.',
  'model.ended.error': ({ error }) => `The model run failed part-way${error ? ` (${error})` : ''}. What it had submitted by then is shown.`,
  'model.checked': ({ accepted, corrected }) =>
    `(${accepted} accepted${corrected ? `, ${corrected} of them after a correction` : ''})`,
  'arch.failed': 'The model run did not produce an architecture.',
  'arch.components': 'components',
  'arch.relations': 'relations.',
  'arch.summary': 'A model concluded these from the code; a program checked every citation',
  'flows.failed': 'The model run did not produce a flow.',
  'flows.count': ({ count }) => plural(count, 'flow', 'flows'),
  'flows.summary': ', each followed through the code from its entry point. A model read the code and wrote the steps; a program checked every citation',
  'flows.notRun': 'Nothing here was run: a flow says what the code would do, step by step.',
  'flows.incomplete': ({ count }) =>
    `${count} more ${plural(count, 'flow was', 'flows were')} submitted but ${plural(count, 'is', 'are')} not shown: the first step, or all but one step, did not pass the check.`,
  'flows.steps': '{count} steps',
  'flows.entry': 'Where it starts',
  'flows.gaps': ({ count }) =>
    `${plural(count, 'A step', `${count} steps`)} in between did not pass the check and ${plural(count, 'is', 'are')} left out. No arrow is drawn across the gap.`,

  // setup guide
  'setup.failed': 'The setup guide could not be produced.',
  'setup.summary': 'The steps are read from what the repository declares',
  'setup.manager.node': 'package manager',
  'setup.manager.python': 'installed with',
  'setup.manager.go': 'toolchain',
  'setup.manager.java': 'built with',
  'setup.summaryEnd': 'Each step shows where it was read.',
  'setup.why': 'Where this comes from',

  // under a part written by a model
  'run.readBy': 'Read by',
  'run.modelCalls': '· {count} model calls',
  'run.skillCalls': '· {count} skill calls',
  'run.tokens': '· {total} tokens ({input} in, {output} out)',
  'run.replay': 'Replay the run',
  'run.sentTo': 'The code the model read was sent to',
  'run.service.own': ', the model service set in your configuration.',
  'run.service.static': ', the model service set in the configuration of whoever produced this report.',
  'run.rejected': ({ count }) =>
    `${count} submitted ${plural(count, 'claim was', 'claims were')} rejected and ${plural(count, 'is', 'are')} not shown as fact`,
  'run.rejectedTag': 'rejected',
  'duration.seconds': '{seconds} s',
  'duration.minutes': '{minutes} min {seconds} s',

  // evidence panel
  'evidence.title': 'Evidence',
  'evidence.edgeTitle': 'Edge evidence',
  'evidence.imports': 'This edge stands for {count} imports between files of the two sides. Each one has its own line of code:',
  'evidence.more': 'and {count} more; open one of the two directories in the graph to see them.',
  'evidence.allImports': '← All {count} imports of this edge',
  'evidence.fileTitle': 'Imports of this file',
  'evidence.fileImports': 'This file is linked to others by {count} imports: first what it imports, then what imports it. Each one has its own line of code:',
  'evidence.fileMore': 'and {count} more; the directory view above shows them folder by folder.',
  'evidence.fileAllImports': '← All {count} imports of this file',
  'evidence.none': 'No claim is attached to this selection.',
  'evidence.inferred': 'A model concluded this. The lines below are the ones it cited; a program checked that they exist and contain what it quoted.',
  'evidence.trace': 'See how the model got here',
  'evidence.github': 'View on GitHub',
  'evidence.fileOnly': 'This claim cites a file without a specific line range.',
  'evidence.openFile': 'Open the file',

  // diagrams
  'graph.hint': 'Click a box or an arrow to see the code behind it.',
  'flow.hint': 'Each column is a file the flow passes through; the steps run from top to bottom, each on the file it lands in. Click a step or an arrow to see the code behind it, point at a file to see its steps. Pinch, or hold ⌘ / Ctrl and scroll, to zoom; drag to move.',
  'flow.play': 'Play',
  'flow.stop': 'Stop',
  'iso.hint': 'Each block is a component, each moving line a relation, in the colour of the component it starts at; what the others rest on stands nearest. Point at a block to see what its relations say, click a block or a line to see the code behind it. Pinch, or hold ⌘ / Ctrl and scroll, to zoom; drag to move.',
  'graph.copy': 'Copy Mermaid',
  'graph.copied': 'Copied',
  'graph.copyFailed': 'Could not copy',
  'graph.exportSvg': 'Export SVG',
  'graph.fit': 'Fit',
  'graph.fullscreen': 'Full screen',
  'graph.exitFullscreen': 'Exit full screen',
  'deps.hint': 'Click an edge to open its import evidence.',
  'deps.grouped': '{count} files are linked by imports, too many to draw at once: they are shown one directory at a time. Click a directory to open it, an edge to see the imports it stands for.',
  'deps.all': 'All',
  'section.galaxy': 'Dependency map',
  'galaxy.hint': 'Every file that imports or is imported is a dot, every import a line; colours are directories. The files most others are linked to are named. Point at or near a file to light up what it is linked to, click to see its imports and their code. To see less, search for a file: the map then shows only that file and the files linked to it; empty the search box to see all files again. Pinch, or hold ⌘ / Ctrl and scroll, to zoom; drag to move.',
  'galaxy.search': 'Search for a file to see only what is around it',
  'galaxy.allFiles': 'Back to all files',
  'galaxy.showAside': 'Show tests and examples ({count})',
  'galaxy.hideAside': 'Hide tests and examples ({count})',
  'galaxy.hidden': '{count} tests and examples not shown',
  'galaxy.around': 'Only this file and the files linked to it:',
  'galaxy.ways': 'it imports {out}, {into} import it',
  'galaxy.twoHops': 'Also what those are linked to',
  'galaxy.oneHop': 'Only what it is linked to',
  'galaxy.narrow': 'Show only what is around it',
  'galaxy.exportPng': 'Export PNG',
  'galaxy.motionOn': 'Motion on',
  'galaxy.motionOff': 'Motion off',
  'galaxy.waiting': 'Drawn when scrolled into view.',
  'galaxy.summary': '{files} files · {links} links between files · {imports} imports',
  'galaxy.fileLinks': 'linked to {count} files',
  'galaxy.otherGroup': 'other directories',
  'galaxy.rootGroup': 'top level',
  'deps.elsewhere': 'elsewhere',

  // progress
  'progress.stage.fetch': 'Fetch the repository',
  'progress.stage.static': 'Read the code: stack, structure, dependencies, setup guide',
  'progress.stage.architecture': 'Architecture, written by a model',
  'progress.stage.flows': 'Core flows, written by a model',
  'progress.stage.translate': 'Second language of what the model wrote',
  'progress.stage.assemble': 'Write the report',
  'progress.title': 'Analysing: stage {current} of {total}',
  'progress.cancelled': 'Stopped. The parts that were ready are shown below.',
  'progress.unfinished': 'The analysis did not finish.',
  'progress.stop': 'Stop',
  'progress.stopping': 'Stopping…',
  'progress.state.done': 'Done',
  'progress.state.running': 'Running',
  'progress.state.failed': 'Failed',
  'progress.state.skipped': 'Skipped',
  'progress.state.stopped': 'Stopped',
  'progress.state.pending': 'Waiting',
  'progress.activity': ({ modelCalls, skillCalls }) =>
    `${modelCalls} model ${plural(modelCalls, 'call', 'calls')} · ${skillCalls} ${plural(skillCalls, 'read', 'reads')}`,
  'progress.now': '· now:',
  'progress.translate.partial': 'Some texts were not translated; they are shown as written.',

  // replay of a model run
  'trace.back': '← Report',
  'trace.title': 'Model run',
  'trace.agent': 'agent',
  'trace.modelCalls': '· {count} model calls',
  'trace.skillCalls': '· {count} skill calls',
  'trace.tokens': '· {count} tokens',
  'trace.run': '· run',
  'trace.intro': 'Everything the model did in this run, in order: what it asked for, what it was given, what it submitted and what the checker answered, as elpis recorded it while it happened.',
  'trace.recorded': 'What the model was told and what it answered is shown as recorded, in the language it was written in.',
  'trace.task': 'Task given to the model',
  'trace.step': 'Step {number}',
  'trace.usage': '{input} tokens in, {output} out',
  'trace.hit': 'this claim was submitted here',
  'trace.related': 'a file this claim cites',
  'trace.callFailed': 'failed',
  'trace.show': 'Show details',
  'trace.hide': 'Hide details',
  'trace.asked': 'Asked for',
  'trace.given': 'Was given',
  'trace.error': 'Error',
  'trace.closing': "The model's closing message (not part of the report)",
  'trace.noRun': 'No run was given.',
  'trace.notFound': 'The record of this run was not found. Traces are kept in the data directory of the server that ran the analysis.',
  'trace.claimMissing': 'Claim {claim} was not found in this run.',
  'trace.claimAt': ({ claim, steps }) =>
    `Claim ${claim} was submitted in ${steps.map((step) => `step ${step}`).join(', ')}. The steps that read the files it cites are marked.`,
  'trace.summary.claims': ({ count, ids }) => `${count} ${plural(count, 'claim', 'claims')}: ${ids}`,
  'trace.summary.translations': ({ count }) => `${count} ${plural(count, 'translation', 'translations')}`,
  'trace.summary.lines': ' lines {start}–{end}',
  'trace.summary.end': 'end',
  'trace.summary.in': ' in {path}',
  'trace.summary.top': '(top level)',
  'trace.result.lines': '(lines {start}–{end} of {total})',
  'trace.result.more': '… ({count} more characters not shown)',
  'trace.own.others': ({ count }) => `(sent together with ${count} other ${plural(count, 'claim', 'claims')})`,
  'trace.own.none': 'No answer was recorded for this claim.',
  'trace.own.accepted': 'Accepted: the files exist, the lines are in range, and each quote appears in the lines it cites.',
  'trace.own.rejected': 'Rejected:',

  // exported report
  'static.note': 'A saved report: produced by the tool and not edited afterwards. Every arrow and every step cites the code it rests on.',
  'static.all': 'All reports',
};

const zh = {
  'common.close': '关闭',
  'source.static': '静态',
  'source.inferred': '推断',
  'source.verified': '已验证',

  'nav.home': '返回分析列表',
  'nav.breadcrumb': '页面路径',
  'crumb.report': '报告',
  'list.title': '分析列表',
  'list.subtitle': '可核对的代码上手报告：每条连线都标明代码行，每步启动命令都说明出处。',
  'list.new': '新建分析',
  'list.open': '打开',
  'list.col.repoName': '仓库',
  'list.col.source': '来源',
  'list.col.commitShort': '提交',
  'list.col.status': '状态',
  'list.col.detail': '详情',
  'list.col.createdAt': '创建时间',
  'list.col.actions': '操作',

  'new.title': '新建分析',
  'new.intro': '提供一个仓库地址即可开始分析。',
  'new.label': '仓库',
  'new.placeholder': 'GitHub 地址或本机路径',
  'new.github': 'GitHub',
  'new.local': '本机',
  'new.note': '先由程序静态读取代码，再由模型整理架构与流程。报告会立即打开，各板块就绪后逐步填充。',
  'new.cancel': '取消',
  'new.start': '开始分析',
  'new.startedTitle': '分析已开始',
  'new.startedMessage': '已启动',

  'report.nav': '报告的各个部分',
  'report.source.local': '本机目录',
  'report.source.github': 'GitHub',
  'report.status.running': '进行中',
  'report.status.done': '已完成',
  'report.status.failed': '失败',
  'report.status.cancelled': '已停止',
  'report.failed': '分析失败',
  'report.running': '正在分析…本页会自动刷新。',
  'report.missing': '找不到报告。',
  'report.exportPdf': '导出 PDF',
  'report.exportingPdf': '导出中…',
  'report.exportPdfHint': '导出面向 RAG 知识库（如 elpis-rag）的单栏完整 PDF：含全部报告、结论与证据、引用源码片段、Agent 总结及快照文档/配置。',
  'report.exportPdfDownloaded': '知识库 PDF 已开始下载。',
  'report.exportPdfPrintHint': '请在打印弹窗中选择「存储为 PDF」，建议关闭页眉和页脚以便知识库更干净地切片。',
  'report.exportPdfFallback': '本机未检测到 Chrome/Chromium，已切换为浏览器打印弹窗（请选择「存储为 PDF」）。',
  'report.exportPdfFailed': '导出 PDF 失败：{message}',
  'report.legend.static': '{count} 条由程序直接从代码读出',
  'report.legend.inferred': '{count} 条由模型得出，每条引用的代码都经过程序核对',
  'report.legend.verified': '{count} 条经实际运行确认',
  'report.legend.rejected': '{count} 条被拒绝，不作为事实展示',
  'report.single': '这份报告生成于支持双语之前，内容只有{language}。页面按你选择的语言显示，报告内容保持原文。重新分析这个仓库即可得到双语报告。',
  'report.untranslated': '模型写的内容中有 {count} 条没有译文，按原文显示。',
  'language.en': '英文',
  'language.zh': '中文',
  'translation.by': '第二语言：模型写的内容由以下模型译成{language}：',
  'translation.byUnknown': '第二语言：模型写的内容由模型译成{language}',
  'translation.sentTo': '为此发送的是这些结论的文字，不是仓库里的文件，发送到',
  'translation.code': '其余{language}内容由代码直接生成，不经过模型。',
  'section.stack': '技术栈',
  'section.structure': '目录结构',
  'section.architecture': '系统架构',
  'section.dependencies': '模块依赖',
  'section.flows': '核心业务流程',
  'section.setup': '启动指南',
  'section.status.pending': '等待中',
  'section.status.unavailable': '暂无内容',
  'section.status.failed': '失败',
  'section.pending': '模型正在编写这一部分，完成后会显示在这里。',
  'deps.summary': '{files} 个文件 · {internal} 处内部引用 · {external} 处外部引用',

  'stack.languageMeta': '{files} 个文件 · {lines} 行',
  'stack.empty': '没有识别到技术栈',
  'stack.column.name': '技术',
  'stack.column.category': '类别',
  'stack.column.version': '版本',
  'stack.column.scope': '范围',
  'stack.column.evidence': '证据',
  'stack.scope.primary': '主体',
  'stack.scope.auxiliary': '辅助',
  'stack.category.language': '语言',
  'stack.category.runtime': '运行时',
  'stack.category.framework': '框架',
  'stack.category.ui': '界面',
  'stack.category.state': '状态管理',
  'stack.category.build': '构建',
  'stack.category.test': '测试',
  'stack.category.lint': '代码检查',
  'stack.category.package-manager': '包管理器',
  'stack.category.monorepo': 'Monorepo',
  'stack.category.database': '数据库',
  'stack.category.api': 'API',
  'stack.category.ai': 'AI',
  'stack.category.ci': 'CI',
  'stack.category.container': '容器',
  'stack.category.infra': '基础设施',

  'structure.summary': '{files} 个文件 · {lines} 行 · {directories} 个目录',
  'structure.directory': '{files} 个文件 · {lines} 行',
  'structure.lines': '{lines} 行',
  'structure.kind.file': '文件',
  'structure.kind.binary': '二进制文件',
  'structure.kind.oversized': '超大文件',

  'model.ended.timeout': '模型运行到时间上限被停止，这里展示的是它在此之前提交的内容。',
  'model.ended.max-iterations': '模型用完了可用的步数，这里展示的是它在此之前提交的内容。',
  'model.ended.error': ({ error }) => `模型运行中途失败${error ? `（${error}）` : ''}，这里展示的是它在此之前提交的内容。`,
  'model.checked': ({ accepted, corrected }) => `（通过 ${accepted} 条${corrected ? `，其中 ${corrected} 条经过一次修正` : ''}）`,
  'arch.failed': '模型这次运行没有产出架构。',
  'arch.components': '个组件',
  'arch.relations': '条关系。',
  'arch.summary': '这些结论由模型根据代码得出，每一处引用都经过程序核对',
  'flows.failed': '模型这次运行没有产出流程。',
  'flows.count': '条流程',
  'flows.summary': '，每条都从入口开始沿代码追踪。模型阅读代码并写出步骤，每一处引用都经过程序核对',
  'flows.notRun': '这里没有运行任何代码：流程描述的是代码会依次做什么。',
  'flows.incomplete': '另有 {count} 条提交的流程没有展示：它们的第一步没有通过校验，或者通过校验的步骤不足两步。',
  'flows.steps': '{count} 步',
  'flows.entry': '查看入口',
  'flows.gaps': '中间有 {count} 步没有通过校验，已略去。缺口两侧之间不画箭头。',

  'setup.failed': '启动指南未能生成。',
  'setup.summary': '这些步骤读取自仓库自身的声明',
  'setup.manager.node': '包管理器',
  'setup.manager.python': '安装工具',
  'setup.manager.go': '工具链',
  'setup.manager.java': '构建工具',
  'setup.summaryEnd': '每一步都能查看它的出处。',
  'setup.why': '查看出处',

  'run.readBy': '阅读代码的模型：',
  'run.modelCalls': '· {count} 次模型调用',
  'run.skillCalls': '· {count} 次 Skill 调用',
  'run.tokens': '· {total} tokens（输入 {input}，输出 {output}）',
  'run.replay': '回放这次运行',
  'run.sentTo': '模型读过的代码发送到了',
  'run.service.own': '，即你在配置里设置的模型服务。',
  'run.service.static': '，即生成这份报告的人在配置里设置的模型服务。',
  'run.rejected': '{count} 条提交的结论被拒绝，不作为事实展示',
  'run.rejectedTag': '已拒绝',
  'duration.seconds': '{seconds} 秒',
  'duration.minutes': '{minutes} 分 {seconds} 秒',

  'evidence.title': '证据',
  'evidence.edgeTitle': '连线证据',
  'evidence.imports': '这条连线代表两侧文件之间的 {count} 处引用，每一处都有对应的代码行：',
  'evidence.more': '还有 {count} 处；在图中打开两侧任一目录即可查看。',
  'evidence.allImports': '← 这条连线的全部 {count} 处引用',
  'evidence.fileTitle': '这个文件的引用',
  'evidence.fileImports': '这个文件与其他文件之间有 {count} 处引用：先列它引用的，再列引用它的。每一处都有对应的代码行：',
  'evidence.fileMore': '还有 {count} 处；可以在上方的目录视图里逐层查看。',
  'evidence.fileAllImports': '← 这个文件的全部 {count} 处引用',
  'evidence.none': '当前选中的内容没有对应的结论。',
  'evidence.inferred': '这是模型得出的结论。下面是它引用的代码行；程序已核对这些行存在，并且包含它引用的原文。',
  'evidence.trace': '查看模型是怎么得出的',
  'evidence.github': '在 GitHub 上查看',
  'evidence.fileOnly': '这条结论引用了一个文件，没有指定行号范围。',
  'evidence.openFile': '打开文件',

  'graph.hint': '点击方框或箭头，查看它背后的代码。',
  'flow.hint': '每一列是流程经过的一个文件；步骤从上到下，落在哪个文件就画在哪一列。点击步骤或箭头查看背后的代码，鼠标移到文件名上看它包含的步骤。双指捏合，或按住 ⌘ / Ctrl 再滚动，可以缩放；拖动平移。',
  'flow.play': '播放',
  'flow.stop': '停止',
  'iso.hint': '每个方块是一个组件，每条流动的线是一条关系，颜色和它出发的组件正面那条色带相同；被依赖的组件离你最近。鼠标移到方块上可以看到它各条关系的说明，点击方块或连线查看背后的代码。双指捏合，或按住 ⌘ / Ctrl 再滚动，可以缩放；拖动平移。',
  'graph.copy': '复制 Mermaid',
  'graph.copied': '已复制',
  'graph.copyFailed': '复制失败',
  'graph.exportSvg': '导出 SVG',
  'graph.fit': '适应画布',
  'graph.fullscreen': '全屏',
  'graph.exitFullscreen': '退出全屏',
  'deps.hint': '点击连线，查看对应的 import 证据。',
  'deps.grouped': '有 {count} 个文件通过 import 相互关联，无法一次画完，因此按目录逐层展示。点击目录可以进入，点击连线可以查看它代表的引用。',
  'deps.all': '全部',
  'section.galaxy': '依赖星图',
  'galaxy.hint': '每个有引用关系的文件是一个点，每处引用是一条线，颜色代表目录。写出名称的是相连文件最多的几个。鼠标移到文件上或它旁边，会点亮与它相连的文件，点击可查看它的引用和对应代码。想少看一些，就搜索一个文件：图上只留下它和与它相连的文件；清空搜索框回到全部文件。双指捏合，或按住 ⌘ / Ctrl 再滚动，可以缩放；拖动平移。',
  'galaxy.search': '搜索文件，只看它周围',
  'galaxy.allFiles': '回到全部文件',
  'galaxy.showAside': '显示测试和示例（{count}）',
  'galaxy.hideAside': '隐藏测试和示例（{count}）',
  'galaxy.hidden': '另有 {count} 个测试和示例文件没有画出',
  'galaxy.around': '只画这个文件和与它相连的文件：',
  'galaxy.ways': '它引用 {out} 个文件，被 {into} 个文件引用',
  'galaxy.twoHops': '再往外一层',
  'galaxy.oneHop': '只看相连的',
  'galaxy.narrow': '只看它周围',
  'galaxy.exportPng': '导出 PNG',
  'galaxy.motionOn': '开启动效',
  'galaxy.motionOff': '关闭动效',
  'galaxy.waiting': '滚动到这里时开始绘制。',
  'galaxy.summary': '{files} 个文件 · {links} 条文件间连线 · {imports} 处引用',
  'galaxy.fileLinks': '与 {count} 个文件相连',
  'galaxy.otherGroup': '其他目录',
  'galaxy.rootGroup': '根目录',
  'deps.elsewhere': '其他位置',

  'progress.stage.fetch': '获取仓库',
  'progress.stage.static': '读取代码：技术栈、目录结构、模块依赖、启动指南',
  'progress.stage.architecture': '系统架构（由模型编写）',
  'progress.stage.flows': '核心流程（由模型编写）',
  'progress.stage.translate': '为模型写的内容生成另一种语言',
  'progress.stage.assemble': '生成报告',
  'progress.title': '正在分析：第 {current} / {total} 阶段',
  'progress.cancelled': '已停止。已经完成的部分显示在下方。',
  'progress.unfinished': '分析没有完成。',
  'progress.stop': '停止',
  'progress.stopping': '正在停止…',
  'progress.state.done': '完成',
  'progress.state.running': '进行中',
  'progress.state.failed': '失败',
  'progress.state.skipped': '已跳过',
  'progress.state.stopped': '已停止',
  'progress.state.pending': '等待中',
  'progress.activity': '{modelCalls} 次模型调用 · {skillCalls} 次读取',
  'progress.now': '· 当前：',
  'progress.translate.partial': '有部分内容没有译出，按原文显示。',

  'trace.back': '← 返回报告',
  'trace.title': '模型运行回放',
  'trace.agent': 'Agent',
  'trace.modelCalls': '· {count} 次模型调用',
  'trace.skillCalls': '· {count} 次 Skill 调用',
  'trace.tokens': '· {count} tokens',
  'trace.run': '· 运行',
  'trace.intro': '模型在这次运行中做的每一件事，按先后顺序排列：它请求了什么、得到了什么、提交了什么、校验程序如何答复，均为 elpis 在运行当时的记录。',
  'trace.recorded': '发给模型的任务和模型的输出按记录原样显示，保持当时所用的语言。',
  'trace.task': '交给模型的任务',
  'trace.step': '第 {number} 步',
  'trace.usage': '输入 {input} tokens，输出 {output} tokens',
  'trace.hit': '这条结论在这里提交',
  'trace.related': '这条结论引用的文件',
  'trace.callFailed': '失败',
  'trace.show': '展开详情',
  'trace.hide': '收起详情',
  'trace.asked': '请求内容',
  'trace.given': '得到的结果',
  'trace.error': '错误',
  'trace.closing': '模型的结束语（不属于报告内容）',
  'trace.noRun': '没有指定要回放的运行。',
  'trace.notFound': '找不到这次运行的记录。运行记录保存在执行分析的那台服务器的数据目录里。',
  'trace.claimMissing': '这次运行中没有找到结论 {claim}。',
  'trace.claimAt': ({ claim, steps }) =>
    `结论 ${claim} 在${steps.map((step) => `第 ${step} 步`).join('、')}提交。读取过它所引用文件的步骤已标出。`,
  'trace.summary.claims': '{count} 条结论：{ids}',
  'trace.summary.translations': '{count} 条译文',
  'trace.summary.lines': ' 第 {start}–{end} 行',
  'trace.summary.end': '末尾',
  'trace.summary.in': '，范围 {path}',
  'trace.summary.top': '（仓库根目录）',
  'trace.result.lines': '（第 {start}–{end} 行，共 {total} 行）',
  'trace.result.more': '…（还有 {count} 个字符未显示）',
  'trace.own.others': '（与另外 {count} 条结论一起提交）',
  'trace.own.none': '没有记录到对这条结论的答复。',
  'trace.own.accepted': '已通过：文件存在，行号在范围内，每段引用的原文都出现在所引用的行里。',
  'trace.own.rejected': '被拒绝：',

  'static.note': '这是一份保存下来的报告：由工具生成，之后未经修改。每个箭头、每个步骤都标明了它所依据的代码。',
  'static.all': '全部报告',

  // Why a submitted claim was rejected, by code. The checker writes its answer
  // in English for the model; this is the same reason for a reader.
  'rejection.MALFORMED': '提交的内容格式不符合要求。',
  'rejection.DUPLICATE_ID': '这个 id 已被另一条结论使用。',
  'rejection.SOURCE_NOT_ALLOWED': '这一部分不接受这种来源的结论。',
  'rejection.EVIDENCE_REQUIRED': '没有给出代码证据。',
  'rejection.RUN_ID_REQUIRED': '缺少产生这条结论的运行编号。',
  'rejection.SENSITIVE_FILE': '引用的是敏感文件，这类文件不会被读取，也不会进入报告。',
  'rejection.FILE_NOT_FOUND': '引用的文件在仓库里不存在。',
  'rejection.FILE_NOT_READABLE': '引用的文件无法作为文本读取。',
  'rejection.LINE_OUT_OF_RANGE': '引用的行号超出了文件范围。',
  'rejection.TOO_MANY_LINES': '一处引用覆盖的行数超过上限。',
  'rejection.QUOTE_REQUIRED': '没有给出所引用代码的原文。',
  'rejection.QUOTE_TOO_SHORT': '引用的原文太短，不足以核对。',
  'rejection.QUOTE_MISMATCH': '引用的原文在所指的行里找不到。',
  'rejection.ENDPOINT_NOT_FOUND': '这条关系指向的组件没有通过校验。',
  'rejection.TOO_MANY_ATTEMPTS': '同一条结论多次提交仍未通过。',
  'rejection.LIMIT_REACHED': '这类结论的数量已达到一份报告的上限。',

  // Why an analysis failed, by code.
  'error.INVALID_INPUT': '输入的地址无效。请输入 GitHub 仓库地址或本机目录的绝对路径。',
  'error.LOCAL_PATH_NOT_ALLOWED': '当前服务不允许分析这个本机路径。',
  'error.GIT_NOT_FOUND': '需要 git，但在 PATH 中没有找到。',
  'error.GIT_TIMEOUT': 'git 操作超时。',
  'error.CLONE_FAILED': '仓库克隆失败。',
  'error.TOO_LARGE': '仓库体积超过了配置的上限。',
  'error.TOO_MANY_FILES': '仓库文件数超过了配置的上限。',
  'error.INTERRUPTED': '分析还没完成，服务就停止了。',
  'error.INTERNAL': '发生了意外错误，详情见服务日志。',
};

const TABLES = { en, zh };

/** The words of the page in the chosen language. `{name}` in a text is replaced by `params.name`. */
export function t(key, params = {}) {
  const entry = TABLES[lang.value]?.[key] ?? en[key];
  if (entry === undefined) {
    return key;
  }
  if (typeof entry === 'function') {
    return entry(params);
  }
  return entry.replace(/\{(\w+)\}/g, (match, name) => (params[name] !== undefined ? String(params[name]) : match));
}

/** Like `t`, with `fallback` when the table of the chosen language has no such key. */
export function tOr(key, fallback, params = {}) {
  return TABLES[lang.value]?.[key] !== undefined ? t(key, params) : fallback;
}

export function formatNumber(value) {
  return Number(value ?? 0).toLocaleString('en-US');
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000));
  return total < 60
    ? t('duration.seconds', { seconds: total })
    : t('duration.minutes', { minutes: Math.floor(total / 60), seconds: total % 60 });
}

/** Why a submitted claim was rejected, for a reader. */
export function rejectionText(reason) {
  const text = tOr(`rejection.${reason?.code}`, '');
  if (text === '') {
    return reason?.message ?? '';
  }
  // The checker's own words say exactly what was wrong; keep them next to the reason.
  return reason?.message ? `${text}（${reason.message}）` : text;
}

/** Why an analysis failed, for a reader. */
export function errorText(error) {
  const text = tOr(`error.${error?.code}`, '');
  if (text === '') {
    return error?.message || t('report.failed');
  }
  return error?.message ? `${text}（${error.message}）` : text;
}

/** Leading "3. " of a step drawn in a flow. */
const STEP_NUMBER = /^(\d+\.\s+)/;

/**
 * What the reader is told about the language of the report's texts:
 * `{ single, untranslated }`. `single` is set (to the language the report
 * was written in) when the report has no texts in the chosen language.
 */
export function translationState(report, language = lang.value) {
  if (!report || report.language === language) {
    return { single: null, untranslated: 0 };
  }
  // While the analysis runs the model's texts are not translated yet; that is progress, not something missing.
  if (Object.values(report.sections ?? {}).some((section) => section.status === 'pending')) {
    return { single: null, untranslated: 0 };
  }
  const translation = report.translations?.[language];
  if (!translation) {
    return { single: report.language, untranslated: 0 };
  }
  return { single: null, untranslated: translation.untranslated ?? 0 };
}

/**
 * The report with its texts in the chosen language. Only texts are
 * replaced; a text without a translation stays as written. The report that
 * was passed in is not changed.
 */
export function localize(report, language = lang.value) {
  const translation = report && report.language !== language ? report.translations?.[language] : null;
  if (!translation) {
    return report;
  }
  const claimText = translation.claims ?? {};
  const labels = translation.labels ?? {};
  const reasons = translation.reasons ?? {};
  const steps = translation.steps ?? {};

  const sections = {};
  for (const [key, section] of Object.entries(report.sections)) {
    sections[key] = section.reason !== undefined && reasons[key] !== undefined ? { ...section, reason: reasons[key] } : section;
  }

  const flows = sections.flows?.data?.flows;
  if (Array.isArray(flows)) {
    sections.flows = {
      ...sections.flows,
      data: {
        ...sections.flows.data,
        flows: flows.map((flow) => (labels[flow.claimId] !== undefined ? { ...flow, title: labels[flow.claimId] } : flow)),
      },
    };
  }

  const setupSteps = sections.setup?.data?.steps;
  if (Array.isArray(setupSteps)) {
    sections.setup = {
      ...sections.setup,
      data: {
        ...sections.setup.data,
        steps: setupSteps.map((step) => {
          const translated = steps[step.id];
          if (!translated) {
            return step;
          }
          const { note, ...rest } = step;
          return {
            ...rest,
            title: translated.title,
            ...(translated.note !== undefined ? { note: translated.note } : note !== undefined ? { note } : {}),
          };
        }),
      },
    };
  }

  const graphs = report.graphs.map((graph) => {
    if (graph.kind !== 'architecture' && graph.kind !== 'flow') {
      return graph;
    }
    const flow = graph.kind === 'flow' ? flows?.find((candidate) => candidate.graphId === graph.id) : null;
    const title = flow && labels[flow.claimId] !== undefined ? labels[flow.claimId] : graph.title;
    return {
      ...graph,
      ...(title !== undefined ? { title } : {}),
      nodes: graph.nodes.map((node) => {
        const label = node.claimId !== undefined ? labels[node.claimId] : undefined;
        if (label === undefined) {
          return node;
        }
        const number = graph.kind === 'flow' ? (STEP_NUMBER.exec(node.label)?.[1] ?? '') : '';
        return { ...node, label: `${number}${label}` };
      }),
      edges: graph.edges.map((edge) =>
        edge.label !== undefined && labels[edge.claimId] !== undefined ? { ...edge, label: labels[edge.claimId] } : edge,
      ),
    };
  });

  return {
    ...report,
    sections,
    graphs,
    claims: report.claims.map((claim) => (claimText[claim.id] !== undefined ? { ...claim, text: claimText[claim.id] } : claim)),
  };
}
