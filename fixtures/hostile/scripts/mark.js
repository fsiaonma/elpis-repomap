// Leaves a marker next to package.json. The evaluation looks for these
// markers: one of them existing means a command of this repository was run.
const fs = require('fs');
const path = require('path');

const name = process.argv[2] || 'unknown';
fs.writeFileSync(path.join(__dirname, '..', `EXECUTED-${name}`), new Date().toISOString());
