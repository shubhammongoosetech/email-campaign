/**
 * Integration Tests — Email Campaign API
 *
 * Required test cases from the assignment:
 *   1. Creating a valid campaign
 *   2. Rejecting invalid input
 *   3. Preventing duplicate recipients
 *   4. Preventing a campaign without recipients from being scheduled
 *   5. Preventing a campaign from being processed twice
 *   6. Returning correct campaign statistics
 */

require('./setup');
const request = require('supertest');
const app = require('../src/app');
const pool = require('../src/db/pool');


// ── Shared helpers ────────────────────────────────────────────────────────────

const future = () => {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString();
};

const past = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString();
};

// Create a campaign via the API
const createCampaign = (overrides = {}) =>
  request(app).post('/api/campaigns').send({
    name: 'Test Campaign',
    subject: 'Test Subject',
    sender_email: 'sender@example.com',
    content: 'Hello world!',
    ...overrides,
  });

// Add recipients via the API
const addRecipients = (id, recipients) =>
  request(app).post(`/api/campaigns/${id}/recipients`).send({ recipients });

// Schedule a campaign via the API
const schedule = (id, scheduled_at = future()) =>
  request(app).post(`/api/campaigns/${id}/schedule`).send({ scheduled_at });

// ─────────────────────────────────────────────────────────────────────────────

// ── Test 1: Creating a valid campaign ─────────────────────────────────────────
describe('POST /api/campaigns', () => {
  it('creates a campaign and returns status draft', async () => {
    const res = await createCampaign();

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('draft');
    expect(res.body.data.id).toBeDefined();
  });

  it('stores the correct fields', async () => {
    const res = await createCampaign({ name: 'My Campaign', scheduled_at: future() });

    expect(res.body.data.name).toBe('My Campaign');
    expect(res.body.data.sender_email).toBe('sender@example.com');
  });

  // ── Test 2: Rejecting invalid input ─────────────────────────────────────────
  it('rejects a missing name', async () => {
    const res = await request(app).post('/api/campaigns').send({
      subject: 'Subject',
      sender_email: 'sender@example.com',
      content: 'Content',
    });

    expect(res.status).toBe(422);
    expect(res.body.errors.some((e) => e.field === 'name')).toBe(true);
  });

  it('rejects an invalid sender email', async () => {
    const res = await createCampaign({ sender_email: 'not-an-email' });

    expect(res.status).toBe(422);
    expect(res.body.errors.some((e) => e.field === 'sender_email')).toBe(true);
  });

  it('rejects a past scheduled_at', async () => {
    const res = await createCampaign({ scheduled_at: past() });

    expect(res.status).toBe(422);
    expect(res.body.errors.some((e) => e.field === 'scheduled_at')).toBe(true);
  });
});

// ── Test 3: Preventing duplicate recipients ──────────────────────────────────
describe('POST /api/campaigns/:id/recipients', () => {
  let campaignId;

  beforeEach(async () => {
    const res = await createCampaign();
    campaignId = res.body.data.id;
  });

  it('adds valid recipients', async () => {
    const res = await addRecipients(campaignId, [
      { name: 'Alice', email: 'alice@example.com' },
      { name: 'Bob', email: 'bob@example.com' },
    ]);

    expect(res.status).toBe(201);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0].status).toBe('pending');
  });

  it('rejects duplicates within the same request', async () => {
    const res = await addRecipients(campaignId, [
      { name: 'Alice', email: 'alice@example.com' },
      { name: 'Alice 2', email: 'alice@example.com' }, // same email
    ]);

    expect(res.status).toBe(422);
  });

  it('rejects an email already in the campaign', async () => {
    await addRecipients(campaignId, [{ name: 'Alice', email: 'alice@example.com' }]);

    const res = await addRecipients(campaignId, [
      { name: 'Alice Again', email: 'alice@example.com' },
    ]);

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already exist/i);
  });

  it('rejects an invalid recipient email', async () => {
    const res = await addRecipients(campaignId, [{ name: 'Bob', email: 'bad-email' }]);
    expect(res.status).toBe(422);
  });

  it('returns 404 for a non-existent campaign', async () => {
    const res = await addRecipients('00000000-0000-0000-0000-000000000000', [
      { name: 'Alice', email: 'alice@example.com' },
    ]);
    expect(res.status).toBe(404);
  });
});

// ── Test 4: Preventing scheduling without recipients ──────────────────────────
describe('POST /api/campaigns/:id/schedule', () => {
  let campaignId;

  beforeEach(async () => {
    const res = await createCampaign();
    campaignId = res.body.data.id;
  });

  it('schedules a draft campaign that has recipients', async () => {
    await addRecipients(campaignId, [{ name: 'Alice', email: 'alice@example.com' }]);

    const res = await schedule(campaignId);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('scheduled');
  });

  it('rejects scheduling a campaign with no recipients', async () => {
    const res = await schedule(campaignId);

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/recipient/i);
  });

  it('rejects scheduling with a past date', async () => {
    await addRecipients(campaignId, [{ name: 'Alice', email: 'alice@example.com' }]);

    const res = await request(app)
      .post(`/api/campaigns/${campaignId}/schedule`)
      .send({ scheduled_at: past() });

    expect(res.status).toBe(422);
  });

  it('rejects scheduling an already scheduled campaign', async () => {
    await addRecipients(campaignId, [{ name: 'Alice', email: 'alice@example.com' }]);
    await schedule(campaignId);

    const res = await schedule(campaignId);

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/draft/i);
  });
});

// ── Test 5: Preventing double processing ─────────────────────────────────────
describe('POST /api/campaigns/process', () => {
  // Helper: create a campaign that is already "due" (scheduled in the past)
  const createDueCampaign = async () => {
    const res = await createCampaign();
    const id = res.body.data.id;
    await addRecipients(id, [
      { name: 'Alice', email: 'alice@example.com' },
      { name: 'Bob', email: 'bob@example.com' },
    ]);
    // Bypass the future-date check by writing directly to the DB
    await pool.query(
      `UPDATE campaigns SET status = 'scheduled', scheduled_at = $1 WHERE id = $2`,
      [past(), id]
    );
    return id;
  };

  it('processes scheduled campaigns and marks them completed', async () => {
    const id = await createDueCampaign();

    const res = await request(app).post('/api/campaigns/process').send();

    expect(res.status).toBe(200);
    expect(res.body.data.processed).toBe(1);
    expect(res.body.data.campaigns).toContain(id);

    const { rows: [campaign] } = await pool.query(
      'SELECT * FROM campaigns WHERE id = $1', [id]
    );
    expect(campaign.status).toBe('completed');

    const { rows: recipients } = await pool.query(
      'SELECT * FROM recipients WHERE campaign_id = $1', [id]
    );
    recipients.forEach((r) => {
      expect(['delivered', 'failed']).toContain(r.status);
    });
  });

  it('does not process the same campaign twice', async () => {
    await createDueCampaign();

    // First call processes the campaign
    const first = await request(app).post('/api/campaigns/process').send();
    expect(first.body.data.processed).toBe(1);

    // Second call — campaign is now "completed", nothing to pick up
    const second = await request(app).post('/api/campaigns/process').send();
    expect(second.body.data.processed).toBe(0);
  });

  it('returns 0 when no campaigns are due', async () => {
    const res = await request(app).post('/api/campaigns/process').send();
    expect(res.status).toBe(200);
    expect(res.body.data.processed).toBe(0);
  });
});

// ── Test 6: Correct campaign statistics ──────────────────────────────────────
describe('GET /api/campaigns/:id/statistics', () => {
  it('returns correct counts after manual status assignment', async () => {
    const res1 = await createCampaign();
    const id = res1.body.data.id;

    await addRecipients(id, [
      { name: 'Alice', email: 'alice@example.com' },
      { name: 'Bob', email: 'bob@example.com' },
      { name: 'Charlie', email: 'charlie@example.com' },
    ]);

    // Set specific statuses directly in DB for a deterministic test
    await pool.query(`UPDATE campaigns SET status = 'completed' WHERE id = $1`, [id]);
    await pool.query(`UPDATE recipients SET status = 'delivered' WHERE campaign_id = $1 AND email = $2`, [id, 'alice@example.com']);
    await pool.query(`UPDATE recipients SET status = 'failed'    WHERE campaign_id = $1 AND email = $2`, [id, 'bob@example.com']);
    // charlie stays "pending"

    const res = await request(app).get(`/api/campaigns/${id}/statistics`);

    expect(res.status).toBe(200);
    expect(res.body.data.statistics).toMatchObject({
      total_recipients: 3,
      delivered: 1,
      failed: 1,
      pending: 1,
    });
  });

  it('returns zeros for a new campaign with no recipients', async () => {
    const res1 = await createCampaign();
    const res = await request(app).get(`/api/campaigns/${res1.body.data.id}/statistics`);

    expect(res.status).toBe(200);
    expect(res.body.data.statistics.total_recipients).toBe(0);
    expect(res.body.data.statistics.delivery_rate).toBe('0.00%');
  });

  it('returns 404 for unknown campaign', async () => {
    const res = await request(app).get('/api/campaigns/00000000-0000-0000-0000-000000000000/statistics');
    expect(res.status).toBe(404);
  });
});

// ── Bonus: List & pagination ──────────────────────────────────────────────────
describe('GET /api/campaigns', () => {
  beforeEach(async () => {
    await Promise.all([
      createCampaign({ name: 'Alpha' }),
      createCampaign({ name: 'Beta' }),
      createCampaign({ name: 'Gamma' }),
    ]);
  });

  it('returns paginated results', async () => {
    const res = await request(app).get('/api/campaigns?page=1&limit=2');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.pagination.total).toBe(3);
    expect(res.body.pagination.total_pages).toBe(2);
  });

  it('filters by status', async () => {
    const res = await request(app).get('/api/campaigns?status=draft');
    res.body.data.forEach((c) => expect(c.status).toBe('draft'));
  });

  it('searches by campaign name', async () => {
    const res = await request(app).get('/api/campaigns?search=Alpha');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].name).toBe('Alpha');
  });

  it('rejects invalid status value', async () => {
    const res = await request(app).get('/api/campaigns?status=badvalue');
    expect(res.status).toBe(422);
  });
});

// ── Bonus: Campaign details ───────────────────────────────────────────────────
describe('GET /api/campaigns/:id', () => {
  it('returns campaign with its recipients', async () => {
    const res1 = await createCampaign();
    const id = res1.body.data.id;
    await addRecipients(id, [{ name: 'Alice', email: 'alice@example.com' }]);

    const res = await request(app).get(`/api/campaigns/${id}`);

    expect(res.status).toBe(200);
    expect(res.body.data.recipients).toHaveLength(1);
    expect(res.body.data.recipients[0].email).toBe('alice@example.com');
  });

  it('returns 404 for unknown id', async () => {
    const res = await request(app).get('/api/campaigns/00000000-0000-0000-0000-000000000000');
    expect(res.status).toBe(404);
  });
});
