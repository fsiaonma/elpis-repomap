// Preloaded by `npm test`.
//
// Compiled modules require '@nestjs/common'. When elpis is installed from npm
// that package is hoisted next to it and resolves on its own. When elpis is
// linked (`npm link @fsiaonma/elpis`) it exists only inside elpis's own
// node_modules, so add that directory to the lookup path. The server does not
// need this: elpis does the same thing itself while starting
// (elpis/app/elpis.module.ts, ensureDemoModuleResolution).

const Module = require('module');
const path = require('path');

const elpisNodeModules = path.resolve(__dirname, '..', 'node_modules', '@fsiaonma', 'elpis', 'node_modules');
const current = (process.env.NODE_PATH ?? '').split(path.delimiter).filter(Boolean);

if (!current.includes(elpisNodeModules)) {
  process.env.NODE_PATH = [...current, elpisNodeModules].join(path.delimiter);
  Module._initPaths();
}
