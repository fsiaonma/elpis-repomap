import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveRepomapHome } from './bootstrap.js';
import { baseUrl, parseBaseUrl } from './config.js';
import { syncConfigFromEnv } from './local-config.js';
import { pingRepomap, waitReady } from './http.js';
import { assertFrontendBuilt } from './build-check.js';

/** @type {import('node:child_process').ChildProcess | null} */
let spawned = null;
let spawnPromise = null;

/**
 * Ensure repomap HTTP server is reachable; spawn server.js from REPOMAP_HOME when needed (plan B).
 */
export async function ensureServer() {
  const url = baseUrl();
  if (await pingRepomap(url)) {
    return { baseUrl: url, spawned: false };
  }
  if (!spawnPromise) {
    spawnPromise = startServer(url);
  }
  return spawnPromise;
}

async function startServer(url) {
  const home = await resolveRepomapHome();
  syncConfigFromEnv(home);
  const serverFile = path.join(home, 'server.js');
  if (!fs.existsSync(serverFile)) {
    throw new Error(`REPOMAP_HOME is not an elpis-repomap checkout (missing server.js): ${home}`);
  }
  assertFrontendBuilt(home);
  const { hostname, port } = parseBaseUrl(url);
  if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
    throw new Error(`MCP auto-start only supports loopback URLs, got ${url}`);
  }

  spawned = spawn('node', ['server.js'], {
    cwd: home,
    env: {
      ...process.env,
      IP: '127.0.0.1',
      PORT: String(port),
      _ENV: process.env._ENV || 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  spawned.stderr?.on('data', (chunk) => {
    const line = String(chunk);
    if (line.toLowerCase().includes('error')) {
      process.stderr.write(`[repomap] ${line}`);
    }
  });

  spawned.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      process.stderr.write(`[repomap] server exited with code ${code}\n`);
    }
    spawned = null;
    spawnPromise = null;
  });

  await waitReady(url);
  return { baseUrl: url, spawned: true };
}