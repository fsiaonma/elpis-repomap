// In production mode (`npm start`) elpis reads this file, not config.local.js.
// People who self-host should have one file to maintain, so this passes
// config.local.js through. When that file does not exist the result is empty.

let userConfig = {};

try {
  userConfig = require('./config.local.js');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || !String(error.message).includes('config.local.js')) {
    throw error;
  }
}

module.exports = userConfig;
