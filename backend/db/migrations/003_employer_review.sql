ALTER TABLE applications DROP CONSTRAINT applications_status_check;
ALTER TABLE applications ADD CONSTRAINT applications_status_check
  CHECK (status IN ('DRAFT', 'ANALYZING', 'READY_FOR_REVIEW', 'CORRECTION_REQUIRED',
    'MANUAL_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'));

ALTER TABLE review_decisions DROP CONSTRAINT review_decisions_action_check;
ALTER TABLE review_decisions ADD CONSTRAINT review_decisions_action_check
  CHECK (action IN ('REQUEST_CORRECTION', 'RESOLVE_AMBIGUITY', 'APPROVE', 'REJECT', 'MARK_UNDER_REVIEW'));

ALTER TABLE audit_events
  DROP CONSTRAINT audit_events_old_status_check,
  DROP CONSTRAINT audit_events_new_status_check;
ALTER TABLE audit_events
  ADD CONSTRAINT audit_events_old_status_check
    CHECK (old_status IN ('DRAFT', 'ANALYZING', 'READY_FOR_REVIEW', 'CORRECTION_REQUIRED',
      'MANUAL_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'REJECTED')),
  ADD CONSTRAINT audit_events_new_status_check
    CHECK (new_status IN ('DRAFT', 'ANALYZING', 'READY_FOR_REVIEW', 'CORRECTION_REQUIRED',
      'MANUAL_REVIEW', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'));
