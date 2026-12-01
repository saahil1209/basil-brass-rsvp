# Basil & Brass RSVP

The host uploads an Excel roster. The app emails every guest, reads their replies in their own words, chases non-replies, asks one clarifying question when a reply is unclear, and when the RSVP window closes it emails the host the final headcount and a dietary summary.

## How it works

```
upload (.xlsx) ──► validate ──► run + guests + invite emails queued in the outbox
                     │
                     └─ invalid ──► 400 with every problem + "Roster rejected" email to the host

cron-job.org, every minute ──► /api/tick ──► tick()
   1. take the lease lock (skip if another tick holds it)
   2. poll Gmail over IMAP for unread mail to an active run's plus-address or [EVENT-ID] subject; store it raw, mark it seen (other mail is never touched)
   3. read each stored reply: strip quotes → Gemini (JSON) → keyword fallback → applyReply()
   4. queue due reminders and clarifications
   5. close runs past closes_at: allocate seats, queue escalations → waitlist notices → final report
   6. send outbox rows in order within a ~45 s budget
   7. release the lock
```

`tick()` also runs in the background (`waitUntil`) after an upload and whenever the status page loads, as a backup to the cron.

**Business logic is pure.** Roster parsing, the guest state machine (`applyReply`), seat allocation, the reminder schedule, `formatFinalReport()` and every subject line are plain functions with no I/O, unit tested in `tests/unit`. Email goes through `EmailSender` / `EmailReceiver` (`src/email/`); storage goes through `Repo` (`src/db/types.ts`).

**Idempotent outbox.** Every email is first written to `outbox` with a unique key (`{runId}:{guestId}:reminder:1`, `{runId}:final`, …), so overlapping ticks cannot double-queue. Each sent email's `Message-ID` is stored, and every email has `Reply-To: {account}+{runShortId}@gmail.com`.

**Matching replies**, in this order: `In-Reply-To`/`References` → a Message-ID we sent; then the plus-address plus the sender; then `[EV-xx]` in the subject plus the sender (most recent active run). Anything else is logged and ignored, as are bounces, auto-replies and replies after close.

### Decisions from the spec (section 5)

- **Final statuses:** `ATTENDING` (1 + plus-ones), `DECLINED` (said no, opted out, or still unclear after the clarification), `WAITLISTED`, `NO_REPLY` (unreplied VIPs also trigger a separate escalation email).
- **Seat allocation** happens once, at close: VIPs by reply time, then everyone else by reply time. Parties are never split; a party that doesn't fit is waitlisted and allocation continues down the list.
- **The latest reply before close wins**, except that an opt-out is final. "Unclear" (attendance or party size unknown) gets exactly one clarifying email.
- **Guests get only:** invite, up to 2 reminders, at most 1 clarification, and a waitlist notice if they don't fit. No acknowledgements. Decliners and opt-outs are never emailed again.
- **Every subject** starts with `[EVENT-ID]`. The final email's plain text starts directly with the guest lines (a designed HTML version rides alongside it; see DECISIONS.md):

```
G001 | ATTENDING | 2
G002 | DECLINED | 0

Total headcount: 2

Dietary requirements:
Vegetarian: 1
```

Everything the spec left open, and the few places this build departs from it, are in **[DECISIONS.md](DECISIONS.md)**.

## Routes

| Route | Purpose |
|---|---|
| `/` | Upload page. No login. |
| `POST /api/upload` | `multipart/form-data`, file in any field (prefers `file`). Returns `{ ok: true, runId, eventId, guestCount, closesAt, statusUrl }` or `400 { ok: false, errors: [{ sheet, row, field, message }], details, hostNotified }`. |
| `/events/[runId]` | Live status: every guest's state, emails, replies and how each was read, countdown. |
| `GET /api/events/[runId]` | The same as JSON. |
| `GET/POST /api/tick?secret=…` | The heartbeat. |
| `POST /api/events/[runId]/close?secret=…` | Force-close a run now (testing and demo only). |
| `GET /api/health` | `{ ok: true }` |

Every route returns JSON, including on unexpected errors (`{ ok: false, error }`). No route returns a stack trace.

## Setup

### 1. Gmail
1. Create a dedicated Gmail account and turn on 2-Step Verification.
2. Google Account → Security → App passwords → create one. This is `GMAIL_APP_PASSWORD`.
3. IMAP is on by default for new accounts (Gmail settings → Forwarding and POP/IMAP if not).

### 2. Supabase
1. Create a project.
2. In the SQL editor, run `supabase/migrations/0001_init.sql`, or run `DATABASE_URL=… npm run db:migrate`.
3. **Connect** → **Session pooler** (port 5432), with your password filled in. This is `DATABASE_URL`. Don't use the Transaction pooler (6543): the Postgres client sends overlapping queries down one connection, and that pooler stalls on them. `npm run check:setup` catches this.

### 3. Vercel
1. Import the GitHub repo; every push to `main` deploys.
2. Add the environment variables below (Production).
3. Settings → Deployment Protection: make sure **Vercel Authentication is off** for production, so the live link has no login wall.

### 4. Cron
At [cron-job.org](https://cron-job.org), create a job: every minute, `GET https://<your-app>/api/tick?secret=<TICK_SECRET>`.

### Environment variables

See `.env.example`.

| Name | |
|---|---|
| `DATABASE_URL` | Postgres connection string (Supabase session pooler, port 5432) |
| `GMAIL_USER` | The dedicated Gmail address |
| `GMAIL_APP_PASSWORD` | Its app password |
| `GEMINI_API_KEY` | For reading replies (aistudio.google.com). Without it, the keyword parser is used. |
| `GEMINI_MODEL` | Default `gemini-3.5-flash-lite` |
| `TICK_SECRET` | Long random string; protects `/api/tick` and force-close |
| `APP_BASE_URL` | e.g. `https://basil-brass-rsvp.vercel.app` (used in `statusUrl`) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Not used by the app (it connects with `DATABASE_URL`) |

## Running locally

```bash
npm install
cp .env.example .env.local   # fill in values
npm run dev
```

To try it without Supabase, `npx tsx scripts/local-db.ts` starts a throwaway in-memory Postgres on port 5544 with the schema applied:

```bash
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5544/postgres
```

Sample rosters: `npx tsx scripts/make-fixtures.ts you@example.com` writes `fixtures/sample-valid.xlsx` and `fixtures/sample-invalid.xlsx`.

## Tests

```bash
npm run check:setup  # logs in to Postgres, Gmail SMTP/IMAP and Gemini with .env.local; sends nothing, marks nothing read
npm test             # unit + integration (no network, no API calls)
npm run typecheck
EVAL_DELAY_MS=4500 npm run eval:replies # 30 real replies through Gemini (needs GEMINI_API_KEY); the delay keeps the free tier under 15 requests/min
```

- `tests/unit`: roster parsing (workbooks built in the tests with exceljs) and every validation rule; the state machine; allocation (VIP priority, reply order, unsplit parties, skip-and-continue, exactly full, VIPs over capacity); the reminder schedule; `formatFinalReport()` exact strings; every subject line; dietary normalisation; quote stripping; out-of-office/bounce detection; the keyword fallback parser.
- `tests/integration`: a whole event through `tick()` on a real Postgres (PGlite, in-process) with the real migration, a fake sender/receiver and a fake clock. It covers upload → invites → replies (including an out-of-office, an unknown sender and an opt-out) → reminders → clarification answered in-thread → close, and asserts the exact final email, the escalation, the waitlist notice and the send order. Also covered: idempotency, the lock, send retries, force-close, rejected uploads, re-uploads and junk mail.

## Official template / example

The owner's official template (`BasilBrass_Input_Template.xlsx`) is at `fixtures/template.xlsx`, and a test checks it parses unchanged. Sheet and header aliases live only in `src/roster/columns.ts`. The final report's line formats are the `REPORT_FORMAT` constants in `src/messages/finalReport.ts`.
