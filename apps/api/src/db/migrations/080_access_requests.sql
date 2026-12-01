-- Access requests: people who cannot sign in because their email is not on the allowed list.
-- Storage only. Nothing reads this table in the app and nothing acts on a row.
--
--   kind             'institute_email_issue' (has an institute email they cannot open) or
--                    'access_request' (any other email)
--   email            the address the person typed or can be reached on
--   institute_email  only for institute_email_issue
--   institute        only for access_request; one of the IITs and IIMs the form offers
--   RLS enabled like every public table; inert for the owning app role.

CREATE TABLE IF NOT EXISTS access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('institute_email_issue', 'access_request')),
  email TEXT NOT NULL CHECK (char_length(btrim(email)) BETWEEN 3 AND 254),
  full_name TEXT NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120),
  institute_email TEXT CHECK (institute_email IS NULL OR char_length(btrim(institute_email)) BETWEEN 3 AND 254),
  institute TEXT CHECK (institute IS NULL OR char_length(btrim(institute)) BETWEEN 1 AND 120),
  graduation_year INTEGER CHECK (graduation_year IS NULL OR graduation_year BETWEEN 1950 AND 2100),
  linkedin_url TEXT CHECK (linkedin_url IS NULL OR char_length(linkedin_url) <= 300),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE access_requests ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS access_requests_created_at_idx ON access_requests (created_at DESC);
