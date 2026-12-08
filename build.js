// Front-end build entry.
//   node build.js         production build, written to app/public/dist
//   node build.js --dev   start the Vite dev server (HMR) and keep running

const fs = require('fs');
const path = require('path');

const isDev = process.argv.includes('--dev');
process.env._ENV = process.env._ENV || (isDev ? 'local' : 'production');

const { frontendBuild } = require('@fsiaonma/elpis');

const startedAt = Date.now();
frontendBuild(process.env._ENV);

if (!isDev) {
  // elpis's frontendBuild returns no promise: a failed build only logs, and
  // the process still exits with 0. Before exiting, check that this run wrote
  // the page template; otherwise exit non-zero so that `npm start` does not
  // go on to start the server with a broken build.
  process.on('beforeExit', () => {
    const tpl = path.resolve(process.cwd(), 'app/public/dist/entry.dashboard.tpl');
    const built = fs.existsSync(tpl) && fs.statSync(tpl).mtimeMs >= startedAt;
    if (!built) {
      console.error('\nFrontend build failed: app/public/dist/entry.dashboard.tpl was not produced. See the error above.\n');
      process.exitCode = 1;
    }
  });
}
