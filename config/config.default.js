// Defaults. Put your own settings (model key, GitHub token) in config.local.js
// next to this file; it is ignored by git.

// Root for runtime data. REPOMAP_DATA_DIR moves all of it somewhere else;
// `npm run eval` uses that to keep its own runs apart from yours.
const dataDir = process.env.REPOMAP_DATA_DIR || './data';

module.exports = {
  name: 'elpis-repomap',

  repomap: {
    // Root for runtime data: analyses and repository snapshots.
    // A relative path is resolved from the directory the server is started in.
    dataDir,

    // Directories that local-path analyses may read. When empty, local paths
    // are accepted only while the server listens on 127.0.0.1 (the default);
    // on any other address they are refused until directories are listed here.
    localRoots: [],

    github: {
      // Token for private repositories. Set it in config.local.js only.
      // It is handed to git through the environment and never written to
      // reports or logs.
      token: '',
    },

    // Give up on `git clone` after this long.
    cloneTimeoutMs: 5 * 60 * 1000,

    // Size limits. A repository over maxFiles or maxTotalBytes is rejected
    // with the reason; a single file over maxFileBytes is listed but not read.
    // Counts are taken after .gitignore, dependency directories, binaries and
    // secret files have been left out.
    //
    // Measured with scripts/measure-snapshot.js on 2026-12-07:
    //
    //   repository              files   text MB   largest text files
    //   expressjs/express         215       0.7   99% under 26 KB
    //   vuejs/core                705       6.1   99% under 100 KB
    //   nestjs/nest             2,827       9.7   99% under 43 KB
    //   vitejs/vite             2,991       6.5   99% under 31 KB
    //   fastapi/fastapi         3,292      22.9   99% under 46 KB
    //   langchain-ai/langchain  3,318      28.7   99% under 134 KB
    //   django/django           7,104      36.3   99% under 77 KB
    //   facebook/react          7,301      35.9   99% under 82 KB
    //   microsoft/vscode       22,372     278.2   99% under 138 KB
    //   vercel/next.js         34,875     103.9   99% under 41 KB
    //
    // The defaults admit everything up to react and django with room to
    // spare, and reject vscode and next.js.
    limits: {
      maxFiles: 20000,
      maxFileBytes: 1024 * 1024,
      maxTotalBytes: 100 * 1024 * 1024,
    },

    // The parts of a report that a model writes.
    agents: {
      // Stop a model run after this long. What it had submitted by then is kept.
      timeoutMs: 15 * 60 * 1000,

      // What the model may read in one call.
      reading: {
        maxLines: 200, // lines per read-file call
        maxMatches: 40, // matches per search-code call
      },

      // What a citation must look like to be accepted.
      evidence: {
        maxLines: 40, // lines one citation may cover
        minQuoteChars: 8, // non-blank characters a quote needs
      },

      submissions: {
        maxAttempts: 3, // times a rejected claim may be submitted, the first included
      },
    },
  },

  ai: {
    // The model that reads code for the inferred parts of a report
    // (architecture, flows, setup guide). Any OpenAI-compatible endpoint
    // works. The key is not set here: put it in config/config.local.js
    // (see config/config.local.example.js). Without a key the static parts
    // of a report still work.
    llm: {
      default: 'qwen',
      models: {
        qwen: {
          provider: 'openai-compatible',
          baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          // Reading code over dozens of steps and quoting it exactly needs a strong
          // model. With qwen-plus, one trial produced no business flow at all.
          model: 'qwen4-max',
          apiKey: '',
        },
      },
    },

    runtime: {
      // Model calls one agent run may make. The elpis default is 5, which is
      // for chat; reading a repository takes dozens of steps.
      maxIterations: 60,
    },

    // elpis keeps traces, memory and vectors under ./.elpis by default.
    // Keep them with the rest of the runtime data.
    store: {
      trace: `${dataDir}/trace`,
      memory: { path: `${dataDir}/memory` },
      vector: { path: `${dataDir}/vector` },
    },

    // `npm run eval` (scripts/eval.js): where the cases are once compiled,
    // and where the result is written.
    eval: {
      casesGlob: 'dist/eval/*.cases.js',
      reportPath: './data/eval/report.json',
    },
  },
};
