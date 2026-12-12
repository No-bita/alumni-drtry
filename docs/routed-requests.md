# Routed requests (no Wall)

Approved December 2026. Posting to the Wall is scrapped: the platform decides who sees each request and
shows it only to them. Migration `081_routed_requests.sql` is **written, not run** (needs separate approval).

## Request types

| Request | Who gets it | Delivery |
|---|---|---|
| Career help → Referral | Everyone currently at the company, except the asker's own current company | Brokered: first yes wins, 2 days |
| Career help → Hiring | Function + experience match | Brokered: first yes wins, 2 days (private ask only) |
| Career help → Guidance | Paused (open point) | Not offered: the track shows only Hiring · Referral |
| Build a business (`startups`) | Open to Advising or Collaboration, founders, and members whose areas of experience appear in the request | Shown in their Opportunities for you, 7 days |
| Something else (`general`) | Everyone Ask's matcher qualifies for the text, no cap | Shown, 7 days |

- Something else: when Ask can't tell what it's about (no company, role, place or topic), the form asks
  for one before it can send (`BROKER_NEEDS_DETAIL`).
- Every form says who it will reach before sending ("We'll ask N" / "We'll show this to N"). When nobody
  matches it says so and does not send (`BROKER_NO_ALUMNI`, `BROKER_NO_MATCHES`).
- Referral company search: nothing is listed until the asker types, names only (never alumni counts),
  and the asker's own current company is never offered or asked.
- Build a business "matching areas": an area of experience (profile → Areas) that appears as whole words
  in the headline or details.

## Conversations

- A brokered yes, or "I can help" on a shown request (with the helper's first message), opens a private
  conversation tied to the request. A shown request can have several, one per helper.
- Contact details are shared only by typing them. The shipped limits apply (1000 characters, 10 messages
  per 10 minutes, 5 in a row, read-only after 14 quiet days or 200 messages).
- The asker opens a helper's conversation with `?with=<helper id>` (web `/requests/:id/conversation?with=`,
  API `/v1/broker-requests/:id/conversation?with=`). With several and no `with`, the API answers
  `400 BROKER_CONVERSATION_HELPER_REQUIRED`.
- No Message buttons on profiles or search: messaging exists only from requests.
- Ways in: the cards on Home (Requests for you, Opportunities for you, Your reachouts) and Notifications →
  Chats. The top bar is unchanged.

## Shown requests: lifecycle

`open` → `expired` (7 days, hourly tick and on reads) or `closed` (the asker taps Close request). Either
way it leaves Opportunities for you; conversations already started continue. No email on expiry.

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/v1/broker-requests/referral-companies?q=` | Names only; empty without `q` |
| POST | `/v1/broker-requests/audience-preview` | `{ kind: startups\|general, title, message }` → `{ count, needsDetail }` |
| POST | `/v1/broker-requests` | `referral`, `hiring` (role only; `intentcastId` is gone), `startups`, `general` |
| GET | `/v1/broker-requests/for-you` | Opportunities for you, with your conversation once you offered help |
| POST | `/v1/broker-requests/:id/help` | `{ message }`: "I can help" plus the first message |
| POST | `/v1/broker-requests/:id/close` | Asker closes a shown request |
| * | `/v1/intentcasts` create, edit, respond, admin pin | `410 WALL_RETIRED`; reading, closing and deleting old posts still work |

## Data (migration 081)

- `broker_requests`: kinds `startups`, `general`; `delivery_mode` (`brokered`/`shown`, tied to the kind);
  `title`; `targeting` (how the audience was picked, e.g. what Ask read); status `closed` + `closed_at`;
  `company`/`job_function` required only when brokered.
- `broker_request_audience`: the shown-to record (fixed when sent).
- `broker_request_responses`: one "I can help" per helper per request.
- Conversations: unique per (request, helper) instead of per request.
- Wall tables are kept; nothing is dropped.

## Kept as they were

- Direct reachouts (search, profile, Ask): accepting shares contact, unchanged.
- Emails stay off (in-app only, `BROKER_EMAILS_ENABLED`).
- The Wall's read code, the intentcast service's write methods (used only by tests that seed old posts),
  and the unrouted Careers, Business and Cities pages (which still contain the old composer) are left in
  place; removing them can follow separately.

## Open points (logged, not built)

- Helper limits (how many requests one alum can be shown or asked).
- Career guidance.
- A Home activity summary.
- Email delivery.
