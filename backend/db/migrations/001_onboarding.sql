CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  username TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('CUSTOMER', 'REVIEWER')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_unique ON users (lower(username)) WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ANALYZING','READY_FOR_REVIEW','CORRECTION_REQUIRED','MANUAL_REVIEW','APPROVED','REJECTED')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  full_name TEXT,
  date_of_birth DATE,
  address TEXT,
  declared_snapshot JSONB,
  extracted_fields JSONB,
  issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_correction JSONB,
  analysis_mode TEXT CHECK (analysis_mode IN ('live','mock')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  media_type TEXT NOT NULL DEFAULT 'text/plain',
  original_name TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  page_text JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(application_id, revision)
);

CREATE TABLE IF NOT EXISTS analysis_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  run_status TEXT NOT NULL CHECK (run_status IN ('RUNNING','COMPLETED','FAILED','EXPIRED')),
  mode TEXT CHECK (mode IN ('live','mock')),
  model_id TEXT,
  prompt_version TEXT,
  policy_version TEXT NOT NULL DEFAULT 'policy-v1',
  extracted_fields JSONB,
  failure_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS one_running_analysis_per_application ON analysis_runs(application_id) WHERE run_status='RUNNING';

CREATE TABLE IF NOT EXISTS audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  revision INTEGER NOT NULL,
  old_status TEXT,
  new_status TEXT NOT NULL,
  reason_code TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS review_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  reviewer_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('REQUEST_CORRECTION','APPROVE','REJECT')),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS applications_customer_updated_idx ON applications(customer_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS applications_status_updated_idx ON applications(status,updated_at DESC);
CREATE INDEX IF NOT EXISTS analysis_runs_application_idx ON analysis_runs(application_id,revision,created_at DESC);
CREATE INDEX IF NOT EXISTS audit_events_application_idx ON audit_events(application_id,created_at,id);
