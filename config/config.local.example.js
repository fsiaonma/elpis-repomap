// Copy this file to config/config.local.js and fill in your own values.
// config.local.js is ignored by git; nothing in it is committed, shown on a
// page, or written into a report.

module.exports = {
  ai: {
    llm: {
      models: {
        qwen: {
          // DashScope API key: https://bailian.console.aliyun.com/ -> API-KEY
          apiKey: 'sk-your-key-here',

          // Optional: use another model of the same service.
          // model: 'qwen-plus',
        },
      },
    },
  },

  // Optional: analyse private GitHub repositories.
  // repomap: {
  //   github: { token: 'ghp_your-token-here' },
  // },
};
