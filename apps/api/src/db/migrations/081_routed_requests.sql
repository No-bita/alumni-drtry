-- Routed requests (approved 2026-12): posting to the Wall is scrapped. Every request goes only to the
-- alumni the platform picks for it, in one of two ways:
--   brokered  referral and hiring (as before): we ask each eligible alum, the first yes wins, 2 days.
--   shown     Build a business ('startups') and Something else ('general'): the request appears in
--             the targeted alumni's "Opportunities for you"; anyone can tap "I can help", which opens a
--             private conversation with the asker (several helpers, one conversation each). 7 days, or
--             until the asker closes it.
-- The Wall tables (intentcasts and friends) are kept as they are; nothing is dropped.
-- Written, not run: needs separate approval before it touches any database.

-- 1. Request kinds and how each is delivered.
ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_kind_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_kind_check
  CHECK (kind IN ('referral', 'hiring', 'startups', 'general'));

ALTER TABLE broker_requests
  ADD COLUMN IF NOT EXISTS delivery_mode TEXT NOT NULL DEFAULT 'brokered',
  -- Shown requests: the headline the asker wrote (brokered requests build theirs from role/company).
  ADD COLUMN IF NOT EXISTS title TEXT,
  -- How the audience was picked, kept for support and tuning (e.g. what Ask read from the text).
  ADD COLUMN IF NOT EXISTS targeting JSONB,
  -- The asker closed a shown request before it ran out.
  ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;

ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_delivery_mode_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_delivery_mode_check
  CHECK (delivery_mode IN ('brokered', 'shown'));

-- Referral and hiring are always brokered; startups and general are always shown.
ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_kind_delivery_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_kind_delivery_check
  CHECK ((kind IN ('referral', 'hiring')) = (delivery_mode = 'brokered'));

-- 2. Company and job function only describe brokered requests now.
ALTER TABLE broker_requests ALTER COLUMN company DROP NOT NULL;
ALTER TABLE broker_requests ALTER COLUMN job_function DROP NOT NULL;
ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_brokered_fields_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_brokered_fields_check
  CHECK (delivery_mode <> 'brokered' OR (company IS NOT NULL AND job_function IS NOT NULL));
ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_shown_title_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_shown_title_check
  CHECK (delivery_mode <> 'shown' OR (title IS NOT NULL AND length(trim(title)) > 0));

-- 3. Status: 'closed' (asker closed a shown request). Only brokered requests connect.
ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_status_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_status_check
  CHECK (status IN ('open', 'connected', 'expired', 'closed'));
ALTER TABLE broker_requests DROP CONSTRAINT IF EXISTS broker_requests_state_check;
ALTER TABLE broker_requests ADD CONSTRAINT broker_requests_state_check CHECK (
  (status = 'open' AND connected_at IS NULL AND expired_at IS NULL AND closed_at IS NULL)
  OR (status = 'connected' AND connected_at IS NOT NULL AND expired_at IS NULL AND closed_at IS NULL AND delivery_mode = 'brokered')
  OR (status = 'expired' AND expired_at IS NOT NULL AND connected_at IS NULL AND closed_at IS NULL)
  OR (status = 'closed' AND closed_at IS NOT NULL AND connected_at IS NULL AND expired_at IS NULL AND delivery_mode = 'shown')
);

-- 4. Shown-to record: who a shown request appears for (its targeted audience, fixed when sent).
CREATE TABLE IF NOT EXISTS broker_request_audience (
  request_id UUID NOT NULL REFERENCES broker_requests(id) ON DELETE CASCADE,
  person_id UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  shown_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (request_id, person_id)
);
CREATE INDEX IF NOT EXISTS idx_broker_request_audience_person ON broker_request_audience (person_id, shown_at DESC);

-- 5. "I can help": one per helper per shown request. Their first message is the first message of
--    the conversation it opens.
CREATE TABLE IF NOT EXISTS broker_request_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES broker_requests(id) ON DELETE CASCADE,
  helper_person_id UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT broker_request_responses_one_per_helper UNIQUE (request_id, helper_person_id)
);
CREATE INDEX IF NOT EXISTS idx_broker_request_responses_helper ON broker_request_responses (helper_person_id, created_at DESC);

-- 6. Conversations: one per request per helper (a brokered request still has one, its only yes).
DROP INDEX IF EXISTS uq_connection_threads_broker_request;
CREATE UNIQUE INDEX IF NOT EXISTS uq_connection_threads_broker_request_helper
  ON connection_threads (broker_request_id, recipient_person_id) WHERE broker_request_id IS NOT NULL;

-- 7. Row-level security on the new tables (the app connects as the owner, so it is unaffected).
ALTER TABLE broker_request_audience ENABLE ROW LEVEL SECURITY;
ALTER TABLE broker_request_responses ENABLE ROW LEVEL SECURITY;
