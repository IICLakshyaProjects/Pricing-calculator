// Runs the pricing calculator on your own computer. Start with:  node server.js
// Settings are read from .env (restart the server after changing it).
// Vercel does not use this file; it uses api/index.js.
const http = require('http');
const path = require('path');

try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* use real environment variables */ }
const { handler, settings } = require('./lib/app');
const { HOST = '127.0.0.1', PORT = '3000' } = process.env;

const { problem } = settings();
if (problem) { console.error(problem); process.exit(1); }
http.createServer(handler).listen(Number(PORT), HOST, () => console.log(`Pricing calculator: http://localhost:${PORT}`));
