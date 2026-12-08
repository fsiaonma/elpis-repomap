import md5 from 'md5';

// The same request signature as elpis's own request helper
// ($elpisCommon/curl.js). That helper returns a finished response, and a
// progress stream has to be read while it arrives, so the request is made
// here.
const SIGN_KEY = 'klx05hb3n1c9ujp8uhxbs2ikkiowp212';

function signedHeaders() {
  const st = Date.now();
  const headers = { s_t: String(st), s_sign: md5(`${SIGN_KEY}_${st}`) };
  if (window.projKey) {
    headers.proj_key = window.projKey;
  }
  return headers;
}

/** Split what has arrived into complete events; return the rest. */
function takeEvents(buffer, onEvent) {
  const blocks = buffer.split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    let name = 'message';
    const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        name = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).trim());
      }
      // Lines starting with ":" keep the connection alive and carry nothing.
    }
    if (data.length === 0) {
      continue;
    }
    try {
      onEvent(name, JSON.parse(data.join('\n')));
    } catch {
      // Not ours to read.
    }
  }
  return rest;
}

/**
 * Follow the progress of an analysis.
 *
 * `onEvent(name, data)` is called for `step`, `delta` and `done`.
 * `onLost()` is called when the stream ends, or cannot be opened, before
 * `done` arrived; the caller can then fall back to asking now and then.
 * Returns a function that stops following.
 */
export function watchProgress(id, { onEvent, onLost }) {
  const controller = new AbortController();
  let finished = false;

  (async () => {
    try {
      const response = await fetch(`/api/proj/analysis/${encodeURIComponent(id)}/events`, {
        headers: signedHeaders(),
        signal: controller.signal,
      });
      const type = response.headers.get('content-type') ?? '';
      if (!response.ok || !response.body || !type.includes('text/event-stream')) {
        throw new Error('not a progress stream');
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        buffer = takeEvents(buffer + decoder.decode(value, { stream: true }), (name, data) => {
          if (name === 'done') {
            finished = true;
          }
          onEvent(name, data);
        });
      }
      if (!finished && !controller.signal.aborted) {
        onLost();
      }
    } catch {
      if (!finished && !controller.signal.aborted) {
        onLost();
      }
    }
  })();

  return () => controller.abort();
}
