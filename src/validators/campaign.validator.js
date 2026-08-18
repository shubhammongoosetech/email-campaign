const Joi = require('joi');

// ── Create Campaign ──────────────────────────────────────────────────────────
const createCampaign = Joi.object({
  name: Joi.string().trim().max(255).required(),
  subject: Joi.string().trim().max(255).required(),
  sender_email: Joi.string().email({ tlds: { allow: false } }).required(),
  content: Joi.string().trim().required(),
  // scheduled_at is optional here — can also be set when scheduling
  scheduled_at: Joi.date().iso().greater('now').optional().messages({
    'date.greater': 'scheduled_at must be a future date',
  }),
});

// ── Add Recipients ───────────────────────────────────────────────────────────
const addRecipients = Joi.object({
  recipients: Joi.array()
    .items(
      Joi.object({
        name: Joi.string().trim().max(255).required(),
        email: Joi.string().email({ tlds: { allow: false } }).required(),
      })
    )
    .min(1)
    .required(),
});

// ── Schedule Campaign ────────────────────────────────────────────────────────
const scheduleCampaign = Joi.object({
  // Optional: override the scheduled_at set at campaign creation
  scheduled_at: Joi.date().iso().greater('now').optional().messages({
    'date.greater': 'scheduled_at must be a future date',
  }),
});

// ── List Campaigns (query params) ────────────────────────────────────────────
const listCampaigns = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string().valid('draft', 'scheduled', 'processing', 'completed').optional(),
  search: Joi.string().trim().max(255).optional(),
  sort_by: Joi.string().valid('created_at', 'name', 'scheduled_at').default('created_at'),
  sort_order: Joi.string().valid('asc', 'desc').default('desc'),
});

module.exports = { createCampaign, addRecipients, scheduleCampaign, listCampaigns };
