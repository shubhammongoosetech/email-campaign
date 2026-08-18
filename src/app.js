require('express-async-errors'); // makes async errors go to the error handler automatically
const express = require('express');
const cors = require('cors');
const campaignRoutes = require('./routes/campaign.routes');
const { errorHandler, notFound } = require('./middleware/index');

const app = express();

// Parse JSON bodies
app.use(cors());
app.use(express.json());

// Health check — quick way to verify the API is running
app.get('/health', (req, res) => {
  res.json({ success: true, message: 'API is running', env: process.env.NODE_ENV });
});

// All campaign endpoints live under /api/campaigns
app.use('/api/campaigns', campaignRoutes);

// Handle unknown routes
app.use(notFound);

// Catch all errors (thrown in controllers/services)
app.use(errorHandler);

module.exports = app;
