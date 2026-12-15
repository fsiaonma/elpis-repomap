import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

const SIGN_KEY = 'klx05hb3n1c9ujp8uhxbs2ikkiowp212';

export function signedHeaders() {
  const st = String(Date.now());
  const sign = createHash('md5').update(`${SIGN_KEY}_${st}`).digest('hex');
  return {
    s_t: st,
    s_sign: sign,
    proj_key: 'workspace',
    'content-type': 'application/json',
  };
}

/**
 * @param {string} baseUrl
 * @param {string} method
 * @param {string} urlPath
 * @param {unknown} [body]
 */
export function apiRequest(baseUrl, method, urlPath, body) {
  const url = new URL(urlPath, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const headers = signedHeaders();
  if (payload !== undefined) {
    headers['content-length'] = String(Buffer.byteLength(payload));
  }
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data;
          try {
            data = JSON.parse(text);
          } catch {
            reject(new Error(`${method} ${urlPath} → ${res.statusCode}: ${text.slice(0, 240)}`));
            return;
          }
          resolve({ status: res.statusCode ?? 0, data });
        });
      },
    );
    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

export async function pingRepomap(baseUrl) {
  try {
    const { status, data } = await apiRequest(baseUrl, 'GET', '/api/proj/analysis/list');
    return status === 200 && data?.success === true;
  } catch {
    return false;
  }
}

export async function waitReady(baseUrl, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < deadline) {
    try {
      await waitForPing(baseUrl);
      return;
    } catch (error) {
      last = String(error.message || error);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`repomap did not become ready at ${baseUrl}: ${last}`);
}

async function waitForPing(baseUrl) {
  if (await pingRepomap(baseUrl)) {
    return;
  }
  throw new Error('list API not ready');
}