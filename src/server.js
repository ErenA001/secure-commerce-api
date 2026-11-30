import http from 'node:http';
import { createDatabase } from './database.js';
import { createHandler } from './app.js';

const db = createDatabase();
const port = Number(process.env.PORT || 3100);
const server = http.createServer(createHandler({ db }));
server.listen(port, '0.0.0.0', () => console.log(`Secure Commerce API listening on http://localhost:${port}`));
function shutdown() { server.close(() => { db.close(); process.exit(0); }); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
