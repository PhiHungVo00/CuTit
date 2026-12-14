-- Fixture-only; this is NOT an app migration. No schema registration or live data.
CREATE TABLE qa_diligence_grants (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  policy text NOT NULL,
  granted_at timestamptz NOT NULL
);
CREATE TABLE qa_diligence_attempts (
  id uuid PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES qa_diligence_grants(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  lesson text NOT NULL,
  release integer NOT NULL CHECK (release > 0),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  opened_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > opened_at),
  total integer NOT NULL CHECK (total BETWEEN 1 AND 32),
  first_right integer NOT NULL DEFAULT 0 CHECK (first_right BETWEEN 0 AND total),
  cursor integer NOT NULL DEFAULT 0 CHECK (cursor BETWEEN 0 AND 3 * total),
  plan jsonb,
  completed_at timestamptz,
  UNIQUE(grant_id, request_id),
  CHECK (completed_at IS NULL OR
         (completed_at >= opened_at AND completed_at < expires_at AND cursor >= total AND plan IS NULL))
);
CREATE INDEX qa_diligence_window ON qa_diligence_attempts(grant_id, completed_at);
CREATE UNIQUE INDEX qa_diligence_one_open ON qa_diligence_attempts(grant_id) WHERE plan IS NOT NULL;
