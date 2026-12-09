#!/usr/bin/env node
/**
 * `npm run translate`: give finished reports their second language.
 *
 *   npm run translate -- <analysisId> [<analysisId> ...]
 *
 * For reports that were written before a report came in English and
 * Chinese, or whose translation did not complete. Only texts of the other
 * language are added to `report.json`; its claims, evidence and graphs stay
 * as they are. What a program wrote is written again by the program; what a
 * model wrote is translated by the model set in the configuration, so its
 * sentences (not the files of the repository) are sent to that service.
 *
 * It asks the running server to do it: start it first with `npm start`.
 * The port is taken from PORT, 8080 by default.
 */
const { createHash } = require('crypto');
const http = require('http');

const SIGN_KEY = 'klx05hb3n1c9ujp8uhxbs2ikkiowp212';
const port = Number(process.env.PORT) || 8080;
const ids = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));

if (ids.length === 0) {
  console.error('Usage: npm run translate -- <analysisId> [<analysisId> ...]');
  process.exit(1);
}

function post(urlPath) {
  const st = String(Date.now());
  const headers = {
    s_t: st,
    s_sign: createHash('md5').update(`${SIGN_KEY}_${st}`).digest('hex'),
    proj_key: 'workspace',
    'content-type': 'application/json',
    'content-length': 2,
  };
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method: 'POST', headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try {
          resolve(JSON.parse(text));
        } catch {
          reject(new Error(`the server answered ${res.statusCode}: ${text.slice(0, 200)}`));
        }
      });
    });
    req.on('error', reject);
    req.end('{}');
  });
}

(async () => {
  let failed = 0;
  for (const id of ids) {
    process.stdout.write(`${id}: `);
    try {
      const res = await post(`/api/proj/analysis/${encodeURIComponent(id)}/translate`);
      if (!res.success) {
        failed += 1;
        console.log(`not done: ${res.message || 'the server refused'}`);
        continue;
      }
      const { language, translated, untranslated, run } = res.data;
      const cost = translated > 0 && run?.usage ? `, ${run.usage.totalTokens.toLocaleString('en-US')} tokens` : '';
      console.log(
        `${language}: ${translated} model-written texts translated now, ${untranslated} left as written${cost}` +
          (run && run.ended !== 'completed' ? ` (the model run ended as ${run.ended})` : ''),
      );
      if (untranslated > 0) {
        failed += 1;
      }
    } catch (error) {
      failed += 1;
      console.log(
        error.code === 'ECONNREFUSED'
          ? `no server on 127.0.0.1:${port}. Start it with npm start, or set PORT.`
          : `failed: ${error.message}`,
      );
    }
  }
  process.exit(failed > 0 ? 1 : 0);
})();
