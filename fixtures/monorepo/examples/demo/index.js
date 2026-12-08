const express = require('express');
const { add } = require('@acme/shared');

express()
  .get('/', (request, response) => response.send(String(add(1, 2))))
  .listen(3000);
