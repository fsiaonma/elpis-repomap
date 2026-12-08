const ms = require('ms');

const port = Number(process.env.PORT ?? 3000);
console.log(`would listen on ${port}; a day is ${ms('1d')} ms`);
