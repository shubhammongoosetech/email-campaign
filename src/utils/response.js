// Helper functions to send consistent JSON responses across all endpoints

const success = (res, data, message = 'Success', status = 200) => {
  res.status(status).json({ success: true, message, data });
};

const error = (res, message, status = 400, errors = null) => {
  const body = { success: false, message };
  if (errors) body.errors = errors;
  res.status(status).json(body);
};

const paginated = (res, data, pagination) => {
  res.status(200).json({ success: true, data, pagination });
};

module.exports = { success, error, paginated };
