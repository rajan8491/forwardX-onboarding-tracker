CREATE INDEX applications_customer_list ON applications (customer_id, updated_at DESC, id);
CREATE INDEX applications_review_queue ON applications (status, updated_at DESC, id);
CREATE INDEX analysis_runs_revision_history ON analysis_runs (application_id, revision, created_at DESC, id);
CREATE UNIQUE INDEX analysis_runs_one_active ON analysis_runs (application_id) WHERE run_status = 'RUNNING';
CREATE INDEX analysis_runs_active_expiry ON analysis_runs (lease_expires_at, application_id) WHERE run_status = 'RUNNING';
CREATE INDEX exceptions_run ON exceptions (analysis_run_id);
CREATE INDEX review_decisions_revision ON review_decisions (application_id, revision, created_at, id);
CREATE INDEX audit_events_history ON audit_events (application_id, created_at, id);
