// Vercel function: every request that is not a public file comes here (see vercel.json).
module.exports = require('../lib/app').handler;
