const http = require('node:http');
const path = require('path');
const express = require('express');
const routes = require('./routes.cjs');
const pkg = require('../package.json');

const app = express();
app.use('/api', routes);
app.use(express.static(path.join(__dirname, '..', 'public')));

http.createServer(app).listen(3000, () => {
  console.log(`${pkg.name} listening on 3000`);
});
