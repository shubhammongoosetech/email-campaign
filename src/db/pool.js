const { Pool } = require('pg');
const config = require('../config');

// One connection pool shared across the whole app
const pool = new Pool({
  host:     config.db.host,
  port:     config.db.port,
  database: config.db.database,
  user:     config.db.user,
  password: config.db.password,
});

// Log a warning if a pool error occurs (rare, but good to know about)
pool.on('error', (err) => {
  console.error('Unexpected database pool error:', err.message);
});

module.exports = pool;
