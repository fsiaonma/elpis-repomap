// Preloaded into the server that `npm run eval` starts.
//
// Writes down every program that process starts, one JSON line each, in the
// file named by REPOMAP_EVAL_SPAWN_LOG. The evaluation then checks that the
// list holds nothing but git (sdd/part1-mvp/spec.md §9, item 3).

const fs = require('fs');
const childProcess = require('child_process');

const log = process.env.REPOMAP_EVAL_SPAWN_LOG;

if (log) {
  const record = (file, args) => {
    try {
      fs.appendFileSync(log, `${JSON.stringify({ file: String(file), args: Array.isArray(args) ? args.map(String) : [] })}\n`);
    } catch {
      // The evaluation fails on an empty list, so a recorder that cannot write is noticed.
    }
  };

  // spawn, exec, execFile and fork all end here.
  const spawn = childProcess.ChildProcess.prototype.spawn;
  childProcess.ChildProcess.prototype.spawn = function (options) {
    record(options && options.file, options && options.args);
    return spawn.call(this, options);
  };

  // The synchronous ones do not.
  for (const name of ['spawnSync', 'execSync', 'execFileSync']) {
    const original = childProcess[name];
    childProcess[name] = function (file, ...rest) {
      record(file, Array.isArray(rest[0]) ? rest[0] : []);
      return original.call(this, file, ...rest);
    };
  }
}
