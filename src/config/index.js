require('dotenv').config();

// All config comes from .env — never hardcode credentials
const config = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT, 10) || 3000,

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 5432,
    // Use a separate DB for tests so dev data is never touched
    database:
      process.env.NODE_ENV === 'test'
        ? process.env.DB_TEST_NAME || 'email_campaign_test_db'
        : process.env.DB_NAME || 'email_campaign_db',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
  },

  logLevel: process.env.LOG_LEVEL || 'info',
};

module.exports = config;
