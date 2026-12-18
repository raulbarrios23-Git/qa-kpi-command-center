-- Scorecard document and write-owner record for the hosted Postgres database.
-- The app seeds config/kpis.json when scorecard_document is empty.
-- Import and reset replace the document. They do not clear app_access.

CREATE TABLE IF NOT EXISTS scorecard_document (
  id integer PRIMARY KEY CHECK (id = 1),
  document jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_access (
  id integer PRIMARY KEY CHECK (id = 1),
  owner_sub text,
  owner_user_id bigint,
  owner_label text,
  claimed_at timestamptz
);
