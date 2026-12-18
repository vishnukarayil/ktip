-- KTIP database schema. Run once in the Supabase SQL editor (or: supabase db push).
-- Everything is keyed by session, so a new session is a new row in `sessions`, not a rebuild.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- helpers
create table if not exists admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz default now()
);

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- sessions
create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,                 -- e.g. STP2026, used in certificate IDs
  title text not null,
  subtitle text,
  description text,
  mentor_name text default 'Dr. Krishna G',
  mentor_role text default 'MBBS, MD | Mentor',
  evaluator_name text default 'Dr. Vishnu Karayil Thekkut Rajath',
  evaluator_role text default 'MBBS, MD, FRCPath | Organizer',
  case_type text default 'soft tissue',
  case_count int not null default 15,
  fee_consultant numeric(10,2) not null default 1999,
  fee_pg numeric(10,2) not null default 1499,
  fee_recording numeric(10,2) not null default 0,
  early_bird_pct numeric(5,2) default 25,
  early_bird_until timestamptz,
  registration_opens timestamptz,
  registration_closes timestamptz,
  live_at timestamptz,                       -- live discussion date
  slides_url text,                           -- TuroEducate (or other) link, hidden until release
  slides_release_at timestamptz,
  answers_deadline timestamptz,
  results_released boolean default false,    -- delegates can see scores and EQA report only when true
  cpd_points numeric(4,1),
  cert_prefix text not null default 'KTP',
  mentor_share_pct numeric(5,2) default 60,
  payment_instructions text,                 -- shown on dashboard (UPI id, bank details)
  capacity int,                              -- null = unlimited; beyond this, waitlist
  status text not null default 'draft' check (status in ('draft','open','closed','archived')),
  created_at timestamptz default now()
);

-- Public case info (no answer key here)
create table if not exists session_cases (
  session_id uuid references sessions(id) on delete cascade,
  slide_no int,
  age text, gender text, history text,
  primary key (session_id, slide_no)
);

-- Admin only: answer key, teaching points, ancillary and molecular notes
create table if not exists case_keys (
  session_id uuid,
  slide_no int,
  answer_key text not null,
  accepted_alternatives text,                -- semicolon separated, helps scoring
  learning_points text, ancillary text, molecular text, prognosis text,
  consensus text,
  primary key (session_id, slide_no),
  foreign key (session_id, slide_no) references session_cases(session_id, slide_no) on delete cascade
);

-- ---------------------------------------------------------------- people
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  certificate_name text,                     -- name as printed on certificate, without 'Dr.'
  email text not null,
  phone text,
  institution text,
  designation text,
  category text check (category in ('PG','Consultant','Other')) default 'Consultant',
  reg_number text,
  address text, pin text,
  salutation text default 'Madam',            -- used in mail merge greeting, e.g. 'Ayisha Madam'
  referral_source text,
  privacy_consent_at timestamptz,
  marketing_consent boolean default false,
  marketing_consent_at timestamptz,
  unsubscribed_at timestamptz,
  unsub_token uuid default gen_random_uuid(),
  alumni boolean default false,
  admin_notes text,
  created_at timestamptz default now()
);

-- Mailing list and alumni. Past delegates are imported here; new sign ups are added automatically.
create table if not exists contacts (
  email text primary key,
  full_name text, first_name text, salutation text default 'Madam',
  phone text, institution text, category text,
  source text,                               -- import, signup, manual
  sessions_attended text[] default '{}',     -- session codes
  alumni boolean default false,
  marketing_ok boolean default true,
  unsubscribed_at timestamptz,
  unsub_token uuid default gen_random_uuid(),
  created_at timestamptz default now()
);

create table if not exists registrations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id),
  user_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'registered' check (status in ('registered','waitlist','cancelled')),
  reg_type text not null default 'live' check (reg_type in ('live','recording')),
  amount_due numeric(10,2) not null default 0,
  discount_label text,
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','refunded','waived')),
  paid_amount numeric(10,2) default 0,
  payment_mode text, payment_ref text, paid_at timestamptz,
  delegate_payment_ref text,                 -- UTR typed by delegate, speeds up reconciliation
  slides_notified_at timestamptz,
  reminder_sent_at timestamptz,              -- answers deadline reminder
  payment_reminded_at timestamptz,
  attended boolean default false,
  submitted_at timestamptz,                  -- answers locked
  eqa_participant boolean default false,
  created_at timestamptz default now(),
  unique (session_id, user_id)
);

alter table registrations add column if not exists payment_reminded_at timestamptz;

-- ---------------------------------------------------------------- EQA answers and scoring
create table if not exists answers (
  registration_id uuid references registrations(id) on delete cascade,
  slide_no int,
  description text,
  diagnosis text,
  updated_at timestamptz default now(),
  primary key (registration_id, slide_no)
);

create table if not exists scores (
  registration_id uuid references registrations(id) on delete cascade,
  slide_no int,
  score numeric(4,2) not null default 0,
  max_score numeric(4,2) not null default 1,
  comment text,
  scored_at timestamptz default now(),
  primary key (registration_id, slide_no)
);

-- ---------------------------------------------------------------- tickets
create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references sessions(id),
  user_id uuid references profiles(id) on delete cascade,
  subject text not null,
  status text not null default 'open' check (status in ('open','pending','closed')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table if not exists ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid references tickets(id) on delete cascade,
  sender text not null check (sender in ('delegate','admin')),
  body text not null,
  created_at timestamptz default now()
);

-- ---------------------------------------------------------------- money
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references sessions(id),
  spent_on date not null default current_date,
  name text not null,
  spender text default 'Vishnu Rajath',
  amount numeric(10,2) not null,
  status text default 'Paid',
  mode text,                                 -- UPI, Credit Card, Cash
  category text,
  invoice_url text,
  recurring text default 'Non Recurring',
  next_bill_date date,
  remarks text,
  created_at timestamptz default now()
);

create table if not exists budgets (
  session_id uuid primary key references sessions(id) on delete cascade,
  planned numeric(10,2) default 0
);

-- ---------------------------------------------------------------- certificates
create table if not exists certificates (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid references registrations(id) on delete cascade,
  cert_id text unique not null,              -- e.g. KTP-STP2026-001, also EQA-STP2026-001
  kind text not null check (kind in ('participation','eqa_report')),
  storage_path text,
  issued_at timestamptz default now(),
  revoked boolean default false,
  emailed_at timestamptz,
  unique (registration_id, kind)
);

-- ---------------------------------------------------------------- email and promotions
create table if not exists email_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete set null,
  session_id uuid references sessions(id) on delete set null,
  to_email text not null,
  template text not null,
  subject text,
  status text default 'sent',
  error text,
  created_at timestamptz default now()
);

create table if not exists promo_log (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references sessions(id),
  kind text not null,                        -- new_session | slides_out | last_day
  channel text not null,                     -- whatsapp_html | email_html | mailmerge_csv
  segment text,
  recipient_count int,
  created_at timestamptz default now()
);

create table if not exists audit_log (
  id bigserial primary key,
  actor uuid default auth.uid(),
  action text,
  table_name text,
  row_id text,
  detail jsonb,
  at timestamptz default now()
);

-- ---------------------------------------------------------------- audit triggers
create or replace function audit_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(action, table_name, row_id, detail)
  values (tg_op, tg_table_name,
          coalesce((to_jsonb(new)->>'registration_id'), (to_jsonb(new)->>'id')),
          jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)));
  return new;
end $$;

drop trigger if exists audit_registrations on registrations;
create trigger audit_registrations after update on registrations
  for each row when (old.payment_status is distinct from new.payment_status
                  or old.paid_amount is distinct from new.paid_amount)
  execute function audit_change();

drop trigger if exists audit_scores on scores;
create trigger audit_scores after insert or update on scores
  for each row execute function audit_change();

-- ---------------------------------------------------------------- guards (columns delegates must not touch)
create or replace function guard_registration() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if is_admin() or current_setting('app.trusted', true) = '1' or coalesce(auth.role(), '') = 'service_role' then return new; end if;
  -- delegates may only change status to cancelled or fill their own payment reference
  new.payment_status := old.payment_status;
  new.paid_amount := old.paid_amount;
  new.amount_due := old.amount_due;
  new.discount_label := old.discount_label;
  new.paid_at := old.paid_at;
  new.payment_ref := old.payment_ref;
  new.payment_mode := old.payment_mode;
  new.attended := old.attended;
  new.eqa_participant := old.eqa_participant;
  new.slides_notified_at := old.slides_notified_at;
  new.reminder_sent_at := old.reminder_sent_at;
  new.payment_reminded_at := old.payment_reminded_at;
  new.submitted_at := old.submitted_at;
  new.reg_type := old.reg_type;
  new.session_id := old.session_id;
  new.user_id := old.user_id;
  if new.status not in (old.status, 'cancelled') then new.status := old.status; end if;
  return new;
end $$;
drop trigger if exists guard_registrations_update on registrations;
create trigger guard_registrations_update before update on registrations
  for each row execute function guard_registration();

-- price is computed server side at registration time, never trusted from the browser
create or replace function register_for_session(p_session uuid, p_reg_type text default 'live')
returns registrations
language plpgsql security definer set search_path = public as $$
declare
  s sessions; p profiles; r registrations;
  base numeric; disc numeric := 0; label text; taken int; st text := 'registered';
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into s from sessions where id = p_session;
  if s.id is null or s.status <> 'open' then raise exception 'Registration is not open'; end if;
  if s.registration_closes is not null and now() > s.registration_closes then
    raise exception 'Registration has closed'; end if;
  select * into p from profiles where id = auth.uid();
  if p.id is null or p.privacy_consent_at is null then raise exception 'Complete your profile and accept the privacy notice'; end if;

  base := case when p_reg_type = 'recording' then s.fee_recording
               when p.category = 'PG' then s.fee_pg else s.fee_consultant end;
  if s.early_bird_until is not null and now() <= s.early_bird_until and s.early_bird_pct > 0 then
    disc := round(base * s.early_bird_pct / 100, 2); label := 'Early bird ' || trim_scale(s.early_bird_pct) || '%';
  elsif (p.alumni or exists (select 1 from contacts c where lower(c.email) = lower(p.email) and c.alumni)) and s.early_bird_pct > 0 then
    disc := round(base * s.early_bird_pct / 100, 2); label := 'Alumni ' || trim_scale(s.early_bird_pct) || '%';
  end if;

  if s.capacity is not null then
    select count(*) into taken from registrations where session_id = s.id and status = 'registered';
    if taken >= s.capacity then st := 'waitlist'; end if;
  end if;

  insert into registrations(session_id, user_id, reg_type, amount_due, discount_label, status)
  values (s.id, auth.uid(), p_reg_type, base - disc, label, st)
  on conflict (session_id, user_id) do nothing
  returning * into r;
  if r.id is null then
    select * into r from registrations where session_id = s.id and user_id = auth.uid();
    -- someone who cancelled before paying can register again at the current price
    if r.status = 'cancelled' and r.payment_status = 'pending' then
      perform set_config('app.trusted', '1', true);
      update registrations set status = st, reg_type = p_reg_type, amount_due = base - disc, discount_label = label
       where id = r.id returning * into r;
      perform set_config('app.trusted', '0', true);
    end if;
  end if;
  return r;
end $$;

-- ---------------------------------------------------------------- views for delegates
-- Slide link only appears when the delegate has paid and the release time has passed.
create or replace function my_slides_url(p_session uuid) returns text
language sql stable security definer set search_path = public as $$
  select s.slides_url from sessions s
   join registrations r on r.session_id = s.id and r.user_id = auth.uid()
  where s.id = p_session and r.status = 'registered'
    and r.payment_status in ('paid','waived')
    and (s.slides_release_at is null or now() >= s.slides_release_at);
$$;

create or replace function session_payment_info(p_session uuid) returns text
language sql stable security definer set search_path = public as $$
  select s.payment_instructions from sessions s
  where s.id = p_session and exists (select 1 from registrations r where r.session_id = s.id and r.user_id = auth.uid());
$$;

create or replace function answers_open(p_registration uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from registrations r join sessions s on s.id = r.session_id
    where r.id = p_registration and r.user_id = auth.uid()
      and r.status = 'registered' and r.payment_status in ('paid','waived')
      and r.submitted_at is null
      and (s.slides_release_at is null or now() >= s.slides_release_at)
      and (s.answers_deadline is null or now() <= s.answers_deadline));
$$;

create or replace function submit_answers(p_registration uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not answers_open(p_registration) then raise exception 'Answers are closed or locked'; end if;
  perform set_config('app.trusted', '1', true);   -- lets this function pass the guard trigger
  update registrations set submitted_at = now(), eqa_participant = true where id = p_registration;
end $$;

create or replace function verify_certificate(p_cert_id text)
returns table(valid boolean, holder text, session_title text, kind text, issued_on date)
language sql stable security definer set search_path = public as $$
  select not c.revoked, coalesce(p.certificate_name, p.full_name), s.title, c.kind, c.issued_at::date
  from certificates c
  join registrations r on r.id = c.registration_id
  join profiles p on p.id = r.user_id
  join sessions s on s.id = r.session_id
  where c.cert_id = upper(trim(p_cert_id));
$$;
grant execute on function verify_certificate(text) to anon, authenticated;

create or replace function unsubscribe(p_token uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update contacts set unsubscribed_at = now(), marketing_ok = false where unsub_token = p_token;
  if found then return true; end if;
  update profiles set unsubscribed_at = now(), marketing_consent = false where unsub_token = p_token;
  return found;
end $$;
grant execute on function unsubscribe(uuid) to anon, authenticated;

-- public session info (never exposes the slide link or key)
create or replace view public_sessions as
  select id, code, title, subtitle, description, mentor_name, case_type, case_count,
         fee_consultant, fee_pg, fee_recording, early_bird_pct, early_bird_until,
         registration_opens, registration_closes, live_at, slides_release_at,
         answers_deadline, cpd_points, status, capacity, results_released, cert_prefix
  from sessions where status <> 'draft';
grant select on public_sessions to anon, authenticated;

-- ---------------------------------------------------------------- row level security
alter table admins enable row level security;
alter table sessions enable row level security;
alter table session_cases enable row level security;
alter table case_keys enable row level security;
alter table profiles enable row level security;
alter table registrations enable row level security;
alter table answers enable row level security;
alter table scores enable row level security;
alter table tickets enable row level security;
alter table ticket_messages enable row level security;
alter table expenses enable row level security;
alter table budgets enable row level security;
alter table certificates enable row level security;
alter table email_log enable row level security;
alter table promo_log enable row level security;
alter table contacts enable row level security;
alter table audit_log enable row level security;

-- admins: everything (one policy per table, written in a loop below), delegates: own rows only
do $$
declare t text;
begin
  foreach t in array array['admins','sessions','session_cases','case_keys','profiles','registrations',
    'answers','scores','tickets','ticket_messages','expenses','budgets','certificates','email_log','promo_log','audit_log','contacts']
  loop
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all using (is_admin()) with check (is_admin())', t);
  end loop;
end $$;

drop policy if exists profiles_own_read on profiles;
create policy profiles_own_read on profiles for select using (id = auth.uid());
drop policy if exists profiles_own_insert on profiles;
create policy profiles_own_insert on profiles for insert with check (id = auth.uid());
drop policy if exists profiles_own_update on profiles;
create policy profiles_own_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists cases_read on session_cases;
create policy cases_read on session_cases for select using (
  exists (select 1 from registrations r where r.session_id = session_cases.session_id
          and r.user_id = auth.uid() and r.payment_status in ('paid','waived')));

drop policy if exists reg_own_read on registrations;
create policy reg_own_read on registrations for select using (user_id = auth.uid());
drop policy if exists reg_own_update on registrations;
create policy reg_own_update on registrations for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists answers_read on answers;
create policy answers_read on answers for select using (
  exists (select 1 from registrations r where r.id = answers.registration_id and r.user_id = auth.uid()));
drop policy if exists answers_write on answers;
create policy answers_write on answers for insert with check (answers_open(registration_id));
drop policy if exists answers_update on answers;
create policy answers_update on answers for update using (answers_open(registration_id)) with check (answers_open(registration_id));

drop policy if exists scores_read on scores;
-- uses public_sessions (definer view) because delegates cannot read the sessions table directly
create policy scores_read on scores for select using (
  exists (select 1 from registrations r join public_sessions s on s.id = r.session_id
          where r.id = scores.registration_id and r.user_id = auth.uid() and s.results_released));

drop policy if exists tickets_own on tickets;
create policy tickets_own on tickets for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists tmsg_read on ticket_messages;
create policy tmsg_read on ticket_messages for select using (
  exists (select 1 from tickets t where t.id = ticket_messages.ticket_id and t.user_id = auth.uid()));
drop policy if exists tmsg_write on ticket_messages;
create policy tmsg_write on ticket_messages for insert with check (
  sender = 'delegate' and exists (select 1 from tickets t where t.id = ticket_messages.ticket_id and t.user_id = auth.uid()));

drop policy if exists certs_read on certificates;
create policy certs_read on certificates for select using (
  not revoked and exists (select 1 from registrations r where r.id = certificates.registration_id and r.user_id = auth.uid()));

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public) values
  ('certificates','certificates', false),
  ('receipts','receipts', false),
  ('backups','backups', false)
on conflict (id) do nothing;

drop policy if exists cert_files_read on storage.objects;
create policy cert_files_read on storage.objects for select using (
  bucket_id = 'certificates' and (is_admin() or (storage.foldername(name))[1] = auth.uid()::text));
drop policy if exists admin_files on storage.objects;
create policy admin_files on storage.objects for all using (is_admin()) with check (is_admin());

-- To make yourself admin after your first sign up:
--   insert into admins(user_id) select id from auth.users where email = 'vishnu@pathonotes.in';

-- keep the mailing list in step with sign ups (marketing only when the delegate ticked consent)
create or replace function sync_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into contacts(email, full_name, first_name, salutation, phone, institution, category, source, marketing_ok, unsub_token)
  values (lower(new.email), new.full_name, split_part(new.full_name, ' ', 1), new.salutation, new.phone,
          new.institution, new.category, 'signup', coalesce(new.marketing_consent, false), new.unsub_token)
  on conflict (email) do update set
    full_name = excluded.full_name, first_name = excluded.first_name, salutation = excluded.salutation,
    phone = excluded.phone, institution = excluded.institution, category = excluded.category,
    marketing_ok = case when contacts.unsubscribed_at is not null then false else excluded.marketing_ok end;
  return new;
end $$;
drop trigger if exists profiles_sync_contact on profiles;
create trigger profiles_sync_contact after insert or update on profiles
  for each row execute function sync_contact();

-- record which sessions a contact attended (paid), used by the promotion segments
create or replace function sync_attendance() returns trigger
language plpgsql security definer set search_path = public as $$
declare code text; mail text;
begin
  if new.payment_status in ('paid','waived') then
    select s.code into code from sessions s where s.id = new.session_id;
    select lower(email) into mail from profiles where id = new.user_id;
    update contacts set sessions_attended = (select array(select distinct unnest(sessions_attended || code))),
                        alumni = true
     where email = mail;
  end if;
  return new;
end $$;
drop trigger if exists registrations_attendance on registrations;
create trigger registrations_attendance after insert or update of payment_status on registrations
  for each row execute function sync_attendance();

-- ---------------------------------------------------------------- Site notices (maintenance and announcements banner)
create table if not exists notices (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'info' check (kind in ('info','warning','maintenance')),
  title text not null,
  body text,
  show_from timestamptz default now(),
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz default now()
);
alter table notices enable row level security;
drop policy if exists admin_all on notices;
create policy admin_all on notices for all using (is_admin()) with check (is_admin());
drop policy if exists notices_public_read on notices;
create policy notices_public_read on notices for select to anon, authenticated using (
  active and (show_from is null or now() >= show_from) and (ends_at is null or now() <= ends_at));

-- ---------------------------------------------------------------- Live session (Zoom) link, paid delegates only
alter table sessions add column if not exists zoom_url text;
alter table sessions add column if not exists zoom_details text;
alter table sessions add column if not exists zoom_visible_from timestamptz;

create or replace function my_live_info(p_session uuid)
returns table(zoom_url text, zoom_details text, visible_from timestamptz)
language sql stable security definer set search_path = public as $$
  select case when now() >= coalesce(s.zoom_visible_from, s.live_at - interval '2 hours', now()) then s.zoom_url end,
         case when now() >= coalesce(s.zoom_visible_from, s.live_at - interval '2 hours', now()) then s.zoom_details end,
         coalesce(s.zoom_visible_from, s.live_at - interval '2 hours')
  from sessions s join registrations r on r.session_id = s.id and r.user_id = auth.uid()
  where s.id = p_session and r.status = 'registered' and r.payment_status in ('paid','waived');
$$;
revoke execute on function my_live_info(uuid) from public, anon;
grant execute on function my_live_info(uuid) to authenticated;
