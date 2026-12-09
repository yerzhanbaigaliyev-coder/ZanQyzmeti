import app from './app.js';
import { config } from './config.js';
import { pool } from './db.js';

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log('ZanQyzmeti API listening on port', config.port);
  console.log('Administrator panel available at /admin');
});

async function shutdown(signal) {
  console.log(signal, 'received. Closing API...');
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
