const { setTimeout: wait } = require('timers/promises');

// Text that looks like an import but is not one:
const example = "import nothing from './not-a-module'";
/* require('./also-not-a-module') */

function legacyDelay(ms) {
  return wait(ms).then(() => import('./lazy.js'));
}

module.exports = { legacyDelay, example };
