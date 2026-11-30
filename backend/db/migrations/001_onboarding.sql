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
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE documents (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES applications(id),
  revision INTEGER NOT NULL CHECK (revision > 0),
  media_type TEXT NOT NULL,
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  page_text JSONB NOT NULL CHECK (jsonb_typeof(page_text) = 'array'),
  parse_status TEXT NOT NULL CHECK (parse_status IN ('PARSED', 'UNREADABLE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (application_id, revision),
  CHECK ((page_text = '[]'::jsonb) = (parse_status = 'UNREADABLE'))
);

CREATE TABLE analysis_runs (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES applications(id),
  revision INTEGER NOT NULL CHECK (revision > 0),
  run_status TEXT NOT NULL CHECK (run_status IN ('RUNNING', 'COMPLETED', 'FAILED', 'EXPIRED')),
  lease_expires_at TIMESTAMPTZ NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'mock')),
  model_id TEXT,
  prompt_version TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  declared_snapshot JSONB NOT NULL CHECK (jsonb_typeof(declared_snapshot) = 'object'),
  extracted_fields JSONB CHECK (jsonb_typeof(extracted_fields) = 'object'),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (mode = 'mock' OR nullif(btrim(model_id), '') IS NOT NULL),
  CHECK ((completed_at IS NULL) = (run_status = 'RUNNING')),
  CHECK ((extracted_fields IS NOT NULL) = (run_status = 'COMPLETED'))
);

CREATE TABLE exceptions (
  id UUID PRIMARY KEY,
  analysis_run_id UUID NOT NULL REFERENCES analysis_runs(id),
  field TEXT CHECK (field IN ('fullName', 'dateOfBirth', 'address')),
  issue_code TEXT NOT NULL,
  blocking BOOLEAN NOT NULL,
  resolution_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (resolution_status IN ('OPEN', 'RESOLVED')),
  evidence JSONB CHECK (jsonb_typeof(evidence) = 'object'),
  resolution_reason TEXT,
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (resolution_status = 'OPEN' AND resolution_reason IS NULL AND resolved_by IS NULL AND resolved_at IS NULL)
    OR (resolution_status = 'RESOLVED' AND resolution_reason IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  )
);

CREATE TABLE review_decisions (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES applications(id),
  revision INTEGER NOT NULL CHECK (revision > 0),
  reviewer_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL CHECK (action IN ('REQUEST_CORRECTION', 'RESOLVE_AMBIGUITY', 'APPROVE', 'REJECT')),
  reason TEXT NOT NULL CHECK (btrim(reason) <> ''),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_events (
  id UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES applications(id),
  actor_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  old_status TEXT CHECK (old_status IN (
    'DRAFT', 'ANALYZING', 'CORRECTION_REQUIRED', 'MANUAL_REVIEW',
    'READY_FOR_REVIEW', 'APPROVED', 'REJECTED'
  )),
  new_status TEXT NOT NULL CHECK (new_status IN (
    'DRAFT', 'ANALYZING', 'CORRECTION_REQUIRED', 'MANUAL_REVIEW',
    'READY_FOR_REVIEW', 'APPROVED', 'REJECTED'
  )),
  reason_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
