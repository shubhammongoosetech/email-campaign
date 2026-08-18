// Test setup: runs before every test file.
// 1. beforeAll  — create tables from schema.sql (if not already there)
// 2. beforeEach — wipe rows so each test starts completely clean
// 3. afterAll   — close the pool

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('../src/db/pool');

// Run the schema SQL once before the whole test suite
beforeAll(async () => {
  const schema = fs.readFileSync(
    path.join(__dirname, '../src/db/schema.sql'),
    'utf8'
  );
  await pool.query(schema);
}, 30000);

// Delete all rows between tests (CASCADE clears recipients when campaigns are deleted)
beforeEach(async () => {
  await pool.query('DELETE FROM recipients');
  await pool.query('DELETE FROM campaigns');
});

// Release the pool when Jest finishes
afterAll(async () => {
  await pool.end();
});
