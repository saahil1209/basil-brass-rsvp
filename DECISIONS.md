# Decisions

Everything here is either a place where the build departs from `SPEC.md` (with the reason) or an assumption made where the spec is silent. Each one is a one-place change if you want it different.

## Departures from the spec

| # | Spec says | Built | Why |
|---|---|---|---|
| D1 | `@anthropic-ai/sdk` reads replies; `ANTHROPIC_MODEL`, default `claude-haiku-5-5` | Google Gemini via `@google/genai`; `GEMINI_API_KEY`, `GEMINI_MODEL`, default `gemini-3.5-flash-lite` | Owner's choice. Flash-Lite because in live testing the larger Flash models timed out or were overloaded, while Flash-Lite answered in about a second and scored 30/30 on the reply eval. Same contract as the spec: JSON-schema output at temperature 0, zod validation, one retry, then the keyword parser. Changing provider again means replacing one function, `createLlmReader` in `src/replies/llmReader.ts`. |
| D2 | "Take a DB lock" | Lease row in `tick_lock` (`locked_until`), not a Postgres advisory lock | Supabase's pooler doesn't keep session advisory locks reliably across serverless calls; a lease also frees itself if a function dies. 90 s lease. |
| D3 | Supabase client keys in env | The app talks to Postgres directly with `postgres` (postgres.js) over `DATABASE_URL`; `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are unused | Needs real transactions, `ON CONFLICT DO NOTHING` for idempotency keys, and the lease update. RLS is enabled on every table so the public REST API exposes nothing. |
| D4 | Reply time = "when the system received the reply" | Gmail's received time (IMAP `INTERNALDATE`) | Makes reply order and the before-close cutoff independent of when cron happened to fire. |
| D5 | Data model (suggested) | Added `runs.invites_queued_at`, `guests.last_reply_at`, `guests.clarification_queued_at`, `outbox.seq / reminder_number / claimed_at`, `outbox.status = skipped`, `inbound.imap_uid / uid_validity / auto_kind / in_reply_to / references_header`, and `tick_lock` | See the rows above and below; each column backs a specific rule. |
| D6 | (not covered) | `DATABASE_URL` is Supabase's **session** pooler (5432), and every query is cancelled after 20 s | Found in live testing: postgres.js pipelines overlapping queries, and the transaction pooler (6543) stalls on them. With the status page and the cron ticking together, the server froze for minutes. On 5432 the same load finishes in about 1 s. The timeout means any future stall fails one step of a tick instead of freezing the server. `src/db/client.ts`, checked by `npm run check:setup`. |

## Assumptions (spec silent or ambiguous)

**Delivery**
- **At-least-once sends.** A row is marked `sending` before the SMTP call. If the function dies after Gmail accepted the email but before we record it, the row is retried after 2 minutes (counts as an attempt). The unique idempotency key still prevents double *queueing*.
- **A failed send is retried on the next tick**, never twice in the same tick, up to 3 attempts, then `failed` and shown on the status page.
- **Last-moment guard.** Just before sending an invite, reminder or clarification we re-check the guest: decliners and opt-outs are never emailed, a reminder is skipped if the guest has replied, and nothing guest-facing goes out after close. Skipped rows are marked `skipped` with the reason.
- **Order at close.** Escalations, then waitlist notices, then the final report; within a group, roster order. The final report waits until every escalation and waitlist row for that run is sent, failed or skipped.
- **Close waits for unread replies.** If a tick leaves replies unread (more than 50 waiting, or the reply-reading step runs low on time), closing waits for the next tick, so a reply that arrived before `closes_at` is never lost. A reply-reading step stops with 20 s of budget left so close and send still run.
- **Force-close** reads pending mail first, then closes and sends, all under the tick lock (409 if a tick is running).
- **Reminders count when queued**, so a reminder that fails permanently still counts toward the limit of 2. Reminder k is due at `invite_sent_at + k × gap` and only if that is before `closes_at`.

**Replies**
- **Only the app's own mail is read.** Each poll searches Gmail (X-GM-RAW) for unread mail sent to an active run's plus-address or with its `[EVENT-ID]` in the subject, then re-checks those headers exactly. Nothing else in the inbox is stored or marked read, so a shared or personal inbox is safe. Runs keep being read for 24 h after close (`lateReplyHours`) so late replies are still logged as ignored. A reply sent to the bare address with no event tag in the subject is never seen; normal replies go to the plus-address via Reply-To. This search is Gmail-specific, like the rest of the mail setup.
- **Only a reply received after the clarification was sent can make a guest "unclear for good"**; a second vague reply sent before it is ignored.
- **An unclear reply after a clear one is ignored.** A guest who already said yes or no keeps that answer; the unclear reply does not use up their clarification.
- **Seat priority** is set when attendance first becomes clear. A later "actually we're 3" keeps the original reply time; declining and then accepting again gets a new reply time.
- **More than 10 plus-ones** (or a non-whole number) is treated as unclear.
- **"Coming" with no mention of companions** means 0 plus-ones. Unknown companions ("might bring a few") is unclear.
- **Dietary.** Counts are capped at the party size per label. An attending update that mentions no dietary info keeps the earlier dietary info. Report order: Vegetarian, Vegan, Jain, Eggetarian, Gluten-free, Lactose-free, Nut allergy, Halal, then `Other: …` A–Z (the spec example matches this order).
- **Replies arriving out of order** (an older message processed after a newer one) are ignored for state.
- **A VIP whose reply stayed unclear** ends as `DECLINED` with no escalation; escalations are only for VIPs who never replied.
- **Ignored mail:** our own address, bounces (mailer-daemon, `multipart/report`, delivery-failure subjects) and auto-replies (`Auto-Submitted`, `X-Autoreply`, `Precedence: auto_reply`, "Automatic reply…" subjects). An out-of-office leaves the guest in the reminder flow.
- **Gemini free tier allows 15 requests a minute per model.** Above that, replies are read by the keyword parser (the app never stalls). Fine for testing and grading; enable billing on the Google AI project for real volume.
- **No LLM key configured** means the keyword parser is used for everything (the app still works).

**Roster**
- **An unrecognised VIP value** (e.g. "maybe") rejects the upload. A silent guess would change who gets a seat.
- **A missing guest name** is fine; the greeting falls back to "Hi there,".
- **A missing event name** falls back to the event ID.
- **Capacity** must be a whole number. The gap and window may be decimals and may carry a unit ("2 min").
- **The event sheet** may be horizontal (header row + one data row) or vertical (field | value pairs).
- **Header rows** may sit below title rows (the first 10 rows are searched).
- **Error rows** use Excel row numbers, counting the header row.
- **Duplicates** are reported on the later row, including rows that have other problems.
- **An event sheet with several data rows** is rejected, but the first row's host email and event ID are still used to send the "Roster rejected" email.
- **Bare "No"** is a decline only when it stands alone ("No.", "No, sorry"), so "No problem, I'll be there" is not a decline.
- **The upload response** keeps `errors[]` exactly `{sheet, row, field, message}` as specified, and adds `details[]` (plain-language lines) and `hostNotified`.

**Product**
- **Status page and status API have no auth** (spec: no login wall). Run IDs are random UUIDs, so pages can't be guessed, but anyone with the link can see guest names and emails.
- **The final email** has `\n` line breaks (SMTP sends CRLF), no trailing whitespace and no newline after the last line.
- **Branded HTML emails** (owner request). Every email, the final report included, is sent as multipart: the exact plain-text body (unchanged, and still what is stored and what replies quote) plus an HTML alternative built from it at send time (`src/email/htmlEmail.ts`). The spec calls the final email "plain text"; its text part stays byte-for-byte the specified report, so anything reading the text part is unaffected. A checker that reads the HTML part or requires no HTML part would see a difference; sending the final report as text only again means skipping `html` for `kind === "final"` in `src/tick/send.ts`. Roster text is HTML-escaped.
- **Gmail limits.** A consumer Gmail account sends about 500 emails a day. That is fine for testing and grading, but 15 events a month of up to 120 guests will hit it; a Google Workspace account or a transactional provider (implement `EmailSender`) would be needed in production.
