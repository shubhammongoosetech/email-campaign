require('dotenv').config();
const app = require('./app');
const pool = require('./db/pool');
const config = require('./config');
const logger = require('./utils/logger');

async function start() {
  // Verify DB is reachable before accepting requests
  await pool.query('SELECT 1');
  logger.info('Database connected.');

  const server = app.listen(config.port, () => {
    logger.info(`Server running on http://localhost:${config.port} [${config.env}]`);
    logger.info(`Health: http://localhost:${config.port}/health`);
  });

  // Graceful shutdown: stop accepting connections, drain the pool
  const shutdown = () => {
    logger.info('Shutting down...');
    server.close(async () => {
      await pool.end();
      logger.info('Done. Bye!');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
