const pool = require('../db/pool');
const logger = require('../utils/logger');
const { AppError } = require('../middleware/index');

// ── Helper ────────────────────────────────────────────────────────────────────

// Fetch a single campaign by id, or throw a 404 error
async function findCampaign(id, client = pool) {
  const { rows } = await client.query(
    'SELECT * FROM campaigns WHERE id = $1',
    [id]
  );
  if (rows.length === 0) throw new AppError(`Campaign '${id}' not found.`, 404);
  return rows[0];
}

// ── 1. Create Campaign ────────────────────────────────────────────────────────

async function createCampaign(data) {
  const { rows } = await pool.query(
    `INSERT INTO campaigns (name, subject, sender_email, content, scheduled_at, status)
     VALUES ($1, $2, $3, $4, $5, 'draft')
     RETURNING *`,
    [data.name, data.subject, data.sender_email, data.content, data.scheduled_at || null]
  );

  const campaign = rows[0];
  logger.info(`Campaign created: ${campaign.id}`);
  return campaign;
}

// ── 2. Add Recipients ─────────────────────────────────────────────────────────

async function addRecipients(campaignId, recipients) {
  const campaign = await findCampaign(campaignId);

  // Only draft campaigns can have recipients added
  if (campaign.status !== 'draft') {
    throw new AppError(`Cannot add recipients to a '${campaign.status}' campaign.`, 409);
  }

  // Check for duplicates within the incoming request
  const emails = recipients.map((r) => r.email.toLowerCase());
  if (new Set(emails).size !== emails.length) {
    throw new AppError('Duplicate email addresses in your request.', 422);
  }

  // Check for emails already stored in this campaign
  const { rows: existing } = await pool.query(
    `SELECT email FROM recipients WHERE campaign_id = $1 AND email = ANY($2)`,
    [campaignId, emails]
  );

  if (existing.length > 0) {
    const dupes = existing.map((r) => r.email).join(', ');
    throw new AppError(`These emails already exist in the campaign: ${dupes}`, 409);
  }

  // Build a multi-row parameterised INSERT
  // Each recipient = 4 params: campaign_id, name, email, status
  const params = [];
  const placeholders = recipients.map((r, i) => {
    const base = i * 4;
    params.push(campaignId, r.name, r.email.toLowerCase(), 'pending');
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`;
  });

  const { rows: inserted } = await pool.query(
    `INSERT INTO recipients (campaign_id, name, email, status)
     VALUES ${placeholders.join(', ')}
     RETURNING *`,
    params
  );

  logger.info(`Added ${inserted.length} recipient(s) to campaign ${campaignId}`);
  return inserted;
}

// ── 3. Schedule Campaign ──────────────────────────────────────────────────────

async function scheduleCampaign(campaignId, scheduledAt) {
  const campaign = await findCampaign(campaignId);

  // Only draft campaigns can be scheduled
  if (campaign.status !== 'draft') {
    throw new AppError(
      `Only draft campaigns can be scheduled. Current status: '${campaign.status}'.`,
      409
    );
  }

  // Use the provided time or fall back to the one set at campaign creation
  const scheduleTime = scheduledAt ? new Date(scheduledAt) : campaign.scheduled_at;

  if (!scheduleTime) {
    throw new AppError('Please provide a scheduled_at datetime.', 422);
  }

  if (new Date(scheduleTime) <= new Date()) {
    throw new AppError('scheduled_at must be in the future.', 422);
  }

  // Must have at least one recipient
  const { rows: countRows } = await pool.query(
    'SELECT COUNT(*) AS count FROM recipients WHERE campaign_id = $1',
    [campaignId]
  );

  if (parseInt(countRows[0].count, 10) < 1) {
    throw new AppError('Campaign must have at least one recipient before scheduling.', 422);
  }

  const { rows } = await pool.query(
    `UPDATE campaigns
     SET status = 'scheduled', scheduled_at = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [scheduleTime, campaignId]
  );

  logger.info(`Campaign ${campaignId} scheduled for ${scheduleTime}`);
  return rows[0];
}

// ── 4. Process Campaigns (Simulate Sending) ───────────────────────────────────
//
// Finds all scheduled campaigns whose scheduled_at <= NOW() and processes them.
//
// Concurrency safety:
//   Each campaign is wrapped in a transaction with SELECT … FOR UPDATE SKIP LOCKED.
//   If two API calls hit /process at the same time, each transaction locks a
//   different campaign row, so the same campaign can never be processed twice.

async function processCampaigns() {
  // Find all campaigns that are due (scheduled_at is in the past)
  const { rows: dueCampaigns } = await pool.query(
    `SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= NOW()`
  );

  if (dueCampaigns.length === 0) {
    return { processed: 0, campaigns: [] };
  }

  const processedIds = [];

  for (const { id: campaignId } of dueCampaigns) {
    // Get a dedicated connection for the transaction
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      // Lock this campaign row; SKIP LOCKED means if another worker already
      // holds the lock, we just skip it instead of waiting
      const { rows: locked } = await client.query(
        `SELECT id FROM campaigns
         WHERE id = $1 AND status = 'scheduled'
         FOR UPDATE SKIP LOCKED`,
        [campaignId]
      );

      if (locked.length === 0) {
        // Another worker claimed this campaign — skip it
        await client.query('ROLLBACK');
        continue;
      }

      // Mark as "processing" so it is not picked up again
      await client.query(
        `UPDATE campaigns SET status = 'processing', updated_at = NOW() WHERE id = $1`,
        [campaignId]
      );

      // Fetch all pending recipients for this campaign
      const { rows: recipients } = await client.query(
        `SELECT id FROM recipients WHERE campaign_id = $1 AND status = 'pending'`,
        [campaignId]
      );

      // Randomly mark each recipient as delivered (80%) or failed (20%)
      for (const { id: recipientId } of recipients) {
        const status = Math.random() < 0.8 ? 'delivered' : 'failed';
        await client.query(
          `UPDATE recipients SET status = $1, updated_at = NOW() WHERE id = $2`,
          [status, recipientId]
        );
      }

      // Mark the campaign as completed
      await client.query(
        `UPDATE campaigns SET status = 'completed', updated_at = NOW() WHERE id = $1`,
        [campaignId]
      );

      await client.query('COMMIT');
      logger.info(`Campaign ${campaignId} completed (${recipients.length} recipients)`);
      processedIds.push(campaignId);

    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release(); // always return the connection to the pool
    }
  }

  return { processed: processedIds.length, campaigns: processedIds };
}

// ── 5. List Campaigns ─────────────────────────────────────────────────────────

async function listCampaigns(query) {
  const { page, limit, status, search, sort_by, sort_order } = query;
  const offset = (page - 1) * limit;

  // Build WHERE clause dynamically
  const conditions = [];
  const params = [];

  if (status) {
    params.push(status);
    conditions.push(`status = $${params.length}`);
  }

  if (search) {
    params.push(`%${search}%`);
    conditions.push(`name ILIKE $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Whitelist sort columns to prevent SQL injection (never interpolate user input directly)
  const allowedCols = { created_at: true, name: true, scheduled_at: true };
  const sortCol = allowedCols[sort_by] ? sort_by : 'created_at';
  const sortDir = sort_order === 'asc' ? 'ASC' : 'DESC';

  // Total count (for pagination metadata)
  const { rows: countRows } = await pool.query(
    `SELECT COUNT(*) AS count FROM campaigns ${where}`,
    params
  );
  const total = parseInt(countRows[0].count, 10);

  // Paginated results
  const { rows: campaigns } = await pool.query(
    `SELECT * FROM campaigns ${where}
     ORDER BY ${sortCol} ${sortDir}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  return {
    campaigns,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.ceil(total / limit),
    },
  };
}

// ── 6. Campaign Details ───────────────────────────────────────────────────────

async function getCampaignDetails(id) {
  const campaign = await findCampaign(id);

  const { rows: recipients } = await pool.query(
    `SELECT id, name, email, status, created_at
     FROM recipients
     WHERE campaign_id = $1
     ORDER BY created_at ASC`,
    [id]
  );

  return { ...campaign, recipients };
}

// ── 7. Campaign Statistics ────────────────────────────────────────────────────

async function getCampaignStatistics(id) {
  const campaign = await findCampaign(id);

  // GROUP BY status gives us the counts in one query
  const { rows: statRows } = await pool.query(
    `SELECT status, COUNT(*) AS count
     FROM recipients
     WHERE campaign_id = $1
     GROUP BY status`,
    [id]
  );

  const counts = { pending: 0, delivered: 0, failed: 0 };
  statRows.forEach((r) => {
    counts[r.status] = parseInt(r.count, 10);
  });

  const total = counts.pending + counts.delivered + counts.failed;

  return {
    campaign: {
      id: campaign.id,
      name: campaign.name,
      subject: campaign.subject,
      status: campaign.status,
      scheduled_at: campaign.scheduled_at,
      created_at: campaign.created_at,
    },
    statistics: {
      total_recipients: total,
      delivered: counts.delivered,
      failed: counts.failed,
      pending: counts.pending,
      delivery_rate: total > 0 ? `${((counts.delivered / total) * 100).toFixed(2)}%` : '0.00%',
    },
  };
}

module.exports = {
  createCampaign,
  addRecipients,
  scheduleCampaign,
  processCampaigns,
  listCampaigns,
  getCampaignDetails,
  getCampaignStatistics,
};
