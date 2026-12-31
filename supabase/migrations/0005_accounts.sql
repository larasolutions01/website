-- LARA Accounts — settings, bank details, clients, quotes, proformas and invoices
-- Run in the Supabase SQL editor after 0004. TAKE A BACKUP FIRST.
-- Run this BEFORE deploying the code that uses it. It only adds new tables,
-- functions and a private file bucket; nothing existing is changed. Safe to run again.
--
-- Access model (same as the staff tables): Row Level Security is on with NO
-- policies and no grants for anon/authenticated. Only the website server can
-- reach these, it checks the person's role first, and every function below that
-- changes something checks the role again.
--
-- Money is whole paise (or cents) in bigint columns. Never decimals.

-- ── Helpers used by the tables ───────────────────────────────────────────

-- The lines of a document must add up to its totals.
create or replace function public.acc_lines_add_up(p_lines jsonb, p_gross bigint, p_discount bigint, p_taxable bigint, p_cgst bigint, p_sgst bigint, p_igst bigint, p_total bigint)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(p_lines) = 'array' and jsonb_array_length(p_lines) between 1 and 100 and coalesce((
    select sum((l ->> 'gross')::bigint) = p_gross and sum((l ->> 'discountAmount')::bigint) = p_discount and sum((l ->> 'taxable')::bigint) = p_taxable
      and sum((l ->> 'cgst')::bigint) = p_cgst and sum((l ->> 'sgst')::bigint) = p_sgst and sum((l ->> 'igst')::bigint) = p_igst and sum((l ->> 'total')::bigint) = p_total
    from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) l), false);
$$;

-- ── Tables ───────────────────────────────────────────────────────────────

-- Company details. One row, and everything starts empty ("Not set").
create table if not exists public.acc_settings (
  id smallint primary key default 1 check (id = 1),
  legal_name text check (char_length(legal_name) <= 200),
  trade_name text check (char_length(trade_name) <= 200),
  address text check (char_length(address) <= 500),
  city text check (char_length(city) <= 100),
  state_code text check (state_code ~ '^\d{2}$'),
  postal_code text check (char_length(postal_code) <= 12),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 40),
  website text check (char_length(website) <= 200),
  gst_registered boolean, -- null = not answered yet
  gstin text check (gstin ~ '^[0-9A-Z]{15}$'),
  pan text check (pan ~ '^[A-Z]{5}\d{4}[A-Z]$'),
  lut_number text check (char_length(lut_number) <= 40),
  signatory text check (char_length(signatory) <= 100),
  invoice_prefix text not null default '' check (invoice_prefix ~ '^[A-Z0-9/-]{0,3}$'),
  default_terms text check (char_length(default_terms) <= 2000),
  default_due_days smallint check (default_due_days between 0 and 365),
  services jsonb not null default '[]'::jsonb check (jsonb_typeof(services) = 'array'),
  logo_path text,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  check (gstin is null or state_code is null or left(gstin, 2) = state_code)
);
insert into public.acc_settings (id) values (1) on conflict (id) do nothing;

-- Bank details, kept apart because only an owner may change them. One row.
create table if not exists public.acc_bank (
  id smallint primary key default 1 check (id = 1),
  account_name text check (char_length(account_name) <= 200),
  bank_name text check (char_length(bank_name) <= 200),
  account_number text check (account_number ~ '^[0-9A-Z]{4,34}$'),
  ifsc text check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  branch text check (char_length(branch) <= 200),
  swift text check (swift ~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$'),
  upi text check (char_length(upi) <= 100),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
insert into public.acc_bank (id) values (1) on conflict (id) do nothing;

create table if not exists public.acc_clients (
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
  sez boolean not null default false,
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  due_days smallint check (due_days between 0 and 365),
  notes text check (char_length(notes) <= 2000), -- for staff; never printed
  archived boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (gstin is null or (country = 'IN' and state_code is not null and left(gstin, 2) = state_code)),
  check (not sez or country = 'IN')
);
create index if not exists acc_clients_name_idx on public.acc_clients (lower(name));

-- Quotes, proforma invoices and invoices.
create table if not exists public.acc_documents (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('quote', 'proforma', 'invoice')),
  status text not null default 'draft' check (status in ('draft', 'issued', 'cancelled')),
  -- Given by acc_issue, never by the website.
  number text check (char_length(number) <= 16 and number ~ '^[A-Z0-9/-]+$'),
  fy smallint, -- financial year it was issued in: 2026 = April 2026 to March 2027
  seq integer check (seq > 0),
  client_id uuid not null references public.acc_clients (id) on delete restrict,
  issue_date date,
  due_date date, -- for quotes: valid until
  due_days smallint not null default 0 check (due_days between 0 and 365),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  fx_micro bigint not null check (fx_micro > 0), -- rupees per unit of currency, in millionths
  place_of_supply text check (place_of_supply ~ '^\d{2}$'),
  pay_igst boolean not null default false,
  tax_mode text not null check (tax_mode in ('none', 'intra', 'inter', 'export_lut', 'export_igst', 'sez_lut', 'sez_igst')),
  lines jsonb not null,
  gross bigint not null check (gross >= 0),
  discount bigint not null check (discount >= 0),
  taxable bigint not null check (taxable >= 0),
  cgst bigint not null check (cgst >= 0),
  sgst bigint not null check (sgst >= 0),
  igst bigint not null check (igst >= 0),
  total bigint not null check (total >= 0 and total < 9007199254740991),
  total_inr bigint not null check (total_inr >= 0 and total_inr < 9007199254740991),
  reference text check (char_length(reference) <= 100),
  notes text check (char_length(notes) <= 2000),
  terms text check (char_length(terms) <= 2000),
  source_id uuid references public.acc_documents (id) on delete restrict, -- the quote or proforma it came from
  -- Copies from the day of issue.
  client_snapshot jsonb,
  company_snapshot jsonb,
  bank_snapshot jsonb,
  pdf_path text,
  pdf_sha256 text check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  cancelled_pdf_path text,
  cancelled_pdf_sha256 text check (cancelled_pdf_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  issued_at timestamptz,
  issued_by uuid,
  issued_by_name text,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancelled_by_name text,
  cancel_reason text check (char_length(cancel_reason) <= 500),
  version integer not null default 1,
  constraint acc_documents_totals check (taxable = gross - discount and total = taxable + cgst + sgst + igst and cgst = sgst),
  constraint acc_documents_lines check (public.acc_lines_add_up(lines, gross, discount, taxable, cgst, sgst, igst, total)),
  constraint acc_documents_tax check (case when tax_mode = 'intra' then igst = 0 when tax_mode in ('inter', 'export_igst', 'sez_igst') then cgst = 0 else cgst = 0 and igst = 0 end),
  constraint acc_documents_inr check ((currency <> 'INR' or fx_micro = 1000000) and total_inr = floor((total::numeric * fx_micro * 2 + 1000000) / 2000000)),
  constraint acc_documents_issued check (case when status = 'draft'
    then number is null and fy is null and seq is null and issue_date is null and client_snapshot is null and company_snapshot is null and pdf_path is null
    else number is not null and fy is not null and seq is not null and issue_date is not null and due_date is not null and client_snapshot is not null and company_snapshot is not null end),
  constraint acc_documents_source check (source_id is null or kind = 'invoice')
);
create unique index if not exists acc_documents_number_idx on public.acc_documents (kind, number);
create unique index if not exists acc_documents_seq_idx on public.acc_documents (kind, fy, seq);
create unique index if not exists acc_documents_source_idx on public.acc_documents (source_id) where status <> 'cancelled';
create index if not exists acc_documents_client_idx on public.acc_documents (client_id);
create index if not exists acc_documents_list_idx on public.acc_documents (kind, created_at desc);

-- The last number used, per kind and financial year.
create table if not exists public.acc_counters (
  kind text not null,
  fy smallint not null,
  last integer not null check (last > 0),
  primary key (kind, fy)
);

-- Every email a person sent to a client. The id comes from the open form, so pressing Send twice sends once.
create table if not exists public.acc_emails (
  id uuid primary key,
  document_id uuid not null references public.acc_documents (id) on delete restrict,
  to_email text not null check (char_length(to_email) <= 254),
  cc_email text check (char_length(cc_email) <= 254),
  subject text not null check (char_length(subject) between 1 and 200),
  body text not null check (char_length(body) between 1 and 5000),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  provider_id text,
  error text,
  sent_by uuid,
  sent_by_name text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists acc_emails_document_idx on public.acc_emails (document_id);

-- Messages shown to an owner until they dismiss them (bank details changed).
create table if not exists public.acc_notices (
  id bigint generated always as identity primary key,
  for_user uuid not null references public.staff_members (user_id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists acc_notices_open_idx on public.acc_notices (for_user) where read_at is null;

alter table public.acc_settings enable row level security;
alter table public.acc_bank enable row level security;
alter table public.acc_clients enable row level security;
alter table public.acc_documents enable row level security;
alter table public.acc_counters enable row level security;
alter table public.acc_emails enable row level security;
alter table public.acc_notices enable row level security;

-- Intentionally no policies. Only documents (drafts) can ever be deleted.
revoke all on public.acc_settings, public.acc_bank, public.acc_clients, public.acc_documents, public.acc_counters, public.acc_emails, public.acc_notices from public, anon, authenticated, service_role;
grant select, insert, update on public.acc_settings, public.acc_bank, public.acc_clients, public.acc_documents, public.acc_counters, public.acc_emails, public.acc_notices to service_role;
grant delete on public.acc_documents to service_role;

-- Private files: PDFs and the logo. No storage policies, so only the server can open them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('accounts', 'accounts', false, 5242880, array['application/pdf', 'image/png', 'image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ── An issued document never changes, whoever asks ───────────────────────

create or replace function public.acc_documents_locked() returns trigger
language plpgsql set search_path = '' as $$
declare
  c_cancel constant text[] := array['status', 'cancelled_at', 'cancelled_by', 'cancelled_by_name', 'cancel_reason'];
  c_pdf constant text[] := array['pdf_path', 'pdf_sha256'];
  c_cancelled_pdf constant text[] := array['cancelled_pdf_path', 'cancelled_pdf_sha256'];
  v_may text[] := '{}';
begin
  if tg_op = 'TRUNCATE' then raise exception 'LOCKED'; end if;
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'LOCKED'; end if;
    return new;
  end if;
  if old.status = 'draft' then
    if tg_op = 'DELETE' then return old; end if;
    if new.status = 'cancelled' or new.kind <> old.kind then raise exception 'LOCKED'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'LOCKED'; end if;
  -- Allowed once each: cancel it, add its PDF, add the PDF of its cancelled copy.
  if old.status = 'issued' and new.status = 'cancelled' then v_may := v_may || c_cancel; end if;
  if old.pdf_path is null and old.status = 'issued' then v_may := v_may || c_pdf; end if;
  if old.cancelled_pdf_path is null and old.status = 'cancelled' then v_may := v_may || c_cancelled_pdf; end if;
  if to_jsonb(new) - v_may <> to_jsonb(old) - v_may then raise exception 'LOCKED'; end if;
  return new;
end $$;

drop trigger if exists acc_documents_lock on public.acc_documents;
create trigger acc_documents_lock before insert or update or delete on public.acc_documents
  for each row execute function public.acc_documents_locked();
drop trigger if exists acc_documents_no_truncate on public.acc_documents;
create trigger acc_documents_no_truncate before truncate on public.acc_documents
  for each statement execute function public.acc_documents_locked();

-- ── Small helpers ────────────────────────────────────────────────────────

-- The financial year a date falls in, by its first year (April to March).
create or replace function public.acc_fy(p_date date)
returns integer language sql immutable set search_path = '' as $$
  select extract(year from p_date - interval '3 months')::integer;
$$;

-- 20261231-001. Quotes start Q-, proformas PI-, invoices with the prefix from settings (if any).
create or replace function public.acc_number(p_kind text, p_prefix text, p_date date, p_seq integer)
returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'quote' then 'Q-' when 'proforma' then 'PI-' else coalesce(p_prefix, '') end
    || to_char(p_date, 'YYYYMMDD') || '-' || case when p_seq < 1000 then lpad(p_seq::text, 3, '0') else p_seq::text end;
$$;

-- Stop unless this person may change accounts right now. Returns their name.
create or replace function public.acc_assert(p_actor uuid, p_owner_only boolean default false)
returns text language plpgsql stable set search_path = '' as $$
declare v_name text;
begin
  select full_name into v_name from public.staff_members
  where user_id = p_actor and (role = 'owner' or (role = 'accounts' and not p_owner_only));
  if not found then raise exception 'NOT_ALLOWED'; end if;
  return v_name;
end $$;

-- Only these fields of what the website sent.
create or replace function public.acc_pick(p_data jsonb, p_keys text[])
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(p_data) where key = any (p_keys);
$$;

-- Names of the fields that differ, for the activity log.
create or replace function public.acc_changed(p_old jsonb, p_new jsonb)
returns text language sql immutable set search_path = '' as $$
  select string_agg(replace(n.key, '_', ' '), ', ' order by n.key) from jsonb_each(p_new) n
  where n.value is distinct from p_old -> n.key and n.key not in ('version', 'updated_at');
$$;

-- ── Settings and bank details ────────────────────────────────────────────

create or replace function public.acc_save_settings(p_actor uuid, p_version integer, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_old public.acc_settings; v public.acc_settings;
begin
  perform public.acc_assert(p_actor);
  select * into v_old from public.acc_settings where id = 1 for update;
  if v_old.version <> p_version then raise exception 'CHANGED'; end if;
  v := jsonb_populate_record(v_old, public.acc_pick(p_data, array['legal_name', 'trade_name', 'address', 'city', 'state_code', 'postal_code', 'email', 'phone', 'website',
    'gst_registered', 'gstin', 'pan', 'lut_number', 'signatory', 'invoice_prefix', 'default_terms', 'default_due_days', 'services']));
  if to_jsonb(v) = to_jsonb(v_old) then return; end if;
  update public.acc_settings set
    legal_name = v.legal_name, trade_name = v.trade_name, address = v.address, city = v.city, state_code = v.state_code, postal_code = v.postal_code, email = v.email,
    phone = v.phone, website = v.website, gst_registered = v.gst_registered, gstin = v.gstin, pan = v.pan, lut_number = v.lut_number, signatory = v.signatory,
    invoice_prefix = v.invoice_prefix, default_terms = v.default_terms, default_due_days = v.default_due_days, services = v.services,
    version = v_old.version + 1, updated_at = now()
  where id = 1;
  perform public.staff_log(p_actor, 'settings.changed', null, jsonb_build_object('fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
end $$;

create or replace function public.acc_set_logo(p_actor uuid, p_path text)
returns void language plpgsql set search_path = '' as $$
begin
  perform public.acc_assert(p_actor);
  update public.acc_settings set logo_path = p_path, version = version + 1, updated_at = now() where id = 1;
  perform public.staff_log(p_actor, 'settings.changed', null, jsonb_build_object('fields', 'logo'));
end $$;

-- The website asks for the owner's password again before calling this.
create or replace function public.acc_save_bank(p_actor uuid, p_version integer, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_old public.acc_bank; v public.acc_bank; v_name text;
begin
  v_name := public.acc_assert(p_actor, true);
  select * into v_old from public.acc_bank where id = 1 for update;
  if v_old.version <> p_version then raise exception 'CHANGED'; end if;
  v := jsonb_populate_record(v_old, public.acc_pick(p_data, array['account_name', 'bank_name', 'account_number', 'ifsc', 'branch', 'swift', 'upi']));
  if to_jsonb(v) = to_jsonb(v_old) then return; end if;
  update public.acc_bank set
    account_name = v.account_name, bank_name = v.bank_name, account_number = v.account_number, ifsc = v.ifsc, branch = v.branch, swift = v.swift, upi = v.upi,
    version = v_old.version + 1, updated_at = now()
  where id = 1;
  -- Only the last four digits are ever logged.
  perform public.staff_log(p_actor, 'bank.changed', null, jsonb_build_object('fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v)),
    'from', right(v_old.account_number, 4), 'to', right(v.account_number, 4)));
  insert into public.acc_notices (for_user, message)
  select user_id, v_name || ' changed the bank details shown on invoices' || coalesce(' (account ending ' || right(v.account_number, 4) || ')', '') || '. If you didn''t expect this, check with them now.'
  from public.staff_members where role = 'owner' and user_id <> p_actor;
end $$;

create or replace function public.acc_dismiss_notice(p_actor uuid, p_id bigint)
returns void language sql set search_path = '' as $$
  update public.acc_notices set read_at = now() where id = p_id and for_user = p_actor and read_at is null;
$$;

-- ── Clients ──────────────────────────────────────────────────────────────

create or replace function public.acc_save_client(p_actor uuid, p_id uuid, p_version integer, p_data jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare
  c_fields constant text[] := array['name', 'contact_name', 'email', 'phone', 'address', 'city', 'state_code', 'postal_code', 'country', 'gstin', 'sez', 'currency', 'due_days', 'notes'];
  v_old public.acc_clients; v public.acc_clients;
begin
  perform public.acc_assert(p_actor);
  if p_id is null then
    v := jsonb_populate_record(null::public.acc_clients, public.acc_pick(p_data, c_fields));
    insert into public.acc_clients (name, contact_name, email, phone, address, city, state_code, postal_code, country, gstin, sez, currency, due_days, notes)
    values (v.name, v.contact_name, v.email, v.phone, v.address, v.city, v.state_code, v.postal_code, v.country, v.gstin, v.sez, v.currency, v.due_days, v.notes)
    returning * into v;
    perform public.staff_log(p_actor, 'client.added', v.name);
    return v.id;
  end if;
  select * into v_old from public.acc_clients where id = p_id for update;
  if not found or v_old.version is distinct from p_version then raise exception 'CHANGED'; end if;
  v := jsonb_populate_record(v_old, public.acc_pick(p_data, c_fields));
  if to_jsonb(v) = to_jsonb(v_old) then return p_id; end if;
  update public.acc_clients set
    name = v.name, contact_name = v.contact_name, email = v.email, phone = v.phone, address = v.address, city = v.city, state_code = v.state_code, postal_code = v.postal_code,
    country = v.country, gstin = v.gstin, sez = v.sez, currency = v.currency, due_days = v.due_days, notes = v.notes, version = v_old.version + 1, updated_at = now()
  where id = p_id;
  perform public.staff_log(p_actor, 'client.changed', v.name, jsonb_build_object('fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
  return p_id;
end $$;

create or replace function public.acc_archive_client(p_actor uuid, p_id uuid, p_archived boolean)
returns void language plpgsql set search_path = '' as $$
declare v_name text;
begin
  perform public.acc_assert(p_actor);
  update public.acc_clients set archived = p_archived, version = version + 1, updated_at = now() where id = p_id and archived <> p_archived returning name into v_name;
  if found then perform public.staff_log(p_actor, case when p_archived then 'client.archived' else 'client.restored' end, v_name); end if;
end $$;

-- ── Quotes, proformas and invoices ───────────────────────────────────────

-- Totals are worked out by the server (src/lib/accounts/gst.ts); the table checks they add up.
create or replace function public.acc_save_draft(p_actor uuid, p_id uuid, p_version integer, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  c_fields constant text[] := array['client_id', 'currency', 'fx_micro', 'place_of_supply', 'pay_igst', 'tax_mode', 'lines', 'gross', 'discount', 'taxable', 'cgst', 'sgst', 'igst',
    'total', 'total_inr', 'due_days', 'reference', 'notes', 'terms'];
  v_old public.acc_documents; v public.acc_documents; v_name text; v_source public.acc_documents; v_client text;
begin
  v_name := public.acc_assert(p_actor);
  if p_id is null then
    v := jsonb_populate_record(null::public.acc_documents, public.acc_pick(p_data, c_fields || array['kind', 'source_id']));
    if v.source_id is not null then
      select * into v_source from public.acc_documents where id = v.source_id for update;
      if not found or v_source.status <> 'issued' or v_source.kind = 'invoice' then raise exception 'SOURCE_NOT_ISSUED'; end if;
      if exists (select 1 from public.acc_documents where source_id = v.source_id and status <> 'cancelled') then raise exception 'ALREADY_CONVERTED'; end if;
    end if;
    insert into public.acc_documents (kind, source_id, client_id, currency, fx_micro, place_of_supply, pay_igst, tax_mode, lines, gross, discount, taxable, cgst, sgst, igst,
      total, total_inr, due_days, reference, notes, terms, created_by, created_by_name)
    values (v.kind, v.source_id, v.client_id, v.currency, v.fx_micro, v.place_of_supply, v.pay_igst, v.tax_mode, v.lines, v.gross, v.discount, v.taxable, v.cgst, v.sgst, v.igst,
      v.total, v.total_inr, v.due_days, v.reference, v.notes, v.terms, p_actor, v_name)
    returning * into v;
    select name into v_client from public.acc_clients where id = v.client_id;
    perform public.staff_log(p_actor, 'draft.created', v_client, jsonb_strip_nulls(jsonb_build_object('kind', v.kind, 'from', v_source.number)));
    return jsonb_build_object('id', v.id, 'version', v.version);
  end if;

  select * into v_old from public.acc_documents where id = p_id for update;
  if not found then raise exception 'CHANGED'; end if;
  if v_old.status <> 'draft' then raise exception 'LOCKED'; end if;
  if v_old.version is distinct from p_version then raise exception 'CHANGED'; end if;
  v := jsonb_populate_record(v_old, public.acc_pick(p_data, c_fields));
  if to_jsonb(v) = to_jsonb(v_old) then return jsonb_build_object('id', p_id, 'version', v_old.version); end if;
  update public.acc_documents set
    client_id = v.client_id, currency = v.currency, fx_micro = v.fx_micro, place_of_supply = v.place_of_supply, pay_igst = v.pay_igst, tax_mode = v.tax_mode, lines = v.lines,
    gross = v.gross, discount = v.discount, taxable = v.taxable, cgst = v.cgst, sgst = v.sgst, igst = v.igst, total = v.total, total_inr = v.total_inr,
    due_days = v.due_days, reference = v.reference, notes = v.notes, terms = v.terms, version = v_old.version + 1, updated_at = now()
  where id = p_id;
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, 'draft.changed', v_client, jsonb_build_object('kind', v.kind, 'fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
  return jsonb_build_object('id', p_id, 'version', v_old.version + 1);
end $$;

create or replace function public.acc_delete_draft(p_actor uuid, p_id uuid)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_documents; v_client text;
begin
  perform public.acc_assert(p_actor);
  select * into v from public.acc_documents where id = p_id for update;
  if not found then return; end if;
  if v.status <> 'draft' then raise exception 'LOCKED'; end if;
  delete from public.acc_documents where id = p_id;
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, 'draft.deleted', v_client, jsonb_build_object('kind', v.kind));
end $$;

-- Issue: give it the next number and today's date (India), copy the client, company
-- and bank details, and lock it. The three versions are what the server checked the
-- totals against; if any has moved on since, nothing happens.
create or replace function public.acc_issue(p_actor uuid, p_id uuid, p_version integer, p_client_version integer, p_settings_version integer)
returns text language plpgsql set search_path = '' as $$
declare
  v public.acc_documents; c public.acc_clients; s public.acc_settings; b public.acc_bank;
  v_name text; v_date date; v_fy integer; v_seq integer; v_number text;
begin
  v_name := public.acc_assert(p_actor);
  select * into v from public.acc_documents where id = p_id for update;
  if not found then raise exception 'CHANGED'; end if;
  if v.status <> 'draft' then raise exception 'LOCKED'; end if;
  select * into c from public.acc_clients where id = v.client_id for share;
  select * into s from public.acc_settings where id = 1 for share;
  select * into b from public.acc_bank where id = 1 for share;
  if v.version is distinct from p_version or c.version is distinct from p_client_version or s.version is distinct from p_settings_version then raise exception 'CHANGED'; end if;
  if s.legal_name is null or s.address is null or s.state_code is null or s.gst_registered is null or (s.gst_registered and s.gstin is null) then raise exception 'SETTINGS_INCOMPLETE'; end if;
  if (v.tax_mode = 'none') = s.gst_registered then raise exception 'CHANGED'; end if;
  if v.tax_mode in ('export_lut', 'sez_lut') and s.lut_number is null and v.kind = 'invoice' then raise exception 'LUT_MISSING'; end if;

  -- One at a time, so numbers and dates always run in the same order.
  perform pg_advisory_xact_lock(hashtext('public.acc_issue:' || v.kind));
  v_date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
  v_fy := public.acc_fy(v_date);
  insert into public.acc_counters as k (kind, fy, last) values (v.kind, v_fy, 1)
  on conflict (kind, fy) do update set last = k.last + 1 returning last into v_seq;
  v_number := public.acc_number(v.kind, s.invoice_prefix, v_date, v_seq);

  update public.acc_documents set
    status = 'issued', number = v_number, fy = v_fy, seq = v_seq, issue_date = v_date, due_date = v_date + v.due_days,
    client_snapshot = to_jsonb(c) - array['id', 'notes', 'archived', 'version', 'created_at', 'updated_at', 'due_days', 'currency'],
    company_snapshot = to_jsonb(s) - array['id', 'version', 'updated_at', 'services', 'invoice_prefix', 'default_terms', 'default_due_days'],
    bank_snapshot = case when b.account_number is null and b.upi is null then null else to_jsonb(b) - array['id', 'version', 'updated_at'] end,
    issued_at = clock_timestamp(), issued_by = p_actor, issued_by_name = v_name, version = v.version + 1, updated_at = now()
  where id = p_id;
  perform public.staff_log(p_actor, 'document.issued', v_number, jsonb_build_object('kind', v.kind, 'client', c.name));
  return v_number;
end $$;

create or replace function public.acc_cancel(p_actor uuid, p_id uuid, p_reason text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_documents; v_name text;
begin
  v_name := public.acc_assert(p_actor);
  select * into v from public.acc_documents where id = p_id for update;
  if not found or v.status <> 'issued' then raise exception 'NOT_ISSUED'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_NEEDED'; end if;
  update public.acc_documents set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor, cancelled_by_name = v_name, cancel_reason = trim(p_reason) where id = p_id;
  perform public.staff_log(p_actor, 'document.cancelled', v.number, jsonb_build_object('kind', v.kind, 'reason', trim(p_reason)));
end $$;

-- Record the saved PDF. p_status is what the PDF shows, so an "issued" copy can't be filed as the cancelled one.
create or replace function public.acc_set_pdf(p_actor uuid, p_id uuid, p_path text, p_sha256 text, p_status text default null)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_documents;
begin
  perform public.acc_assert(p_actor);
  select * into v from public.acc_documents where id = p_id for update;
  if not found or v.status = 'draft' then raise exception 'NOT_ISSUED'; end if;
  if p_status is not null and p_status <> v.status then raise exception 'CHANGED'; end if;
  if (v.status = 'issued' and v.pdf_path is not null) or (v.status = 'cancelled' and v.cancelled_pdf_path is not null) then raise exception 'PDF_EXISTS'; end if;
  if v.status = 'issued' then update public.acc_documents set pdf_path = p_path, pdf_sha256 = p_sha256 where id = p_id;
  else update public.acc_documents set cancelled_pdf_path = p_path, cancelled_pdf_sha256 = p_sha256 where id = p_id; end if;
end $$;

-- ── Emails a person sends to a client ────────────────────────────────────

create or replace function public.acc_email_start(p_actor uuid, p_request uuid, p_document uuid, p_to text, p_cc text, p_subject text, p_body text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_documents; v_name text;
begin
  v_name := public.acc_assert(p_actor);
  select * into v from public.acc_documents where id = p_document;
  if not found or v.status <> 'issued' then raise exception 'NOT_ISSUED'; end if;
  if v.pdf_path is null then raise exception 'PDF_MISSING'; end if;
  insert into public.acc_emails (id, document_id, to_email, cc_email, subject, body, sent_by, sent_by_name)
  values (p_request, p_document, p_to, p_cc, p_subject, p_body, p_actor, v_name) on conflict (id) do nothing;
  if not found then raise exception 'ALREADY_SENT'; end if;
end $$;

create or replace function public.acc_email_finish(p_actor uuid, p_request uuid, p_ok boolean, p_provider_id text, p_error text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_emails; v_number text;
begin
  update public.acc_emails set status = case when p_ok then 'sent' else 'failed' end, provider_id = p_provider_id, error = left(p_error, 500), finished_at = now()
  where id = p_request and status = 'sending' and sent_by = p_actor returning * into v;
  if not found then return; end if;
  select number into v_number from public.acc_documents where id = v.document_id;
  perform public.staff_log(p_actor, case when p_ok then 'document.emailed' else 'document.email_failed' end, v_number, jsonb_build_object('to', v.to_email));
end $$;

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
