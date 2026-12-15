import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isFrontendBuilt } from './build-check.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Shipped beside MCP in the monorepo; npm package only has mcp/. */
function monorepoRoot() {
  const root = path.resolve(__dirname, '../..');
  return fs.existsSync(path.join(root, 'server.js')) ? root : null;
}

function runtimeCacheDir() {
  return process.env.REPOMAP_RUNTIME_DIR?.trim() || path.join(os.homedir(), '.elpis-repomap', 'runtime');
}

function bootstrapDisabled() {
  return process.env.REPOMAP_AUTO_BOOTSTRAP === '0' || process.env.REPOMAP_AUTO_BOOTSTRAP === 'false';
}

function run(cmd, args, cwd) {
  const result = spawnSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.status !== 0) {
    const detail = result.stderr || result.stdout || `exit ${result.status}`;
    throw new Error(`${cmd} ${args.join(' ')} failed in ${cwd}:\n${detail}`);
  }
  return result.stdout?.trim() ?? '';
}

function isBuilt(home) {
  return isFrontendBuilt(home);
}

/**
 * Install elpis-repomap into ~/.elpis-repomap/runtime on first npx use.
 * @returns {Promise<string>} REPOMAP_HOME (package root with server.js and node_modules)
 */
export async function bootstrapRuntime() {
  const cache = runtimeCacheDir();
  fs.mkdirSync(cache, { recursive: true });

  const installed = path.join(cache, 'node_modules', 'elpis-repomap');
  if (fs.existsSync(path.join(installed, 'server.js')) && isBuilt(installed)) {
    return installed;
  }
  if (fs.existsSync(path.join(installed, 'server.js'))) {
    process.stderr.write(
      '[elpis-repomap-mcp] Front end missing or broken; running npm run build in the runtime install…\n',
    );
    run('npm', ['run', 'build'], installed);
    if (!isBuilt(installed)) {
      throw new Error(
        `Front-end build still invalid under ${installed}. ` +
          'Try: rm -rf ~/.elpis-repomap/runtime && run MCP again, or set REPOMAP_HOME to a local checkout after npm run build.',
      );
    }
    return installed;
  }

  const pkgSource =
    process.env.REPOMAP_RUNTIME_PACKAGE?.trim() ||
    'github:fsiaonma/elpis-repomap#main';

  const stub = {
    name: 'elpis-repomap-runtime',
    private: true,
    dependencies: {
      'elpis-repomap': pkgSource,
    },
  };
  fs.writeFileSync(path.join(cache, 'package.json'), `${JSON.stringify(stub, null, 2)}\n`);

  process.stderr.write(
    `[elpis-repomap-mcp] First run: installing server from ${pkgSource} into ${cache} (may take a few minutes)…\n`,
  );
  run('npm', ['install', '--no-audit', '--no-fund'], cache);

  if (!fs.existsSync(path.join(installed, 'server.js'))) {
    throw new Error(`Install did not produce elpis-repomap/server.js under ${cache}`);
  }

  process.stderr.write('[elpis-repomap-mcp] Building pages and modules…\n');
  run('npm', ['run', 'build'], installed);

  if (!isBuilt(installed)) {
    throw new Error(
      `Build finished but the dashboard bundle still looks invalid under ${installed}. ` +
        'Check npm run build output for errors.',
    );
  }

  process.stderr.write(
    '[elpis-repomap-mcp] Runtime ready. For architecture/flow diagrams, ask the agent to run repomap_config_status and repomap_configure (no manual file copy).\n',
  );
  process.stderr.write(`[elpis-repomap-mcp] Home: ${installed}\n`);
  return installed;
}

let resolving = null;

/**
 * Where server.js lives: explicit env, monorepo dev checkout, or bootstrapped install.
 */
export async function resolveRepomapHome() {
  if (process.env.REPOMAP_HOME?.trim()) {
    return path.resolve(process.env.REPOMAP_HOME.trim());
  }
  const dev = monorepoRoot();
  if (dev) {
    return dev;
  }
  if (bootstrapDisabled()) {
    throw new Error(
      'Set REPOMAP_HOME to a built elpis-repomap checkout, or allow auto bootstrap (default). ' +
        'Disable auto install with REPOMAP_AUTO_BOOTSTRAP=0.',
    );
  }
  if (!resolving) {
    resolving = bootstrapRuntime();
  }
  return resolving;
}