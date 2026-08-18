const winston = require('winston');
const config = require('../config');

// Simple logger: prints to console during dev, stays silent during tests
const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(
    winston.format.colorize(),
    winston.format.timestamp({ format: 'HH:mm:ss' }),
    winston.format.printf(({ level, message, timestamp }) => {
      return `[${timestamp}] ${level}: ${message}`;
    })
  ),
  transports: [
    new winston.transports.Console({
      silent: config.env === 'test', // no noise in test output
    }),
  ],
});

module.exports = logger;
