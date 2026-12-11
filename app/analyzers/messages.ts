import type { AgentRunEnd, ReportLanguage } from '../evidence/types';

/**
 * Texts written by the static analyzers, in the language of the report.
 * Kept in one place so that both languages stay in step.
 */

/** `same-package`: Go and Java code uses what its own package defines without importing it. */
export type ImportKind = 'import' | 'type' | 'export' | 'require' | 'dynamic' | 'same-package';

export interface StackReason {
  type: 'dependency' | 'config' | 'field';
  file: string;
  /** dependency: the section it is listed in; field: the field name. */
  detail?: string;
}

/** Texts of the setup guide. */
export interface SetupMessages {
  /** The repository is not one this version writes a guide for. */
  unsupported(): string;
  /** `script` tells apart steps of one kind: `dev` for a start in development mode, `project` for installing the project itself. */
  title(kind: 'env' | 'install' | 'build' | 'start' | 'test', script?: string): string;
  /** Claim: why this is the install command. */
  installClaim(command: string, manager: string, basis: 'packageManager' | 'lockfile' | 'default', file: string): string;
  /** Claim: why this is the install command of a Python project. */
  pythonInstallClaim(command: string, tool: string, basis: 'lockfile' | 'table' | 'file' | 'requirements' | 'project', file: string): string;
  /** Claim: the repository configures pytest. */
  pytestClaim(file: string): string;
  /** Claim: the repository has Django's entry point. */
  djangoClaim(file: string): string;
  /** What to do before installing with pip. */
  venvNote(): string;
  /** Claims of a Go project's steps. */
  goInstallClaim(file: string, module: string): string;
  goBuildClaim(file: string): string;
  goRunClaim(file: string): string;
  goTestClaim(file: string): string;
  /** Claims of a Java project's steps. `wrapper` is `mvnw` or `gradlew` when the repository has it. */
  javaBuildClaim(tool: string, file: string, wrapper?: string): string;
  javaRunClaim(file: string, plugin: 'spring-boot' | 'application'): string;
  javaTestClaim(tool: string, file: string): string;
  /** Claim: a script declared in package.json. */
  scriptClaim(script: string, body: string): string;
  /** Claim: the repository ships a template of its environment file. */
  envClaim(template: string, target: string): string;
  /** What is left for the reader after copying the template. */
  envNote(target: string): string;
  /** The guide could not be produced. */
  failed(): string;
}

export interface Messages {
  importEdge(from: string, to: string, kinds: ReadonlySet<ImportKind>): string;
  stackItem(name: string, reasons: StackReason[], more: number): string;
  noSupportedLanguage(supported: string): string;
  /** For the parts of the report that a later version produces. */
  notImplemented(): string;
  /** For the parts that were not written because the user stopped the analysis. */
  stopped(): string;
  /** For the parts that need a model, when none is configured. */
  noModel(): string;
  /** A model run that left nothing that passed validation. */
  agentProducedNothing(ended: AgentRunEnd, rejected: number, error?: string): string;
  /** What the architect agent is asked to do. Sent to the model. */
  architectTask(): string;
  /** What the flow tracer agent is asked to do. Sent to the model. */
  flowTracerTask(): string;
  /** The flow tracer finished and submitted nothing: it found nowhere to start from. */
  noEntryPoint(): string;
  /** Flows were submitted, but none can be shown from its first step on. */
  noCompleteFlow(incomplete: number, rejected: number): string;
  setup: SetupMessages;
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
      if (kind === 'same-package') verb = 'uses, from its own package,';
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
  stopped() {
    return 'The analysis was stopped before this part was written.';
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
  flowTracerTask() {
    return 'Trace the core flows of this repository from their entry points and submit them with submit-flow. Write every label and text in English.';
  },
  noEntryPoint() {
    return 'The model that read this repository found no entry point to trace a flow from: no route, command, event handler, main function or exported operation with steps to follow. That is the model\'s judgement, not a checked fact; the replay of its run shows what it looked at.';
  },
  noCompleteFlow(incomplete, rejected) {
    const flows = `${incomplete} ${incomplete === 1 ? 'flow was' : 'flows were'} submitted, but ${incomplete === 1 ? 'its' : 'their'} first step, or all but one step, did not pass the check.`;
    return `${flows} A flow is only shown from its entry point on.${rejected > 0 ? ` ${rejected} submitted ${rejected === 1 ? 'claim was' : 'claims were'} rejected.` : ''}`;
  },
  setup: {
    unsupported() {
      return 'This version writes a setup guide for Node.js projects with a package.json at the top of the repository, Python projects with a pyproject.toml, requirements.txt, setup.py or Pipfile there, Go projects with a go.mod there and Java projects with a pom.xml or build.gradle there. This repository has none of these at the top.';
    },
    title(kind, script) {
      if (kind === 'env') return 'Create your environment file';
      if (kind === 'install') return script === 'project' ? 'Install the project itself' : 'Install dependencies';
      if (kind === 'build') return 'Build';
      if (kind === 'test') return 'Run the tests';
      return script === 'dev' ? 'Start in development mode' : 'Start';
    },
    installClaim(command, manager, basis, file) {
      if (basis === 'packageManager') return `Dependencies are installed with \`${command}\`: \`${file}\` names ${manager} in its \`packageManager\` field.`;
      if (basis === 'lockfile') return `Dependencies are installed with \`${command}\`: the repository has the ${manager} lock file \`${file}\`.`;
      return `Dependencies are installed with \`${command}\`: \`${file}\` is present and there is no lock file of another package manager.`;
    },
    pythonInstallClaim(command, tool, basis, file) {
      if (basis === 'lockfile') return `Dependencies are installed with \`${command}\`: the repository has the ${tool} lock file \`${file}\`.`;
      if (basis === 'table') return `Dependencies are installed with \`${command}\`: \`${file}\` has a \`[tool.poetry]\` table.`;
      if (basis === 'file') return `Dependencies are installed with \`${command}\`: the repository has \`${file}\`, which ${tool} reads.`;
      if (basis === 'requirements') return `Dependencies are installed with \`${command}\`: the repository lists them in \`${file}\`.`;
      return `The project itself is installed with \`${command}\`: \`${file}\` says how it is built.`;
    },
    pytestClaim(file) {
      return `Tests are run with pytest: \`${file}\` sets it up.`;
    },
    djangoClaim(file) {
      return `\`${file}\` is Django's command-line entry; its \`runserver\` command starts the development server.`;
    },
    venvNote() {
      return 'Run it inside a virtual environment (`python -m venv .venv`, then activate it), so the packages stay out of your system Python.';
    },
    goInstallClaim(file, module) {
      return `\`${file}\` declares the Go module \`${module}\`; \`go mod download\` fetches the modules it requires.`;
    },
    goBuildClaim(file) {
      return `\`go build ./...\` compiles every package of the module that \`${file}\` declares.`;
    },
    goRunClaim(file) {
      return `\`${file}\` at the top of the module is in package \`main\`, so \`go run .\` builds and starts the program.`;
    },
    goTestClaim(file) {
      return `The repository has Go tests, such as \`${file}\`; \`go test ./...\` runs all of them.`;
    },
    javaBuildClaim(tool, file, wrapper) {
      return wrapper !== undefined
        ? `The project is built with ${tool}: the repository has \`${file}\` and the wrapper \`${wrapper}\`, which fetches the right ${tool} itself.`
        : `The project is built with ${tool}: the repository has \`${file}\`. ${tool} needs to be installed.`;
    },
    javaRunClaim(file, plugin) {
      return plugin === 'spring-boot'
        ? `\`${file}\` uses the Spring Boot plugin, which starts the application.`
        : `\`${file}\` uses Gradle's \`application\` plugin, which starts the program.`;
    },
    javaTestClaim(tool, file) {
      return `The repository has tests under \`src/test/java\`, such as \`${file}\`; ${tool} runs them.`;
    },
    scriptClaim(script, body) {
      return `\`package.json\` declares the script \`${script}\`: \`${body}\`.`;
    },
    envClaim(template, target) {
      return `The repository has \`${template}\`, a template for \`${target}\`.`;
    },
    envNote(target) {
      return `Then fill in \`${target}\`: it holds values only you have (keys, addresses, passwords).`;
    },
    failed() {
      return 'The setup guide could not be produced because of an internal error.';
    },
  },
};

const zh: Messages = {
  importEdge(from, to, kinds) {
    let verb = '导入';
    if (kinds.size === 1) {
      const [kind] = [...kinds];
      if (kind === 'type') verb = '导入类型自';
      if (kind === 'export') verb = '转导出';
      if (kind === 'require') verb = '通过 require 引入';
      if (kind === 'dynamic') verb = '动态导入';
      if (kind === 'same-package') verb = '使用同一个包里的';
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
  stopped() {
    return '分析在写出这一部分之前被停止了。';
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
  flowTracerTask() {
    return 'Trace the core flows of this repository from their entry points and submit them with submit-flow. Write every label and text in Simplified Chinese (简体中文); keep ids in English.';
  },
  noEntryPoint() {
    return '阅读这个仓库的模型没有找到可以开始追踪的入口：没有路由、命令、事件处理、主函数，也没有包含多个步骤的对外操作。这是模型的判断，不是经过校验的事实；它看过哪些内容，可以在运行回放里查看。';
  },
  noCompleteFlow(incomplete, rejected) {
    return `模型提交了 ${incomplete} 条流程，但它们的第一步没有通过校验，或者通过校验的步骤不足两步。流程只从入口开始展示。${rejected > 0 ? `有 ${rejected} 条提交的结论被拒绝。` : ''}`;
  },
  setup: {
    unsupported() {
      return '当前版本为以下项目生成启动指南：仓库顶层有 package.json 的 Node.js 项目，顶层有 pyproject.toml、requirements.txt、setup.py 或 Pipfile 的 Python 项目，顶层有 go.mod 的 Go 项目，顶层有 pom.xml 或 build.gradle 的 Java 项目。这个仓库的顶层没有这些文件。';
    },
    title(kind, script) {
      if (kind === 'env') return '创建环境变量文件';
      if (kind === 'install') return script === 'project' ? '安装项目本身' : '安装依赖';
      if (kind === 'build') return '构建';
      if (kind === 'test') return '运行测试';
      return script === 'dev' ? '以开发模式启动' : '启动';
    },
    installClaim(command, manager, basis, file) {
      if (basis === 'packageManager') return `用 \`${command}\` 安装依赖：\`${file}\` 的 \`packageManager\` 字段指定了 ${manager}。`;
      if (basis === 'lockfile') return `用 \`${command}\` 安装依赖：仓库里有 ${manager} 的锁文件 \`${file}\`。`;
      return `用 \`${command}\` 安装依赖：仓库里有 \`${file}\`，且没有其他包管理器的锁文件。`;
    },
    pythonInstallClaim(command, tool, basis, file) {
      if (basis === 'lockfile') return `用 \`${command}\` 安装依赖：仓库里有 ${tool} 的锁文件 \`${file}\`。`;
      if (basis === 'table') return `用 \`${command}\` 安装依赖：\`${file}\` 里有 \`[tool.poetry]\` 表。`;
      if (basis === 'file') return `用 \`${command}\` 安装依赖：仓库里有 ${tool} 读取的 \`${file}\`。`;
      if (basis === 'requirements') return `用 \`${command}\` 安装依赖：仓库把依赖列在 \`${file}\` 里。`;
      return `用 \`${command}\` 安装项目本身：\`${file}\` 说明了它如何构建。`;
    },
    pytestClaim(file) {
      return `用 pytest 运行测试：\`${file}\` 里有它的配置。`;
    },
    djangoClaim(file) {
      return `\`${file}\` 是 Django 的命令行入口，它的 \`runserver\` 命令启动开发服务器。`;
    },
    venvNote() {
      return '在虚拟环境里执行（先 `python -m venv .venv`，再激活它），这样安装的包不会进入系统的 Python。';
    },
    goInstallClaim(file, module) {
      return `\`${file}\` 声明了 Go 模块 \`${module}\`；\`go mod download\` 下载它依赖的模块。`;
    },
    goBuildClaim(file) {
      return `\`go build ./...\` 编译 \`${file}\` 所声明模块里的全部包。`;
    },
    goRunClaim(file) {
      return `模块顶层的 \`${file}\` 属于 \`main\` 包，所以 \`go run .\` 会编译并启动这个程序。`;
    },
    goTestClaim(file) {
      return `仓库里有 Go 测试，例如 \`${file}\`；\`go test ./...\` 运行全部测试。`;
    },
    javaBuildClaim(tool, file, wrapper) {
      return wrapper !== undefined
        ? `项目用 ${tool} 构建：仓库里有 \`${file}\` 和 wrapper 脚本 \`${wrapper}\`，它会自己下载合适版本的 ${tool}。`
        : `项目用 ${tool} 构建：仓库里有 \`${file}\`。需要先安装 ${tool}。`;
    },
    javaRunClaim(file, plugin) {
      return plugin === 'spring-boot'
        ? `\`${file}\` 使用了 Spring Boot 插件，由它启动应用。`
        : `\`${file}\` 使用了 Gradle 的 \`application\` 插件，由它启动程序。`;
    },
    javaTestClaim(tool, file) {
      return `仓库在 \`src/test/java\` 下有测试，例如 \`${file}\`；由 ${tool} 运行。`;
    },
    scriptClaim(script, body) {
      return `\`package.json\` 声明了脚本 \`${script}\`：\`${body}\`。`;
    },
    envClaim(template, target) {
      return `仓库里有 \`${template}\`，它是 \`${target}\` 的模板。`;
    },
    envNote(target) {
      return `然后填写 \`${target}\`：里面是只有你才有的值（密钥、地址、密码）。`;
    },
    failed() {
      return '因为内部错误，没能生成启动指南。';
    },
  },
};

export function messagesFor(language: ReportLanguage): Messages {
  return language === 'zh' ? zh : en;
}
