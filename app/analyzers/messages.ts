import type { AgentRunEnd, ReportLanguage } from '../evidence/types';

/**
 * Texts written by the static analyzers, in the language of the report.
 * Kept in one place so that both languages stay in step.
 */

export type ImportKind = 'import' | 'type' | 'export' | 'require' | 'dynamic';

export interface StackReason {
  type: 'dependency' | 'config' | 'field';
  file: string;
  /** dependency: the section it is listed in; field: the field name. */
  detail?: string;
}

export interface Messages {
  importEdge(from: string, to: string, kinds: ReadonlySet<ImportKind>): string;
  stackItem(name: string, reasons: StackReason[], more: number): string;
  noSupportedLanguage(supported: string): string;
  /** For the parts of the report that a later version produces. */
  notImplemented(): string;
  /** For the parts that need a model, when none is configured. */
  noModel(): string;
  /** A model run that left nothing that passed validation. */
  agentProducedNothing(ended: AgentRunEnd, rejected: number, error?: string): string;
  /** What the architect agent is asked to do. Sent to the model. */
  architectTask(): string;
}

const en: Messages = {
  importEdge(from, to, kinds) {
    let verb = 'imports';
    if (kinds.size === 1) {
      const [kind] = [...kinds];
      if (kind === 'type') verb = 'imports types from';
      if (kind === 'export') verb = 're-exports from';
      if (kind === 'require') verb = 'requires';
      if (kind === 'dynamic') verb = 'dynamically imports';
    }
    return `\`${from}\` ${verb} \`${to}\``;
  },
  stackItem(name, reasons, more) {
    const parts = reasons.map((reason) => {
      if (reason.type === 'dependency') {
        return reason.detail ? `listed in ${reason.detail} of \`${reason.file}\`` : `listed in \`${reason.file}\``;
      }
      if (reason.type === 'field') return `\`${reason.detail}\` is set in \`${reason.file}\``;
      return `\`${reason.file}\` is present`;
    });
    const tail = more > 0 ? `; and ${more} more` : '';
    return `${name}: ${parts.join('; ')}${tail}`;
  },
  noSupportedLanguage(supported) {
    return `The dependency graph supports ${supported}. This repository has no files in those languages.`;
  },
  notImplemented() {
    return 'This version of elpis-repomap does not produce this part yet.';
  },
  noModel() {
    return 'This part is written by a model, and no model is configured. Put an API key in config/config.local.js (see config/config.local.example.js) and run the analysis again.';
  },
  agentProducedNothing(ended, rejected, error) {
    const why = {
      completed: 'The model finished without submitting anything that passed validation.',
      'max-iterations': 'The model used up its steps before submitting anything that passed validation.',
      timeout: 'The model run was stopped at the time limit before anything passed validation.',
      error: `The model run failed${error ? `: ${error}` : '.'}`,
    }[ended];
    return rejected > 0 ? `${why} ${rejected} submitted ${rejected === 1 ? 'claim was' : 'claims were'} rejected.` : why;
  },
  architectTask() {
    return 'Work out the architecture of this repository and submit it with submit-claims. Write every label and text in English.';
  },
};

const zh: Messages = {
  importEdge(from, to, kinds) {
    let verb = '导入';
    if (kinds.size === 1) {
      const [kind] = [...kinds];
      if (kind === 'type') verb = '导入类型自';
      if (kind === 'export') verb = '转导出';
      if (kind === 'require') verb = 'require';
      if (kind === 'dynamic') verb = '动态导入';
    }
    return `\`${from}\` ${verb} \`${to}\``;
  },
  stackItem(name, reasons, more) {
    const parts = reasons.map((reason) => {
      if (reason.type === 'dependency') {
        return reason.detail ? `列在 \`${reason.file}\` 的 ${reason.detail} 中` : `列在 \`${reason.file}\` 中`;
      }
      if (reason.type === 'field') return `\`${reason.file}\` 设置了 \`${reason.detail}\``;
      return `存在 \`${reason.file}\``;
    });
    const tail = more > 0 ? `；另有 ${more} 处` : '';
    return `${name}：${parts.join('；')}${tail}`;
  },
  noSupportedLanguage(supported) {
    return `依赖图目前支持 ${supported}，这个仓库里没有这些语言的文件。`;
  },
  notImplemented() {
    return '当前版本的 elpis-repomap 还不产出这一部分。';
  },
  noModel() {
    return '这一部分由模型产出，而当前没有配置模型。在 config/config.local.js 填入 API key（参考 config/config.local.example.js）后重新分析。';
  },
  agentProducedNothing(ended, rejected, error) {
    const why = {
      completed: '模型结束时没有提交任何通过校验的结论。',
      'max-iterations': '模型用完了步数，没有提交任何通过校验的结论。',
      timeout: '模型运行到时间上限被停止，没有任何结论通过校验。',
      error: `模型运行失败${error ? `：${error}` : '。'}`,
    }[ended];
    return rejected > 0 ? `${why}有 ${rejected} 条提交的结论被拒绝。` : why;
  },
  architectTask() {
    return 'Work out the architecture of this repository and submit it with submit-claims. Write every label and text in Simplified Chinese (简体中文); keep ids in English.';
  },
};

export function messagesFor(language: ReportLanguage): Messages {
  return language === 'zh' ? zh : en;
}
