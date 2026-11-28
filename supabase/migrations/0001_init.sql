-- Basil & Brass RSVP: initial schema

create table if not exists runs (
  id                uuid primary key default gen_random_uuid(),
  short_id          text not null unique,
  event_code        text not null,
  event_name        text not null,
  capacity          integer not null check (capacity > 0),
  host_email        text not null,
  reminder_minutes  double precision not null check (reminder_minutes > 0),
  window_minutes    double precision not null check (window_minutes > 0),
  status            text not null default 'active' check (status in ('active', 'closed')),
  started_at        timestamptz not null,
  closes_at         timestamptz not null,
  invites_queued_at timestamptz,
  closed_at         timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists runs_status_closes_idx on runs (status, closes_at);
create index if not exists runs_event_code_idx on runs (event_code, status, started_at desc);

create table if not exists guests (
  id                      uuid primary key default gen_random_uuid(),
  run_id                  uuid not null references runs (id) on delete cascade,
  guest_code              text not null,
  name                    text not null default '',
  email                   text not null,
  is_vip                  boolean not null default false,
  row_order               integer not null,
  state                   text not null default 'pending'
                          check (state in ('pending', 'attending', 'declined', 'opted_out', 'unclear', 'unclear_final')),
  plus_ones               integer not null default 0 check (plus_ones >= 0),
  dietary                 jsonb not null default '[]'::jsonb,
  decided_at              timestamptz,
  last_reply_at           timestamptz,
  invite_sent_at          timestamptz,
  reminders_sent          integer not null default 0,
  clarification_queued_at timestamptz,
  clarification_sent_at   timestamptz,
  final_status            text check (final_status in ('ATTENDING', 'DECLINED', 'WAITLISTED', 'NO_REPLY')),
  final_count             integer,
  unique (run_id, guest_code),
  unique (run_id, email)
);
create index if not exists guests_email_idx on guests (email);

create table if not exists outbox (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid references runs (id) on delete cascade,
  guest_id        uuid references guests (id) on delete cascade,
  kind            text not null
                  check (kind in ('invite', 'reminder', 'clarification', 'waitlist', 'escalation', 'final', 'rejected')),
  reminder_number integer,
  seq             integer not null default 0,
  to_email        text not null,
  subject         text not null,
  body            text not null,
  idempotency_key text not null unique,
  status          text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts        integer not null default 0,
  message_id      text,
  claimed_at      timestamptz,
  sent_at         timestamptz,
  last_error      text,
  created_at      timestamptz not null
);
create index if not exists outbox_status_idx on outbox (status, created_at, seq);
create index if not exists outbox_message_id_idx on outbox (message_id);
create index if not exists outbox_run_idx on outbox (run_id);

create table if not exists inbound (
  id                uuid primary key default gen_random_uuid(),
  message_id        text not null unique,
  imap_uid          bigint,
  uid_validity      bigint,
  run_id            uuid references runs (id) on delete set null,
  guest_id          uuid references guests (id) on delete set null,
  from_email        text not null default '',
  to_addresses      text not null default '',
  subject           text not null default '',
  in_reply_to       text,
  references_header text,
  auto_kind         text,
  raw_text          text not null default '',
  clean_text        text,
  parsed            jsonb,
  received_at       timestamptz not null,
  processed_at      timestamptz,
  outcome           text,
  error             text,
  created_at        timestamptz not null default now()
);
create index if not exists inbound_unprocessed_idx on inbound (received_at) where processed_at is null;
create index if not exists inbound_run_idx on inbound (run_id);

create table if not exists rejected_uploads (
  id         uuid primary key default gen_random_uuid(),
  event_code text,
  host_email text,
  errors     jsonb not null,
  created_at timestamptz not null default now()
);

-- Lease lock so only one tick runs at a time (advisory locks are unreliable through a pooler).
create table if not exists tick_lock (
  name          text primary key,
  holder        text,
  locked_until  timestamptz not null default 'epoch',
  last_tick_at  timestamptz,
  last_summary  jsonb
);
insert into tick_lock (name) values ('tick') on conflict (name) do nothing;

-- The app connects with the service role / postgres user; keep the tables away from the public API.
alter table runs enable row level security;
alter table guests enable row level security;
alter table outbox enable row level security;
alter table inbound enable row level security;
alter table rejected_uploads enable row level security;
alter table tick_lock enable row level security;
