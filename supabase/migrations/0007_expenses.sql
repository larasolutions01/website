-- LARA Accounts — vendors, expenses and bills, recurring invoice drafts
-- Run in the Supabase SQL editor after 0006. TAKE A BACKUP FIRST.
-- Run this BEFORE deploying the code that uses it. The site that is live now keeps
-- working in between. Safe to run again. If you ever run 0005 or 0006 again, run this
-- again straight after, because 0006 puts back its own older version of acc_summary.
--
-- Same access model as 0005: Row Level Security on, no policies, no grants for
-- anon/authenticated, and every function a person uses checks their role.
--
-- It also switches on pg_cron, Supabase's built-in timer. The timer only ever makes
-- draft invoices. It never issues or sends anything.

create extension if not exists pg_cron;

-- ── Tables ───────────────────────────────────────────────────────────────

create table if not exists public.acc_vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  contact_name text check (char_length(contact_name) <= 200),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 40),
  address text check (char_length(address) <= 500),
  city text check (char_length(city) <= 100),
  state_code text check (state_code ~ '^\d{2}$'),
  postal_code text check (char_length(postal_code) <= 12),
  country text not null default 'IN' check (country ~ '^[A-Z]{2}$'),
  gstin text check (gstin ~ '^[0-9A-Z]{15}$'),
  notes text check (char_length(notes) <= 2000),
  archived boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (gstin is null or (country = 'IN' and state_code is not null and left(gstin, 2) = state_code))
);
create index if not exists acc_vendors_name_idx on public.acc_vendors (lower(name));

-- What we spent, or owe a vendor. An everyday expense is a bill that's already paid.
create table if not exists public.acc_bills (
  id uuid primary key, -- comes from the open form, so pressing Save twice saves once
  status text not null default 'active' check (status in ('active', 'cancelled')),
  vendor_id uuid references public.acc_vendors (id) on delete restrict,
  category text not null check (category in ('software', 'advertising', 'contractors', 'salaries', 'rent', 'travel', 'office', 'phone', 'professional', 'bank', 'taxes', 'other')),
  bill_number text check (char_length(bill_number) between 1 and 50),
  bill_date date not null check (bill_date >= date '2020-01-01'),
  due_date date not null,
  description text not null check (char_length(description) between 1 and 500),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount bigint not null check (amount >= 0), -- before GST
  cgst bigint not null default 0 check (cgst >= 0),
  sgst bigint not null default 0 check (sgst >= 0),
  igst bigint not null default 0 check (igst >= 0),
  total bigint not null check (total > 0 and total < 9007199254740991),
  total_inr bigint not null check (total_inr > 0 and total_inr < 9007199254740991),
  claim boolean not null default false, -- the GST on it can be claimed; a person decides
  reverse_charge boolean not null default false, -- listed for the CA; no tax is worked out
  notes text check (char_length(notes) <= 1000),
  receipt_path text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_by_name text,
  cancel_reason text check (char_length(cancel_reason) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  constraint acc_bills_total check (total = amount + cgst + sgst + igst),
  constraint acc_bills_inr check (case when currency = 'INR' then total_inr = total else cgst + sgst + igst = 0 end),
  constraint acc_bills_claim check (not claim or cgst + sgst + igst > 0),
  constraint acc_bills_due check (due_date >= bill_date),
  constraint acc_bills_cancelled check ((status = 'cancelled') = (cancelled_at is not null and cancel_reason is not null))
);
create index if not exists acc_bills_date_idx on public.acc_bills (bill_date desc);
create index if not exists acc_bills_vendor_idx on public.acc_bills (vendor_id);
-- A vendor's bill numbers don't repeat within a financial year, so the same one twice is a mistake.
create unique index if not exists acc_bills_same_idx on public.acc_bills (vendor_id, lower(bill_number), public.acc_fy(bill_date)) where status = 'active' and vendor_id is not null and bill_number is not null;

create table if not exists public.acc_bill_payments (
  id uuid primary key,
  bill_id uuid not null references public.acc_bills (id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'reversed')),
  paid_on date not null check (paid_on >= date '2020-01-01'),
  method text not null check (method in ('bank_transfer', 'upi', 'cheque', 'cash', 'card', 'other')),
  reference text check (char_length(reference) <= 100),
  amount bigint not null check (amount > 0 and amount < 9007199254740991), -- in the bill's currency
  bank_inr bigint not null check (bank_inr > 0 and bank_inr < 9007199254740991), -- rupees that left our bank
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  reversed_at timestamptz,
  reversed_by uuid,
  reversed_by_name text,
  reverse_reason text check (char_length(reverse_reason) <= 500),
  constraint acc_bill_payments_reversed check ((status = 'reversed') = (reversed_at is not null and reverse_reason is not null))
);
create index if not exists acc_bill_payments_bill_idx on public.acc_bill_payments (bill_id);
create index if not exists acc_bill_payments_date_idx on public.acc_bill_payments (paid_on desc);

-- What to put on each draft, and when. Same columns as a draft invoice.
create table if not exists public.acc_recurring (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.acc_clients (id) on delete restrict,
  every text not null check (every in ('month', 'quarter', 'year')),
  start_on date not null,
  end_on date,
  made integer not null default 0 check (made >= 0), -- how many dates since start_on are done
  next_on date, -- null = finished
  active boolean not null default true,
  problem text, -- why the timer stopped, in plain words
  due_days smallint not null default 0 check (due_days between 0 and 365),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  fx_micro bigint not null check (fx_micro > 0),
  place_of_supply text check (place_of_supply ~ '^\d{2}$'),
  pay_igst boolean not null default false,
  tax_mode text not null check (tax_mode in ('none', 'intra', 'inter', 'export_lut', 'export_igst', 'sez_lut', 'sez_igst')),
  lines jsonb not null,
  gross bigint not null,
  discount bigint not null,
  taxable bigint not null,
  cgst bigint not null,
  sgst bigint not null,
  igst bigint not null,
  total bigint not null,
  total_inr bigint not null,
  reference text check (char_length(reference) <= 100),
  notes text check (char_length(notes) <= 2000),
  terms text check (char_length(terms) <= 2000),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  constraint acc_recurring_lines check (public.acc_lines_add_up(lines, gross, discount, taxable, cgst, sgst, igst, total)),
  constraint acc_recurring_end check (end_on is null or end_on >= start_on)
);
create index if not exists acc_recurring_next_idx on public.acc_recurring (next_on) where active;
create index if not exists acc_recurring_client_idx on public.acc_recurring (client_id);

alter table public.acc_documents
  add column if not exists recurring_id uuid references public.acc_recurring (id) on delete restrict,
  add column if not exists recurring_on date; -- the date it was due to be made
create unique index if not exists acc_documents_recurring_idx on public.acc_documents (recurring_id, recurring_on) where recurring_id is not null;

-- When the timer last ran, so the site can say if it stopped.
create table if not exists public.acc_timer (
  id smallint primary key default 1 check (id = 1),
  ran_at timestamptz
);
insert into public.acc_timer (id) values (1) on conflict (id) do nothing;

alter table public.acc_vendors enable row level security;
alter table public.acc_bills enable row level security;
alter table public.acc_bill_payments enable row level security;
alter table public.acc_recurring enable row level security;
alter table public.acc_timer enable row level security;
-- Intentionally no policies, and nothing here can be deleted.
revoke all on public.acc_vendors, public.acc_bills, public.acc_bill_payments, public.acc_recurring, public.acc_timer from public, anon, authenticated, service_role;
grant select, insert, update on public.acc_vendors, public.acc_bills, public.acc_bill_payments, public.acc_recurring, public.acc_timer to service_role;

-- ── Rules that hold whoever asks ─────────────────────────────────────────

-- A bill can't change while it has a payment, and never once cancelled. A receipt can be added while it's active.
create or replace function public.acc_bills_locked() returns trigger
language plpgsql set search_path = '' as $$
declare c_always constant text[] := array['receipt_path', 'version', 'updated_at'];
begin
  if tg_op <> 'UPDATE' then raise exception 'LOCKED'; end if;
  if old.status = 'cancelled' then raise exception 'LOCKED'; end if;
  if to_jsonb(new) - c_always <> to_jsonb(old) - c_always and exists (select 1 from public.acc_bill_payments where bill_id = old.id and status = 'active') then raise exception 'BILL_PAID'; end if;
  return new;
end $$;
drop trigger if exists acc_bills_lock on public.acc_bills;
create trigger acc_bills_lock before update or delete on public.acc_bills for each row execute function public.acc_bills_locked();
drop trigger if exists acc_bills_no_truncate on public.acc_bills;
create trigger acc_bills_no_truncate before truncate on public.acc_bills for each statement execute function public.acc_bills_locked();

-- A saved payment never changes. It can be reversed, once.
create or replace function public.acc_bill_payments_locked() returns trigger
language plpgsql set search_path = '' as $$
declare c_may constant text[] := array['status', 'reversed_at', 'reversed_by', 'reversed_by_name', 'reverse_reason'];
begin
  if tg_op <> 'UPDATE' then raise exception 'LOCKED'; end if;
  if old.status <> 'active' or new.status <> 'reversed' or to_jsonb(new) - c_may <> to_jsonb(old) - c_may then raise exception 'LOCKED'; end if;
  return new;
end $$;
drop trigger if exists acc_bill_payments_lock on public.acc_bill_payments;
create trigger acc_bill_payments_lock before update or delete on public.acc_bill_payments for each row execute function public.acc_bill_payments_locked();
drop trigger if exists acc_bill_payments_no_truncate on public.acc_bill_payments;
create trigger acc_bill_payments_no_truncate before truncate on public.acc_bill_payments for each statement execute function public.acc_bill_payments_locked();

-- Every bill with what has been paid, and its status today (India).
create or replace view public.acc_bill_rows with (security_invoker = true) as
select b.*, v.name as vendor, v.gstin as vendor_gstin, p.paid, l.balance,
  case when b.currency = 'INR' then l.balance else floor(b.total_inr::numeric * l.balance / b.total)::bigint end as balance_inr,
  case when b.status = 'cancelled' then 'cancelled' when l.balance = 0 then 'paid' when b.due_date < (now() at time zone 'Asia/Kolkata')::date then 'overdue' when p.paid > 0 then 'part_paid' else 'unpaid' end as state
from public.acc_bills b
left join public.acc_vendors v on v.id = b.vendor_id
cross join lateral (select coalesce(sum(x.amount), 0)::bigint as paid from public.acc_bill_payments x where x.bill_id = b.id and x.status = 'active') p
cross join lateral (select case when b.status = 'active' then b.total - p.paid else 0 end as balance) l;
revoke all on public.acc_bill_rows from public, anon, authenticated, service_role;
grant select on public.acc_bill_rows to service_role;

-- ── Vendors ──────────────────────────────────────────────────────────────

create or replace function public.acc_save_vendor(p_actor uuid, p_id uuid, p_version integer, p_data jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  c_fields constant text[] := array['name', 'contact_name', 'email', 'phone', 'address', 'city', 'state_code', 'postal_code', 'country', 'gstin', 'notes'];
  v_old public.acc_vendors; v public.acc_vendors;
begin
  perform public.acc_assert(p_actor);
  if p_id is null then
    v := jsonb_populate_record(null::public.acc_vendors, public.acc_pick(p_data, c_fields));
    insert into public.acc_vendors (name, contact_name, email, phone, address, city, state_code, postal_code, country, gstin, notes)
    values (v.name, v.contact_name, v.email, v.phone, v.address, v.city, v.state_code, v.postal_code, v.country, v.gstin, v.notes) returning * into v;
    perform public.staff_log(p_actor, 'vendor.added', v.name);
    return v.id;
  end if;
  select * into v_old from public.acc_vendors where id = p_id for update;
  if not found or v_old.version is distinct from p_version then raise exception 'CHANGED'; end if;
  v := jsonb_populate_record(v_old, public.acc_pick(p_data, c_fields));
  if to_jsonb(v) = to_jsonb(v_old) then return p_id; end if;
  update public.acc_vendors set name = v.name, contact_name = v.contact_name, email = v.email, phone = v.phone, address = v.address, city = v.city, state_code = v.state_code,
    postal_code = v.postal_code, country = v.country, gstin = v.gstin, notes = v.notes, version = v_old.version + 1, updated_at = now() where id = p_id;
  perform public.staff_log(p_actor, 'vendor.changed', v.name, jsonb_build_object('fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
  return p_id;
end $$;

create or replace function public.acc_archive_vendor(p_actor uuid, p_id uuid, p_archived boolean)
returns void language plpgsql set search_path = '' as $$
declare v_name text;
begin
  perform public.acc_assert(p_actor);
  update public.acc_vendors set archived = p_archived, version = version + 1, updated_at = now() where id = p_id and archived <> p_archived returning name into v_name;
  if found then perform public.staff_log(p_actor, case when p_archived then 'vendor.archived' else 'vendor.restored' end, v_name); end if;
end $$;

-- ── Expenses, bills and paying them ──────────────────────────────────────

-- How a bill is named in the activity log: its vendor, or what it was for.
create or replace function public.acc_bill_name(p_bill public.acc_bills)
returns text language sql stable set search_path = '' as $$
  select coalesce((select name from public.acc_vendors where id = p_bill.vendor_id), p_bill.description);
$$;

create or replace function public.acc_pay_bill(p_actor uuid, p_bill uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_name text; b public.acc_bills; v public.acc_bill_payments; v_paid bigint;
begin
  v_name := public.acc_assert(p_actor);
  select * into b from public.acc_bills where id = p_bill for update; -- one at a time for each bill
  if not found or b.status <> 'active' then raise exception 'BILL_NOT_ACTIVE'; end if;
  v := jsonb_populate_record(null::public.acc_bill_payments, public.acc_pick(p_data, array['id', 'paid_on', 'method', 'reference', 'amount', 'bank_inr', 'notes']));
  if exists (select 1 from public.acc_bill_payments where id = v.id) then raise exception 'ALREADY_SAVED'; end if;
  if v.paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'FUTURE_DATE'; end if;
  select coalesce(sum(amount), 0) into v_paid from public.acc_bill_payments where bill_id = p_bill and status = 'active';
  if v.amount > b.total - v_paid then raise exception 'BILL_TOO_MUCH'; end if;
  insert into public.acc_bill_payments (id, bill_id, paid_on, method, reference, amount, bank_inr, notes, created_by, created_by_name)
  values (v.id, p_bill, v.paid_on, v.method, v.reference, v.amount, case when b.currency = 'INR' then v.amount else v.bank_inr end, v.notes, p_actor, v_name);
  perform public.staff_log(p_actor, 'bill.paid', public.acc_bill_name(b), jsonb_build_object('amount', v.amount, 'currency', b.currency));
end $$;

-- p_version null = a new bill. p_paid = its payment, when it was paid already.
create or replace function public.acc_save_bill(p_actor uuid, p_id uuid, p_version integer, p_data jsonb, p_paid jsonb default null)
returns void language plpgsql set search_path = '' as $$
declare
  c_fields constant text[] := array['vendor_id', 'category', 'bill_number', 'bill_date', 'due_date', 'description', 'currency', 'amount', 'cgst', 'sgst', 'igst', 'total', 'total_inr', 'claim', 'reverse_charge', 'notes'];
  v_name text; v_old public.acc_bills; v public.acc_bills;
begin
  v_name := public.acc_assert(p_actor);
  select * into v_old from public.acc_bills where id = p_id for update;
  if p_version is null then
    if found then raise exception 'ALREADY_SAVED'; end if;
    v := jsonb_populate_record(null::public.acc_bills, public.acc_pick(p_data, c_fields));
  else
    if not found or v_old.version <> p_version then raise exception 'CHANGED'; end if;
    if v_old.status <> 'active' then raise exception 'BILL_NOT_ACTIVE'; end if;
    v := jsonb_populate_record(v_old, public.acc_pick(p_data, c_fields));
    if to_jsonb(v) = to_jsonb(v_old) then return; end if;
  end if;
  if v.bill_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'FUTURE_DATE'; end if;

  begin
    if p_version is null then
      insert into public.acc_bills (id, vendor_id, category, bill_number, bill_date, due_date, description, currency, amount, cgst, sgst, igst, total, total_inr, claim, reverse_charge, notes, created_by, created_by_name)
      values (p_id, v.vendor_id, v.category, v.bill_number, v.bill_date, v.due_date, v.description, v.currency, v.amount, v.cgst, v.sgst, v.igst, v.total, v.total_inr, v.claim, v.reverse_charge, v.notes, p_actor, v_name)
      returning * into v;
    else
      update public.acc_bills set vendor_id = v.vendor_id, category = v.category, bill_number = v.bill_number, bill_date = v.bill_date, due_date = v.due_date, description = v.description, currency = v.currency,
        amount = v.amount, cgst = v.cgst, sgst = v.sgst, igst = v.igst, total = v.total, total_inr = v.total_inr, claim = v.claim, reverse_charge = v.reverse_charge, notes = v.notes,
        version = v_old.version + 1, updated_at = now() where id = p_id;
    end if;
  exception when unique_violation then
    if exists (select 1 from public.acc_bills where id = p_id) and p_version is null then raise exception 'ALREADY_SAVED'; end if;
    raise exception 'SAME_BILL';
  end;
  if p_version is null then
    perform public.staff_log(p_actor, 'bill.added', public.acc_bill_name(v), jsonb_build_object('amount', v.total, 'currency', v.currency));
    if p_paid is not null then perform public.acc_pay_bill(p_actor, p_id, p_paid); end if;
  else
    perform public.staff_log(p_actor, 'bill.changed', public.acc_bill_name(v), jsonb_build_object('fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
  end if;
end $$;

create or replace function public.acc_reverse_bill_payment(p_actor uuid, p_id uuid, p_reason text)
returns void language plpgsql set search_path = '' as $$
declare v_name text; b public.acc_bills; v public.acc_bill_payments;
begin
  v_name := public.acc_assert(p_actor);
  select * into b from public.acc_bills where id = (select bill_id from public.acc_bill_payments where id = p_id) for update;
  select * into v from public.acc_bill_payments where id = p_id for update;
  if not found then raise exception 'NO_PAYMENT'; end if;
  if v.status <> 'active' then raise exception 'ALREADY_REVERSED'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_NEEDED'; end if;
  update public.acc_bill_payments set status = 'reversed', reversed_at = now(), reversed_by = p_actor, reversed_by_name = v_name, reverse_reason = trim(p_reason) where id = p_id;
  perform public.staff_log(p_actor, 'bill.payment_reversed', public.acc_bill_name(b), jsonb_build_object('amount', v.amount, 'currency', b.currency, 'reason', trim(p_reason)));
end $$;

create or replace function public.acc_cancel_bill(p_actor uuid, p_id uuid, p_reason text)
returns void language plpgsql set search_path = '' as $$
declare v_name text; b public.acc_bills;
begin
  v_name := public.acc_assert(p_actor);
  select * into b from public.acc_bills where id = p_id for update;
  if not found or b.status <> 'active' then raise exception 'BILL_NOT_ACTIVE'; end if;
  if exists (select 1 from public.acc_bill_payments where bill_id = p_id and status = 'active') then raise exception 'BILL_PAID'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_NEEDED'; end if;
  update public.acc_bills set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor, cancelled_by_name = v_name, cancel_reason = trim(p_reason), version = version + 1, updated_at = now() where id = p_id;
  perform public.staff_log(p_actor, 'bill.cancelled', public.acc_bill_name(b), jsonb_build_object('amount', b.total, 'currency', b.currency, 'reason', trim(p_reason)));
end $$;

-- Add a receipt, or put a better one in its place. The earlier file is kept in storage.
create or replace function public.acc_set_receipt(p_actor uuid, p_id uuid, p_path text)
returns void language plpgsql set search_path = '' as $$
declare b public.acc_bills;
begin
  perform public.acc_assert(p_actor);
  select * into b from public.acc_bills where id = p_id for update;
  if not found or b.status <> 'active' then raise exception 'BILL_NOT_ACTIVE'; end if;
  update public.acc_bills set receipt_path = p_path, version = version + 1, updated_at = now() where id = p_id;
  perform public.staff_log(p_actor, 'bill.receipt', public.acc_bill_name(b), jsonb_build_object('replaced', b.receipt_path is not null));
end $$;

-- ── Recurring invoices ───────────────────────────────────────────────────

-- The date after p_made of them are done, or null past the end. Counted from the start, so the 31st stays a month end.
create or replace function public.acc_next_on(p_start date, p_every text, p_made integer, p_end date)
returns date language sql immutable set search_path = '' as $$
  select case when p_end is not null and d > p_end then null else d end
  from (select (p_start + p_made * case p_every when 'month' then interval '1 month' when 'quarter' then interval '3 months' else interval '1 year' end)::date as d) x;
$$;

create or replace function public.acc_save_recurring(p_actor uuid, p_id uuid, p_version integer, p_data jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  c_fields constant text[] := array['client_id', 'every', 'start_on', 'end_on', 'due_days', 'currency', 'fx_micro', 'place_of_supply', 'pay_igst', 'tax_mode', 'lines', 'gross', 'discount', 'taxable', 'cgst', 'sgst', 'igst',
    'total', 'total_inr', 'reference', 'notes', 'terms'];
  v_name text; v_old public.acc_recurring; v public.acc_recurring; v_client text; v_new boolean := p_id is null;
begin
  v_name := public.acc_assert(p_actor);
  if v_new then
    v := jsonb_populate_record(null::public.acc_recurring, public.acc_pick(p_data, c_fields));
  else
    select * into v_old from public.acc_recurring where id = p_id for update;
    if not found or v_old.version is distinct from p_version then raise exception 'CHANGED'; end if;
    v := jsonb_populate_record(v_old, public.acc_pick(p_data, c_fields));
    if to_jsonb(v) = to_jsonb(v_old) then return p_id; end if;
  end if;
  -- A new timetable starts counting again, from today at the earliest. Otherwise it carries on where it was.
  if v_new or (v.start_on, v.every) <> (v_old.start_on, v_old.every) then
    if v.start_on < (now() at time zone 'Asia/Kolkata')::date then raise exception 'PAST_START'; end if;
    v.made := 0;
  end if;
  v.next_on := public.acc_next_on(v.start_on, v.every, v.made, v.end_on);
  select name into v_client from public.acc_clients where id = v.client_id;
  if v_new then
    insert into public.acc_recurring (client_id, every, start_on, end_on, made, next_on, due_days, currency, fx_micro, place_of_supply, pay_igst, tax_mode, lines, gross, discount, taxable, cgst, sgst, igst, total, total_inr, reference, notes, terms, created_by, created_by_name)
    values (v.client_id, v.every, v.start_on, v.end_on, v.made, v.next_on, v.due_days, v.currency, v.fx_micro, v.place_of_supply, v.pay_igst, v.tax_mode, v.lines, v.gross, v.discount, v.taxable, v.cgst, v.sgst, v.igst, v.total, v.total_inr, v.reference, v.notes, v.terms, p_actor, v_name)
    returning id into p_id;
    perform public.staff_log(p_actor, 'recurring.added', v_client, jsonb_build_object('every', v.every, 'amount', v.total, 'currency', v.currency));
  else
    update public.acc_recurring set client_id = v.client_id, every = v.every, start_on = v.start_on, end_on = v.end_on, made = v.made, next_on = v.next_on, due_days = v.due_days, currency = v.currency, fx_micro = v.fx_micro,
      place_of_supply = v.place_of_supply, pay_igst = v.pay_igst, tax_mode = v.tax_mode, lines = v.lines, gross = v.gross, discount = v.discount, taxable = v.taxable, cgst = v.cgst, sgst = v.sgst, igst = v.igst,
      total = v.total, total_inr = v.total_inr, reference = v.reference, notes = v.notes, terms = v.terms, problem = null, version = v_old.version + 1, updated_at = now() where id = p_id;
    perform public.staff_log(p_actor, 'recurring.changed', v_client, jsonb_build_object('fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
  end if;
  return p_id;
end $$;

-- Pause or resume. Dates missed while it was paused are skipped, not made late.
create or replace function public.acc_set_recurring(p_actor uuid, p_id uuid, p_active boolean)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_recurring; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_client text;
begin
  perform public.acc_assert(p_actor);
  select * into v from public.acc_recurring where id = p_id for update;
  if not found then raise exception 'CHANGED'; end if;
  if v.active = p_active then return; end if;
  if p_active then
    while v.next_on < v_today loop
      v.made := v.made + 1;
      v.next_on := public.acc_next_on(v.start_on, v.every, v.made, v.end_on);
    end loop;
  end if;
  update public.acc_recurring set active = p_active, made = v.made, next_on = v.next_on, problem = null, version = v.version + 1, updated_at = now() where id = p_id;
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, case when p_active then 'recurring.resumed' else 'recurring.paused' end, v_client);
end $$;

-- Make every draft that is due. Run by the timer. It makes drafts and nothing else:
-- a person still checks, issues and sends each one. Two runs at once can't make the same draft.
create or replace function public.acc_make_recurring()
returns integer language plpgsql set search_path = '' as $$
declare r public.acc_recurring; c public.acc_clients; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_count integer := 0;
begin
  for r in select * from public.acc_recurring where active and next_on <= v_today order by next_on, id for update skip locked loop
    begin
      select * into c from public.acc_clients where id = r.client_id;
      if c.archived then
        update public.acc_recurring set active = false, problem = 'Paused because the client is archived.', version = version + 1, updated_at = now() where id = r.id;
        perform public.staff_log(null, 'recurring.paused', c.name, jsonb_build_object('via', 'timer'));
        continue;
      end if;
      while r.next_on <= v_today loop
        insert into public.acc_documents (kind, client_id, currency, fx_micro, place_of_supply, pay_igst, tax_mode, lines, gross, discount, taxable, cgst, sgst, igst, total, total_inr, due_days, reference, notes, terms, created_by_name, recurring_id, recurring_on)
        values ('invoice', r.client_id, r.currency, r.fx_micro, r.place_of_supply, r.pay_igst, r.tax_mode, r.lines, r.gross, r.discount, r.taxable, r.cgst, r.sgst, r.igst, r.total, r.total_inr, r.due_days, r.reference, r.notes, r.terms, 'the recurring timer', r.id, r.next_on);
        perform public.staff_log(null, 'draft.created', c.name, jsonb_build_object('kind', 'invoice', 'from', 'a recurring invoice'));
        v_count := v_count + 1;
        r.made := r.made + 1;
        r.next_on := public.acc_next_on(r.start_on, r.every, r.made, r.end_on);
      end loop;
      update public.acc_recurring set made = r.made, next_on = r.next_on, problem = null, updated_at = now() where id = r.id;
    exception when others then
      -- One that fails must not stop the rest. It is tried again next time, and the page says so.
      raise warning 'recurring invoice % failed: %', r.id, sqlerrm;
      update public.acc_recurring set problem = 'The last draft could not be made. It will be tried again.' where id = r.id;
    end;
  end loop;
  update public.acc_timer set ran_at = now() where id = 1;
  return v_count;
end $$;

-- 00:05 in India, then every six hours in case a run was missed. Giving the same name again replaces it.
select cron.schedule('lara-recurring-invoices', '35 0,6,12,18 * * *', 'select public.acc_make_recurring()');

-- Is the timer switched on, and when did it last run? (The website can't read the cron tables itself.)
create or replace function public.acc_timer_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('scheduled', exists (select 1 from cron.job where jobname = 'lara-recurring-invoices' and active), 'ran_at', (select ran_at from public.acc_timer where id = 1));
$$;

-- ── Dashboard, now with expenses ─────────────────────────────────────────

-- All in rupees. Invoiced, GST, received, TDS, refunds, expenses and bills paid are for the period; what is owed is always as of today.
create or replace function public.acc_summary(p_from date, p_to date)
returns jsonb language sql stable set search_path = '' as $$
  with docs as (
    select case kind when 'credit_note' then -1 else 1 end as sign, total_inr, gst_inr
    from public.acc_document_rows where status = 'issued' and kind in ('invoice', 'credit_note') and issue_date between p_from and p_to
  ), pays as (
    select kind, paid_on, bank_inr, tds from public.acc_payment_rows where status = 'active'
  ), billed as (
    select paid_on, bank_inr from public.acc_bill_payments where status = 'active'
  ), owed as (
    select client_id, balance_inr, state from public.acc_document_rows where kind = 'invoice' and balance > 0
  ), owing as (
    select balance_inr, state from public.acc_bill_rows where balance > 0
  ), year as (
    select make_date(public.acc_fy(p_from), 4, 1) as start
  )
  select jsonb_build_object(
    'invoiced', coalesce((select sum(sign * total_inr) from docs), 0),
    'credited', coalesce((select sum(total_inr) from docs where sign = -1), 0),
    'gst', coalesce((select sum(sign * gst_inr) from docs), 0),
    'received', coalesce((select sum(bank_inr) from pays where kind = 'received' and paid_on between p_from and p_to), 0),
    'refunded', coalesce((select sum(bank_inr) from pays where kind = 'refund' and paid_on between p_from and p_to), 0),
    'tds', coalesce((select sum(tds) from pays where paid_on between p_from and p_to), 0),
    'expenses', coalesce((select sum(total_inr) from public.acc_bills where status = 'active' and bill_date between p_from and p_to), 0),
    'bills_paid', coalesce((select sum(bank_inr) from billed where paid_on between p_from and p_to), 0),
    'outstanding', coalesce((select sum(balance_inr) from owed), 0),
    'outstanding_count', (select count(*) from owed),
    'overdue', coalesce((select sum(balance_inr) from owed where state = 'overdue'), 0),
    'overdue_count', (select count(*) from owed where state = 'overdue'),
    'bills_due', coalesce((select sum(balance_inr) from owing), 0),
    'bills_due_count', (select count(*) from owing),
    'bills_overdue_count', (select count(*) from owing where state = 'overdue'),
    'client_credit', coalesce((select sum(unused_inr) from public.acc_credits), 0),
    'months', (
      select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
        'in', coalesce((select sum(bank_inr) from pays where kind = 'received' and paid_on >= m and paid_on < m + interval '1 month'), 0),
        'out', coalesce((select sum(bank_inr) from pays where kind = 'refund' and paid_on >= m and paid_on < m + interval '1 month'), 0)
          + coalesce((select sum(bank_inr) from billed where paid_on >= m and paid_on < m + interval '1 month'), 0)) order by m)
      from year, generate_series(year.start::timestamp, year.start + interval '11 months', interval '1 month') m),
    'debtors', coalesce((
      select jsonb_agg(jsonb_build_object('client_id', x.client_id, 'name', x.name, 'amount', x.amount) order by x.amount desc, x.name)
      from (select o.client_id, c.name, sum(o.balance_inr) as amount from owed o join public.acc_clients c on c.id = o.client_id group by 1, 2 order by 3 desc, 2 limit 5) x), '[]'::jsonb));
$$;

-- ── Who may call them ────────────────────────────────────────────────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'acc\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
