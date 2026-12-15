// Front-end build entry.
//   node build.js         production build, written to app/public/dist
//   node build.js --dev   start the Vite dev server (HMR) and keep running

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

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
  function dashboardBundleValid(root) {
    const script = `import { isFrontendBuilt } from './mcp/lib/build-check.js';
if (!isFrontendBuilt(${JSON.stringify(root)})) process.exit(1);`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root,
      stdio: 'ignore',
    });
    return result.status === 0;
  }

  process.on('beforeExit', () => {
    const root = process.cwd();
    const tpl = path.resolve(root, 'app/public/dist/entry.dashboard.tpl');
    const tplFresh = fs.existsSync(tpl) && fs.statSync(tpl).mtimeMs >= startedAt;
    if (!tplFresh) {
      console.error('\nFrontend build failed: app/public/dist/entry.dashboard.tpl was not produced. See the error above.\n');
      process.exitCode = 1;
      return;
    }
    if (!dashboardBundleValid(root)) {
      console.error(
        '\nFrontend build failed: dashboard JavaScript bundle is missing or looks like a broken vendor stub. See the error above.\n',
      );
      process.exitCode = 1;
    }
  });
}
