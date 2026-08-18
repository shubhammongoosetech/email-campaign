-- Email Campaign Management API — Database Schema
-- Run with: psql -d email_campaign_db -f src/db/schema.sql

-- ── Custom Types ─────────────────────────────────────────────────────────────
-- Use DO blocks so re-running this file does not throw "type already exists"

DO $$ BEGIN
  CREATE TYPE campaign_status AS ENUM ('draft', 'scheduled', 'processing', 'completed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE recipient_status AS ENUM ('pending', 'delivered', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── campaigns ─────────────────────────────────────────────────────────────────
-- Status flow: draft → scheduled → processing → completed

CREATE TABLE IF NOT EXISTS campaigns (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(255)     NOT NULL,
  subject       VARCHAR(255)     NOT NULL,
  sender_email  VARCHAR(255)     NOT NULL,
  content       TEXT             NOT NULL,
  scheduled_at  TIMESTAMPTZ,
  status        campaign_status  NOT NULL DEFAULT 'draft',
  created_at    TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ      NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_status     ON campaigns (status);
CREATE INDEX IF NOT EXISTS idx_campaigns_name       ON campaigns (name);
CREATE INDEX IF NOT EXISTS idx_campaigns_created_at ON campaigns (created_at);

-- ── recipients ────────────────────────────────────────────────────────────────
-- Each recipient belongs to one campaign.
-- UNIQUE(campaign_id, email) prevents duplicate email per campaign.

CREATE TABLE IF NOT EXISTS recipients (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  UUID             NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
  name         VARCHAR(255)     NOT NULL,
  email        VARCHAR(255)     NOT NULL,
  status       recipient_status NOT NULL DEFAULT 'pending',
  created_at   TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ      NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_recipient_email_per_campaign UNIQUE (campaign_id, email)
);

CREATE INDEX IF NOT EXISTS idx_recipients_campaign_id ON recipients (campaign_id);
CREATE INDEX IF NOT EXISTS idx_recipients_status      ON recipients (status);
