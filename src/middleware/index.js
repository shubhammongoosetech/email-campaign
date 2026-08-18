const { error } = require('../utils/response');

// Custom error class for known business-rule violations (400, 404, 409, etc.)
class AppError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
  }
}

// Validation middleware — wraps a Joi schema and returns 422 if invalid
const validate = (schema, source = 'body') => {
  return (req, res, next) => {
    const { error: err, value } = schema.validate(req[source], {
      abortEarly: false, // collect all errors, not just the first
      stripUnknown: true, // remove extra fields
    });

    if (err) {
      const errors = err.details.map((d) => ({
        field: d.path.join('.'),
        message: d.message,
      }));
      return error(res, 'Validation failed', 422, errors);
    }

    req[source] = value; // replace with sanitised value
    next();
  };
};

// Global error handler — catches anything thrown in controllers/services
const errorHandler = (err, req, res, next) => {
  // Known business error (e.g. "campaign not found", "already scheduled")
  if (err.isOperational) {
    return error(res, err.message, err.statusCode);
  }

  // PostgreSQL duplicate key (unique constraint)
  if (err.code === '23505') {
    return error(res, 'This record already exists.', 409);
  }

  // PostgreSQL foreign key violation
  if (err.code === '23503') {
    return error(res, 'Referenced resource does not exist.', 404);
  }

  // Unexpected error — don't leak details to the client
  console.error('Unexpected error:', err);
  return error(res, 'Something went wrong. Please try again.', 500);
};

// 404 handler for routes that don't exist
const notFound = (req, res) => {
  error(res, `Route ${req.method} ${req.originalUrl} not found.`, 404);
};

module.exports = { AppError, validate, errorHandler, notFound };
