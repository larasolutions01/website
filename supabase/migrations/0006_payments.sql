-- LARA Accounts — payments, TDS, client credit, refunds, credit notes, statements
-- and the dashboard figures.
-- Run in the Supabase SQL editor after 0005. TAKE A BACKUP FIRST.
-- Run this BEFORE deploying the code that uses it. The site that is live now keeps
-- working in between. Safe to run again. If you ever run 0005 again, run this again
-- straight after it, because 0005 puts back its own older versions of some functions.
--
-- Same access model as 0005: Row Level Security on, no policies, no grants for
-- anon/authenticated, and every function that changes something checks the role.
--
-- How money is tracked: a payment (or an issued credit note) is a source of money, and
-- acc_allocations says which invoice or refund each part of it went to. Whatever isn't
-- allocated is the client's credit. TDS is recorded beside the money, never mixed in.

-- ── Credit notes are documents too ───────────────────────────────────────

alter table public.acc_documents
  add column if not exists against_id uuid references public.acc_documents (id) on delete restrict, -- the invoice it reduces
  add column if not exists against_number text,
  add column if not exists against_date date,
  add column if not exists reason text; -- printed on the credit note

alter table public.acc_documents drop constraint if exists acc_documents_kind_check;
alter table public.acc_documents add constraint acc_documents_kind_check check (kind in ('quote', 'proforma', 'invoice', 'credit_note'));
alter table public.acc_documents drop constraint if exists acc_documents_credit;
alter table public.acc_documents add constraint acc_documents_credit check (case when kind = 'credit_note'
  then against_id is not null and against_number is not null and against_date is not null and reason is not null and char_length(reason) between 3 and 300
  else against_id is null and against_number is null and against_date is null and reason is null end);
create index if not exists acc_documents_against_idx on public.acc_documents (against_id) where against_id is not null;
create index if not exists acc_documents_issue_date_idx on public.acc_documents (issue_date) where status = 'issued';

-- ── Tables ───────────────────────────────────────────────────────────────

-- Money received from a client, or paid back to them.
create table if not exists public.acc_payments (
  id uuid primary key, -- comes from the open form, so pressing Save twice saves once
  kind text not null check (kind in ('received', 'refund')),
  status text not null default 'active' check (status in ('active', 'reversed')),
  client_id uuid not null references public.acc_clients (id) on delete restrict,
  paid_on date not null check (paid_on >= date '2020-01-01'),
  method text not null check (method in ('bank_transfer', 'upi', 'cheque', 'cash', 'card', 'other')),
  reference text check (char_length(reference) <= 100),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  amount bigint not null check (amount >= 0 and amount < 9007199254740991), -- in the currency above
  bank_inr bigint not null check (bank_inr >= 0 and bank_inr < 9007199254740991), -- rupees that reached (or left) our bank
  charge_inr bigint not null default 0 check (charge_inr >= 0 and charge_inr < 9007199254740991), -- what the bank kept
  notes text check (char_length(notes) <= 1000), -- for staff; never printed
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  reversed_at timestamptz,
  reversed_by uuid,
  reversed_by_name text,
  reverse_reason text check (char_length(reverse_reason) <= 500),
  constraint acc_payments_inr check (currency <> 'INR' or (bank_inr = amount and charge_inr = 0)),
  constraint acc_payments_refund check (kind <> 'refund' or amount > 0),
  constraint acc_payments_reversed check ((status = 'reversed') = (reversed_at is not null and reverse_reason is not null))
);
create index if not exists acc_payments_client_idx on public.acc_payments (client_id);
create index if not exists acc_payments_date_idx on public.acc_payments (paid_on desc);

-- Where each part of a payment or credit note went.
create table if not exists public.acc_allocations (
  id uuid primary key default gen_random_uuid(),
  from_payment uuid references public.acc_payments (id) on delete restrict,
  from_credit uuid references public.acc_documents (id) on delete restrict,
  to_invoice uuid references public.acc_documents (id) on delete restrict,
  to_refund uuid references public.acc_payments (id) on delete restrict,
  amount bigint not null check (amount >= 0),
  tds bigint not null default 0 check (tds >= 0), -- deducted by the client on top of the amount
  applied boolean not null default false, -- true when a person used the client's credit, so it can be taken off again
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text,
  undone_at timestamptz,
  undone_by uuid,
  constraint acc_allocations_from check (num_nonnulls(from_payment, from_credit) = 1),
  constraint acc_allocations_to check (num_nonnulls(to_invoice, to_refund) = 1),
  constraint acc_allocations_some check (amount + tds > 0),
  constraint acc_allocations_tds check (tds = 0 or (from_payment is not null and to_invoice is not null and not applied))
);
create index if not exists acc_allocations_from_payment_idx on public.acc_allocations (from_payment) where from_payment is not null;
create index if not exists acc_allocations_from_credit_idx on public.acc_allocations (from_credit) where from_credit is not null;
create index if not exists acc_allocations_to_invoice_idx on public.acc_allocations (to_invoice) where to_invoice is not null;
create index if not exists acc_allocations_to_refund_idx on public.acc_allocations (to_refund) where to_refund is not null;

-- Statements of account as they were saved to send. The figures always come from acc_statement.
create table if not exists public.acc_statements (
  id uuid primary key,
  client_id uuid not null references public.acc_clients (id) on delete restrict,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  from_date date not null,
  to_date date not null check (to_date >= from_date),
  closing bigint not null,
  path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by uuid,
  created_by_name text
);
create index if not exists acc_statements_client_idx on public.acc_statements (client_id);

alter table public.acc_emails alter column document_id drop not null;
alter table public.acc_emails add column if not exists statement_id uuid references public.acc_statements (id) on delete restrict;
alter table public.acc_emails drop constraint if exists acc_emails_what;
alter table public.acc_emails add constraint acc_emails_what check (num_nonnulls(document_id, statement_id) = 1);
create index if not exists acc_emails_statement_idx on public.acc_emails (statement_id) where statement_id is not null;

alter table public.acc_payments enable row level security;
alter table public.acc_allocations enable row level security;
alter table public.acc_statements enable row level security;
-- Intentionally no policies, and nothing here can be deleted.
revoke all on public.acc_payments, public.acc_allocations, public.acc_statements from public, anon, authenticated, service_role;
grant select, insert, update on public.acc_payments, public.acc_allocations to service_role;
grant select, insert on public.acc_statements to service_role;

-- ── A saved payment never changes, whoever asks ──────────────────────────

create or replace function public.acc_payments_locked() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_may constant text[] := case tg_table_name when 'acc_payments' then array['status', 'reversed_at', 'reversed_by', 'reversed_by_name', 'reverse_reason'] else array['undone_at', 'undone_by'] end;
  v_open boolean;
begin
  if tg_op <> 'UPDATE' then raise exception 'LOCKED'; end if;
  -- Allowed once: reverse the payment, or undo where a part of it went.
  v_open := case tg_table_name when 'acc_payments' then to_jsonb(old) ->> 'status' = 'active' and to_jsonb(new) ->> 'status' = 'reversed' else to_jsonb(old) ->> 'undone_at' is null end;
  if not v_open or to_jsonb(new) - v_may <> to_jsonb(old) - v_may then raise exception 'LOCKED'; end if;
  return new;
end $$;

drop trigger if exists acc_payments_lock on public.acc_payments;
create trigger acc_payments_lock before update or delete on public.acc_payments for each row execute function public.acc_payments_locked();
drop trigger if exists acc_payments_no_truncate on public.acc_payments;
create trigger acc_payments_no_truncate before truncate on public.acc_payments for each statement execute function public.acc_payments_locked();
drop trigger if exists acc_allocations_lock on public.acc_allocations;
create trigger acc_allocations_lock before update or delete on public.acc_allocations for each row execute function public.acc_payments_locked();
drop trigger if exists acc_allocations_no_truncate on public.acc_allocations;
create trigger acc_allocations_no_truncate before truncate on public.acc_allocations for each statement execute function public.acc_payments_locked();

-- ── Balances, worked out in one place ────────────────────────────────────

-- To rupees at a rate in millionths, halves rounded up (the same as src/lib/accounts/money.ts).
create or replace function public.acc_inr(p_amount bigint, p_fx_micro bigint)
returns bigint language sql immutable set search_path = '' as $$
  select floor((p_amount::numeric * p_fx_micro * 2 + 1000000) / 2000000)::bigint;
$$;

-- What a document's status is on a given day.
create or replace function public.acc_state(p_kind text, p_status text, p_due date, p_total bigint, p_credited bigint, p_balance bigint, p_today date)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_status <> 'issued' then p_status
    when p_kind = 'invoice' and p_balance = 0 then case when p_credited = p_total then 'credited' else 'paid' end
    when p_kind = 'invoice' and p_due < p_today then 'overdue'
    when p_kind = 'invoice' and p_balance < p_total then 'part_paid'
    when p_kind in ('quote', 'proforma') and p_due < p_today then 'expired'
    else 'issued' end;
$$;

-- Every document with what has been settled, and its status today (India).
create or replace view public.acc_document_rows with (security_invoker = true) as
select d.id, d.kind, d.status, d.number, d.fy, d.issue_date, d.due_date, d.created_at, d.client_id, d.currency, d.fx_micro, public.acc_inr(d.cgst + d.sgst + d.igst, d.fx_micro) as gst_inr, d.total, d.total_inr,
  d.against_id, d.against_number, coalesce(d.client_snapshot ->> 'name', c.name) as name,
  s.received, s.tds, s.credited, b.balance, public.acc_inr(b.balance, d.fx_micro) as balance_inr,
  public.acc_state(d.kind, d.status, d.due_date, d.total, s.credited, b.balance, (now() at time zone 'Asia/Kolkata')::date) as state
from public.acc_documents d
join public.acc_clients c on c.id = d.client_id
cross join lateral (
  select coalesce(sum(a.amount) filter (where a.from_payment is not null), 0)::bigint as received, coalesce(sum(a.tds), 0)::bigint as tds, coalesce(sum(a.amount) filter (where a.from_credit is not null), 0)::bigint as credited
  from public.acc_allocations a where a.to_invoice = d.id and a.undone_at is null
) s
cross join lateral (select case when d.kind = 'invoice' and d.status = 'issued' then d.total - s.received - s.tds - s.credited else 0 end as balance) b;

-- Money we hold for clients: parts of payments and credit notes that haven't gone anywhere yet.
create or replace view public.acc_credits with (security_invoker = true) as
select x.*, case when x.currency = 'INR' then x.unused else floor(x.unused::numeric * x.value_inr / x.amount)::bigint end as unused_inr
from (
  select p.client_id, p.currency, p.id as payment_id, null::uuid as credit_id, p.paid_on as on_date, p.created_at, p.amount, p.bank_inr + p.charge_inr as value_inr,
    p.amount - coalesce((select sum(a.amount) from public.acc_allocations a where a.from_payment = p.id and a.undone_at is null), 0)::bigint as unused
  from public.acc_payments p where p.kind = 'received' and p.status = 'active'
  union all
  select d.client_id, d.currency, null, d.id, d.issue_date, d.created_at, d.total, d.total_inr,
    d.total - coalesce((select sum(a.amount) from public.acc_allocations a where a.from_credit = d.id and a.undone_at is null), 0)::bigint
  from public.acc_documents d where d.kind = 'credit_note' and d.status = 'issued'
) x where x.unused > 0;

create or replace view public.acc_payment_rows with (security_invoker = true) as
select p.*, c.name, s.tds, case when p.kind = 'received' and p.status = 'active' then p.amount - s.used else 0 end as unused, s.invoices
from public.acc_payments p
join public.acc_clients c on c.id = p.client_id
cross join lateral (
  select coalesce(sum(a.amount), 0)::bigint as used, coalesce(sum(a.tds), 0)::bigint as tds, string_agg(d.number, ', ' order by d.number) as invoices
  from public.acc_allocations a left join public.acc_documents d on d.id = a.to_invoice
  where a.from_payment = p.id and a.undone_at is null
) s;

revoke all on public.acc_document_rows, public.acc_credits, public.acc_payment_rows from public, anon, authenticated, service_role;
grant select on public.acc_document_rows, public.acc_credits, public.acc_payment_rows to service_role;

-- ── Small helpers ────────────────────────────────────────────────────────

-- Everything that moves one client's money takes turns, so two people can't use the same money twice.
create or replace function public.acc_client_turn(p_client uuid)
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('public.acc_client:' || p_client::text, 0));
$$;

create or replace function public.acc_number(p_kind text, p_prefix text, p_date date, p_seq integer)
returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'quote' then 'Q-' when 'proforma' then 'PI-' when 'credit_note' then 'CN-' else coalesce(p_prefix, '') end
    || to_char(p_date, 'YYYYMMDD') || '-' || case when p_seq < 1000 then lpad(p_seq::text, 3, '0') else p_seq::text end;
$$;

-- Move some of a client's credit, oldest first, to an invoice or a refund.
create or replace function public.acc_spend_credit(p_actor uuid, p_name text, p_client uuid, p_currency text, p_amount bigint, p_invoice uuid, p_refund uuid)
returns void language plpgsql set search_path = '' as $$
declare v_left bigint := p_amount; v_take bigint; r record;
begin
  for r in select payment_id, credit_id, unused from public.acc_credits where client_id = p_client and currency = p_currency order by on_date, created_at, coalesce(payment_id, credit_id) loop
    exit when v_left = 0;
    v_take := least(v_left, r.unused);
    insert into public.acc_allocations (from_payment, from_credit, to_invoice, to_refund, amount, applied, created_by, created_by_name)
    values (r.payment_id, r.credit_id, p_invoice, p_refund, v_take, p_invoice is not null, p_actor, p_name);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then raise exception 'NO_CREDIT'; end if;
end $$;

-- ── Payments, credit and refunds ─────────────────────────────────────────

create or replace function public.acc_add_payment(p_actor uuid, p_name text, p_id uuid, p_kind text, p_data jsonb)
returns public.acc_payments language plpgsql set search_path = '' as $$
declare v public.acc_payments;
begin
  v := jsonb_populate_record(null::public.acc_payments, public.acc_pick(p_data, array['client_id', 'paid_on', 'method', 'reference', 'currency', 'amount', 'bank_inr', 'charge_inr', 'notes']));
  if v.paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'FUTURE_DATE'; end if;
  insert into public.acc_payments (id, kind, client_id, paid_on, method, reference, currency, amount, bank_inr, charge_inr, notes, created_by, created_by_name)
  values (p_id, p_kind, v.client_id, v.paid_on, v.method, v.reference, v.currency, v.amount, v.bank_inr, coalesce(v.charge_inr, 0), v.notes, p_actor, p_name)
  on conflict (id) do nothing returning * into v;
  if not found then raise exception 'ALREADY_SAVED'; end if;
  return v;
end $$;

-- p_data.lines: which invoices it settles, as [{invoice, amount, tds}]. Anything left over becomes the client's credit.
create or replace function public.acc_save_payment(p_actor uuid, p_id uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_payments; v_name text; v_client text; v_numbers text; r record; d public.acc_document_rows; v_lines jsonb := coalesce(p_data -> 'lines', '[]'::jsonb);
begin
  v_name := public.acc_assert(p_actor);
  perform public.acc_client_turn((p_data ->> 'client_id')::uuid);
  v := public.acc_add_payment(p_actor, v_name, p_id, 'received', p_data);
  if (select count(*) <> count(distinct l ->> 'invoice') from jsonb_array_elements(v_lines) l) then raise exception 'SAME_INVOICE'; end if;
  if (select coalesce(sum((l ->> 'amount')::bigint), 0) > v.amount from jsonb_array_elements(v_lines) l) then raise exception 'SPLIT_TOO_MUCH'; end if;
  if v.amount = 0 and jsonb_array_length(v_lines) = 0 then raise exception 'EMPTY_PAYMENT'; end if;
  for r in select (l ->> 'invoice')::uuid as invoice, (l ->> 'amount')::bigint as amount, coalesce((l ->> 'tds')::bigint, 0) as tds from jsonb_array_elements(v_lines) l loop
    select * into d from public.acc_document_rows where id = r.invoice;
    if not found or d.kind <> 'invoice' or d.status <> 'issued' or d.client_id <> v.client_id or d.currency <> v.currency then raise exception 'NOT_THEIR_INVOICE'; end if;
    if r.tds > 0 and v.currency <> 'INR' then raise exception 'TDS_NOT_INR'; end if;
    if r.amount + r.tds > d.balance then raise exception 'TOO_MUCH'; end if;
    insert into public.acc_allocations (from_payment, to_invoice, amount, tds, created_by, created_by_name) values (v.id, r.invoice, r.amount, r.tds, p_actor, v_name);
    v_numbers := concat_ws(', ', v_numbers, d.number);
  end loop;
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, 'payment.recorded', v_client, jsonb_strip_nulls(jsonb_build_object('amount', v.amount, 'currency', v.currency, 'invoices', v_numbers,
    'tds', (select nullif(sum(tds), 0) from public.acc_allocations where from_payment = v.id))));
end $$;

create or replace function public.acc_save_refund(p_actor uuid, p_id uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_payments; v_name text; v_client text;
begin
  v_name := public.acc_assert(p_actor);
  perform public.acc_client_turn((p_data ->> 'client_id')::uuid);
  v := public.acc_add_payment(p_actor, v_name, p_id, 'refund', p_data);
  perform public.acc_spend_credit(p_actor, v_name, v.client_id, v.currency, v.amount, null, v.id);
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, 'refund.recorded', v_client, jsonb_build_object('amount', v.amount, 'currency', v.currency));
end $$;

-- Take a payment or refund back out of every figure. The record and the reason stay.
create or replace function public.acc_reverse_payment(p_actor uuid, p_id uuid, p_reason text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_payments; v_name text; v_client text;
begin
  v_name := public.acc_assert(p_actor);
  select * into v from public.acc_payments where id = p_id;
  if not found then raise exception 'NO_PAYMENT'; end if;
  perform public.acc_client_turn(v.client_id);
  select * into v from public.acc_payments where id = p_id for update;
  if v.status <> 'active' then raise exception 'ALREADY_REVERSED'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_NEEDED'; end if;
  if exists (select 1 from public.acc_allocations where from_payment = p_id and to_refund is not null and undone_at is null) then raise exception 'REFUNDED'; end if;
  update public.acc_allocations set undone_at = now(), undone_by = p_actor where (from_payment = p_id or to_refund = p_id) and undone_at is null;
  update public.acc_payments set status = 'reversed', reversed_at = now(), reversed_by = p_actor, reversed_by_name = v_name, reverse_reason = trim(p_reason) where id = p_id;
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, case v.kind when 'refund' then 'refund.reversed' else 'payment.reversed' end, v_client, jsonb_build_object('amount', v.amount, 'currency', v.currency, 'reason', trim(p_reason)));
end $$;

create or replace function public.acc_use_credit(p_actor uuid, p_invoice uuid, p_amount bigint)
returns void language plpgsql set search_path = '' as $$
declare v_name text; v_client text; d public.acc_document_rows;
begin
  v_name := public.acc_assert(p_actor);
  perform public.acc_client_turn((select client_id from public.acc_documents where id = p_invoice));
  select * into d from public.acc_document_rows where id = p_invoice;
  if not found or d.kind <> 'invoice' or d.status <> 'issued' then raise exception 'NOT_ISSUED'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > d.balance then raise exception 'TOO_MUCH'; end if;
  perform public.acc_spend_credit(p_actor, v_name, d.client_id, d.currency, p_amount, p_invoice, null);
  select name into v_client from public.acc_clients where id = d.client_id;
  perform public.staff_log(p_actor, 'credit.used', v_client, jsonb_build_object('amount', p_amount, 'currency', d.currency, 'invoices', d.number));
end $$;

-- Take used credit off an invoice again. It goes back to the client's credit.
create or replace function public.acc_remove_credit(p_actor uuid, p_id uuid)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_allocations; d public.acc_documents; v_client text;
begin
  perform public.acc_assert(p_actor);
  select * into v from public.acc_allocations where id = p_id;
  if not found or not v.applied then raise exception 'NOT_CREDIT'; end if;
  select * into d from public.acc_documents where id = v.to_invoice;
  perform public.acc_client_turn(d.client_id);
  update public.acc_allocations set undone_at = now(), undone_by = p_actor where id = p_id and undone_at is null;
  if not found then return; end if;
  select name into v_client from public.acc_clients where id = d.client_id;
  perform public.staff_log(p_actor, 'credit.removed', v_client, jsonb_build_object('amount', v.amount, 'currency', d.currency, 'invoices', d.number));
end $$;

-- ── Drafts, issuing and cancelling, now with credit notes ────────────────

create or replace function public.acc_save_draft(p_actor uuid, p_id uuid, p_version integer, p_data jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  c_fields constant text[] := array['client_id', 'currency', 'fx_micro', 'place_of_supply', 'pay_igst', 'tax_mode', 'lines', 'gross', 'discount', 'taxable', 'cgst', 'sgst', 'igst',
    'total', 'total_inr', 'due_days', 'reference', 'notes', 'terms', 'reason'];
  v_old public.acc_documents; v public.acc_documents; v_name text; v_source public.acc_documents; v_client text; v_inv public.acc_documents;
begin
  v_name := public.acc_assert(p_actor);
  if p_id is null then
    v := jsonb_populate_record(null::public.acc_documents, public.acc_pick(p_data, c_fields || array['kind', 'source_id', 'against_id']));
    if v.source_id is not null then
      select * into v_source from public.acc_documents where id = v.source_id for update;
      if not found or v_source.status <> 'issued' or v_source.kind not in ('quote', 'proforma') then raise exception 'SOURCE_NOT_ISSUED'; end if;
      if exists (select 1 from public.acc_documents where source_id = v.source_id and status <> 'cancelled') then raise exception 'ALREADY_CONVERTED'; end if;
    end if;
  else
    select * into v_old from public.acc_documents where id = p_id for update;
    if not found then raise exception 'CHANGED'; end if;
    if v_old.status <> 'draft' then raise exception 'LOCKED'; end if;
    if v_old.version is distinct from p_version then raise exception 'CHANGED'; end if;
    v := jsonb_populate_record(v_old, public.acc_pick(p_data, c_fields));
    if to_jsonb(v) = to_jsonb(v_old) then return jsonb_build_object('id', p_id, 'version', v_old.version); end if;
  end if;

  -- A credit note follows its invoice: same client, currency, rate and GST.
  if v.kind = 'credit_note' then
    select * into v_inv from public.acc_documents where id = v.against_id;
    if not found or v_inv.kind <> 'invoice' or v_inv.status <> 'issued' then raise exception 'INVOICE_NOT_ISSUED'; end if;
    if (v.client_id, v.currency, v.fx_micro, v.pay_igst, v.tax_mode) <> (v_inv.client_id, v_inv.currency, v_inv.fx_micro, v_inv.pay_igst, v_inv.tax_mode)
      or v.place_of_supply is distinct from v_inv.place_of_supply then raise exception 'CHANGED'; end if;
    v.against_number := v_inv.number;
    v.against_date := v_inv.issue_date;
  end if;

  if p_id is null then
    insert into public.acc_documents (kind, source_id, against_id, against_number, against_date, reason, client_id, currency, fx_micro, place_of_supply, pay_igst, tax_mode, lines, gross, discount, taxable, cgst, sgst, igst,
      total, total_inr, due_days, reference, notes, terms, created_by, created_by_name)
    values (v.kind, v.source_id, v.against_id, v.against_number, v.against_date, v.reason, v.client_id, v.currency, v.fx_micro, v.place_of_supply, v.pay_igst, v.tax_mode, v.lines, v.gross, v.discount, v.taxable, v.cgst, v.sgst, v.igst,
      v.total, v.total_inr, v.due_days, v.reference, v.notes, v.terms, p_actor, v_name)
    returning * into v;
    select name into v_client from public.acc_clients where id = v.client_id;
    perform public.staff_log(p_actor, 'draft.created', v_client, jsonb_strip_nulls(jsonb_build_object('kind', v.kind, 'from', coalesce(v_source.number, v.against_number))));
    return jsonb_build_object('id', v.id, 'version', v.version);
  end if;

  update public.acc_documents set
    client_id = v.client_id, currency = v.currency, fx_micro = v.fx_micro, place_of_supply = v.place_of_supply, pay_igst = v.pay_igst, tax_mode = v.tax_mode, lines = v.lines,
    gross = v.gross, discount = v.discount, taxable = v.taxable, cgst = v.cgst, sgst = v.sgst, igst = v.igst, total = v.total, total_inr = v.total_inr,
    due_days = v.due_days, reference = v.reference, notes = v.notes, terms = v.terms, reason = v.reason, version = v_old.version + 1, updated_at = now()
  where id = p_id;
  select name into v_client from public.acc_clients where id = v.client_id;
  perform public.staff_log(p_actor, 'draft.changed', v_client, jsonb_build_object('kind', v.kind, 'fields', public.acc_changed(to_jsonb(v_old), to_jsonb(v))));
  return jsonb_build_object('id', p_id, 'version', v_old.version + 1);
end $$;

create or replace function public.acc_issue(p_actor uuid, p_id uuid, p_version integer, p_client_version integer, p_settings_version integer)
returns text language plpgsql set search_path = '' as $$
declare
  v public.acc_documents; c public.acc_clients; s public.acc_settings; b public.acc_bank; v_inv public.acc_documents;
  v_name text; v_date date; v_fy integer; v_seq integer; v_number text; v_credit boolean; v_apply bigint;
begin
  v_name := public.acc_assert(p_actor);
  -- The client's turn comes before any row lock, here and in acc_cancel, so nothing can wait in a circle.
  perform public.acc_client_turn((select client_id from public.acc_documents where id = p_id));
  select * into v from public.acc_documents where id = p_id for update;
  if not found then raise exception 'CHANGED'; end if;
  if v.status <> 'draft' then raise exception 'LOCKED'; end if;
  v_credit := v.kind = 'credit_note';
  select * into c from public.acc_clients where id = v.client_id for share;
  select * into s from public.acc_settings where id = 1 for share;
  select * into b from public.acc_bank where id = 1 for share;
  if v.version is distinct from p_version or c.version is distinct from p_client_version or s.version is distinct from p_settings_version then raise exception 'CHANGED'; end if;
  if s.legal_name is null or s.address is null or s.state_code is null or s.gst_registered is null or (s.gst_registered and s.gstin is null) then raise exception 'SETTINGS_INCOMPLETE'; end if;
  if v_credit then
    select * into v_inv from public.acc_documents where id = v.against_id;
    if v_inv.status <> 'issued' then raise exception 'INVOICE_NOT_ISSUED'; end if;
    if v.tax_mode <> 'none' and s.gstin is null then raise exception 'SETTINGS_INCOMPLETE'; end if;
    -- With what is already credited, no line may go past the invoice's own line, before GST or in any tax.
    if exists (
      select 1 from (
        select (l ->> 'of')::integer as n, sum((l ->> 'taxable')::bigint) as taxable, sum((l ->> 'cgst')::bigint) as cgst, sum((l ->> 'igst')::bigint) as igst
        from (select v.lines as lines union all select d.lines from public.acc_documents d where d.against_id = v.against_id and d.status = 'issued') x, jsonb_array_elements(x.lines) l
        group by 1
      ) u left join jsonb_array_elements(v_inv.lines) with ordinality i(l, ord) on i.ord = u.n + 1
      where i.l is null or u.taxable > (i.l ->> 'taxable')::bigint or u.cgst > (i.l ->> 'cgst')::bigint or u.igst > (i.l ->> 'igst')::bigint
    ) then raise exception 'CREDIT_TOO_MUCH'; end if;
  else
    if (v.tax_mode = 'none') = s.gst_registered then raise exception 'CHANGED'; end if;
    if v.tax_mode in ('export_lut', 'sez_lut') and s.lut_number is null and v.kind = 'invoice' then raise exception 'LUT_MISSING'; end if;
  end if;

  -- One at a time, so numbers and dates always run in the same order.
  perform pg_advisory_xact_lock(hashtext('public.acc_issue:' || v.kind));
  v_date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
  v_fy := public.acc_fy(v_date);
  insert into public.acc_counters as k (kind, fy, last) values (v.kind, v_fy, 1)
  on conflict (kind, fy) do update set last = k.last + 1 returning last into v_seq;
  v_number := public.acc_number(v.kind, s.invoice_prefix, v_date, v_seq);

  update public.acc_documents set
    status = 'issued', number = v_number, fy = v_fy, seq = v_seq, issue_date = v_date, due_date = v_date + v.due_days,
    -- A credit note names the buyer exactly as the invoice did.
    client_snapshot = case when v_credit then v_inv.client_snapshot else to_jsonb(c) - array['id', 'notes', 'archived', 'version', 'created_at', 'updated_at', 'due_days', 'currency'] end,
    company_snapshot = to_jsonb(s) - array['id', 'version', 'updated_at', 'services', 'invoice_prefix', 'default_terms', 'default_due_days'],
    bank_snapshot = case when v_credit or (b.account_number is null and b.upi is null) then null else to_jsonb(b) - array['id', 'version', 'updated_at'] end,
    issued_at = clock_timestamp(), issued_by = p_actor, issued_by_name = v_name, version = v.version + 1, updated_at = now()
  where id = p_id;
  if v_credit then
    -- It settles its own invoice first. If that is already paid, the rest is the client's credit.
    select least(v.total, balance) into v_apply from public.acc_document_rows where id = v.against_id;
    if v_apply > 0 then
      insert into public.acc_allocations (from_credit, to_invoice, amount, created_by, created_by_name) values (p_id, v.against_id, v_apply, p_actor, v_name);
    end if;
  end if;
  perform public.staff_log(p_actor, 'document.issued', v_number, jsonb_build_object('kind', v.kind, 'client', c.name));
  return v_number;
end $$;

create or replace function public.acc_cancel(p_actor uuid, p_id uuid, p_reason text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_documents; v_name text;
begin
  v_name := public.acc_assert(p_actor);
  perform public.acc_client_turn((select client_id from public.acc_documents where id = p_id));
  select * into v from public.acc_documents where id = p_id for update;
  if not found or v.status <> 'issued' then raise exception 'NOT_ISSUED'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'REASON_NEEDED'; end if;
  if exists (select 1 from public.acc_allocations where to_invoice = p_id and undone_at is null) or exists (select 1 from public.acc_documents where against_id = p_id and status = 'issued') then raise exception 'HAS_PAYMENTS'; end if;
  if exists (select 1 from public.acc_allocations where from_credit = p_id and to_refund is not null and undone_at is null) then raise exception 'REFUNDED'; end if;
  update public.acc_allocations set undone_at = now(), undone_by = p_actor where from_credit = p_id and undone_at is null;
  update public.acc_documents set status = 'cancelled', cancelled_at = now(), cancelled_by = p_actor, cancelled_by_name = v_name, cancel_reason = trim(p_reason) where id = p_id;
  perform public.staff_log(p_actor, 'document.cancelled', v.number, jsonb_build_object('kind', v.kind, 'reason', trim(p_reason)));
end $$;

-- ── Statements ───────────────────────────────────────────────────────────

-- One client's account in one currency: opening balance, what happened, closing balance.
-- Positive means the client owes us. Cancelled documents and reversed payments are left out.
create or replace function public.acc_statement(p_client uuid, p_currency text, p_from date, p_to date)
returns jsonb language sql stable set search_path = '' as $$
  with entries as (
    select d.issue_date as on_date, case d.kind when 'invoice' then 1 else 2 end as sort, d.created_at, d.kind as type, d.id, d.number as ref, null::text as method, case d.kind when 'invoice' then d.total else 0 end as debit, case d.kind when 'invoice' then 0 else d.total end as credit
    from public.acc_documents d where d.client_id = p_client and d.currency = p_currency and d.status = 'issued' and d.kind in ('invoice', 'credit_note') and d.issue_date <= p_to
    union all
    select p.paid_on, case p.kind when 'received' then 3 else 5 end, p.created_at, case p.kind when 'received' then 'payment' else 'refund' end, p.id, p.reference, p.method, case p.kind when 'refund' then p.amount else 0 end, case p.kind when 'received' then p.amount else 0 end
    from public.acc_payments p where p.client_id = p_client and p.currency = p_currency and p.status = 'active' and p.amount > 0 and p.paid_on <= p_to
    union all
    select p.paid_on, 4, p.created_at, 'tds', p.id, p.invoices, p.method, 0, p.tds
    from public.acc_payment_rows p where p.client_id = p_client and p.currency = p_currency and p.status = 'active' and p.tds > 0 and p.paid_on <= p_to
  ), running as (
    select *, sum(debit - credit) over (order by on_date, sort, created_at, id rows unbounded preceding) as balance from entries
  )
  select jsonb_build_object(
    'opening', coalesce((select sum(debit - credit) from entries where on_date < p_from), 0),
    'closing', coalesce((select sum(debit - credit) from entries), 0),
    'debit', coalesce((select sum(debit) from entries where on_date >= p_from), 0),
    'credit', coalesce((select sum(credit) from entries where on_date >= p_from), 0),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('on', on_date, 'type', type, 'id', id, 'ref', ref, 'method', method, 'debit', debit, 'credit', credit, 'balance', balance) order by on_date, sort, created_at, id)
      from running where on_date >= p_from), '[]'::jsonb));
$$;

create or replace function public.acc_save_statement(p_actor uuid, p_id uuid, p_data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_statements; v_name text;
begin
  v_name := public.acc_assert(p_actor);
  v := jsonb_populate_record(null::public.acc_statements, public.acc_pick(p_data, array['client_id', 'currency', 'from_date', 'to_date', 'closing', 'path', 'sha256']));
  insert into public.acc_statements (id, client_id, currency, from_date, to_date, closing, path, sha256, created_by, created_by_name)
  values (p_id, v.client_id, v.currency, v.from_date, v.to_date, v.closing, v.path, v.sha256, p_actor, v_name);
end $$;

-- p_document is the id of an issued document, or of a saved statement.
create or replace function public.acc_email_start(p_actor uuid, p_request uuid, p_document uuid, p_to text, p_cc text, p_subject text, p_body text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_documents; v_name text; v_statement boolean;
begin
  v_name := public.acc_assert(p_actor);
  v_statement := exists (select 1 from public.acc_statements where id = p_document);
  if not v_statement then
    select * into v from public.acc_documents where id = p_document;
    if not found or v.status <> 'issued' then raise exception 'NOT_ISSUED'; end if;
    if v.pdf_path is null then raise exception 'PDF_MISSING'; end if;
  end if;
  insert into public.acc_emails (id, document_id, statement_id, to_email, cc_email, subject, body, sent_by, sent_by_name)
  values (p_request, case when not v_statement then p_document end, case when v_statement then p_document end, p_to, p_cc, p_subject, p_body, p_actor, v_name) on conflict (id) do nothing;
  if not found then raise exception 'ALREADY_SENT'; end if;
end $$;

create or replace function public.acc_email_finish(p_actor uuid, p_request uuid, p_ok boolean, p_provider_id text, p_error text)
returns void language plpgsql set search_path = '' as $$
declare v public.acc_emails; v_what text;
begin
  update public.acc_emails set status = case when p_ok then 'sent' else 'failed' end, provider_id = p_provider_id, error = left(p_error, 500), finished_at = now()
  where id = p_request and status = 'sending' and sent_by = p_actor returning * into v;
  if not found then return; end if;
  if v.document_id is not null then select number into v_what from public.acc_documents where id = v.document_id;
  else select 'the statement for ' || c.name into v_what from public.acc_statements s join public.acc_clients c on c.id = s.client_id where s.id = v.statement_id; end if;
  perform public.staff_log(p_actor, case when p_ok then 'document.emailed' else 'document.email_failed' end, v_what, jsonb_build_object('to', v.to_email));
end $$;

-- ── Dashboard ────────────────────────────────────────────────────────────

-- All in rupees. Invoiced, GST, received, TDS and refunds are for the period; what is owed is always as of today.
create or replace function public.acc_summary(p_from date, p_to date)
returns jsonb language sql stable set search_path = '' as $$
  with docs as (
    select case kind when 'credit_note' then -1 else 1 end as sign, total_inr, gst_inr
    from public.acc_document_rows where status = 'issued' and kind in ('invoice', 'credit_note') and issue_date between p_from and p_to
  ), pays as (
    select kind, paid_on, bank_inr, tds from public.acc_payment_rows where status = 'active'
  ), owed as (
    select client_id, balance_inr, state from public.acc_document_rows where kind = 'invoice' and balance > 0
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
    'outstanding', coalesce((select sum(balance_inr) from owed), 0),
    'outstanding_count', (select count(*) from owed),
    'overdue', coalesce((select sum(balance_inr) from owed where state = 'overdue'), 0),
    'overdue_count', (select count(*) from owed where state = 'overdue'),
    'client_credit', coalesce((select sum(unused_inr) from public.acc_credits), 0),
    'months', (
      select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
        'in', coalesce((select sum(bank_inr) from pays where kind = 'received' and paid_on >= m and paid_on < m + interval '1 month'), 0),
        'out', coalesce((select sum(bank_inr) from pays where kind = 'refund' and paid_on >= m and paid_on < m + interval '1 month'), 0)) order by m)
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
