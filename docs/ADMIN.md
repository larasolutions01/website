# LARA Admin — insights and lead management

Private area at **`/admin`**, with its own look: navy top bar, no website header
or footer, never indexed, never measured by analytics. Each person signs in with
their own email, password and authenticator code (§1). The old shared password
still opens Insights, Leads and Members until you retire it.

| Page | What it's for |
|---|---|
| **Insights** (`/admin`) | Dashboard of measurable results for 7 / 30 / 90 days or all time: leads, conversions, sources, Google Ads, LARA AI usage, AI cost |
| **Leads** (`/admin/leads`) | Every enquiry and sign-up, with filters, each lead's source, pipeline stage, and CSV export |
| **Members** (`/admin/members`) | Every LARA AI member: name, email, phone, business, sign-up method, newsletter opt-in, last sign-in, tool use, first source and lead stage — searchable, filterable, CSV export |
| **Accounts** (`/admin/accounts`) | Clients, quotes, proforma invoices, invoices, payments, credit notes, statements, PDFs and company settings (§8). Expenses and reports come in stage 4 |
| **Staff** (`/admin/staff`) | Owners only: invite, change role, reset an authenticator, remove |
| **Activity** (`/admin/activity`) | Owners only: who did what and when. Can't be edited |
| Content | Opens the content manager (`/cms`) |
| Tools ↗ | Google Analytics, Search Console, Google Ads, and your Supabase project |

Everything comes from **your own data** (Supabase). Website traffic (visitors,
pages, search terms) stays in Google Analytics and Search Console, linked from
the dashboard.

---

## 1. Staff logins

| Role | Opens |
|---|---|
| **Owner** | Everything, including staff logins and bank details |
| **Admin** | Insights, Leads, Members, the Content link. No Accounts |
| **Accounts** | The Accounts area only |
| **Viewer** | Reads and exports Accounts, changes nothing (for your CA) |

- Signing in takes an email, a password (12+ characters) and a 6-digit authenticator code. A session lasts 8 hours.
- An AI Lab account is **not** a staff login, even with the same email. Access needs a row in `staff_members`, checked in the database on every page, action and export.
- The old shared password never opens Accounts, Staff or Activity.

### First set-up (once, in this order)

1. **Take a backup.** Supabase → Database → Backups. On the free plan there are none to restore, so export your tables first.
2. **Run `supabase/migrations/0004_staff.sql`** in the Supabase SQL Editor. It only adds new tables and functions.
3. **Then deploy the code.** Staff sign-in fails if the code goes live before step 2; the old password keeps working either way.
4. **Create your owner login.** In the SQL Editor, run this with your own details, and open the link it returns:
   ```sql
   select public.staff_first_owner_link('you@example.com', 'Your Name');
   ```
   It works only while there is no owner. The link works once, for 48 hours.
5. **Change `ADMIN_PASSWORD`** to something only owners know before inviting anyone with the Accounts or Viewer role. Otherwise someone who knows it can still open Leads and Members.
6. **Invite the others** from Staff. Copy the link and send it to them yourself; the site doesn't email it.

### Day to day

- **Remove** ends access on the person's next click. Their login still exists for the AI Lab, but opens nothing here.
- **Reset authenticator** is for a new or lost phone. The person is signed out and needs the new link.
- There is always at least one owner; the database refuses to remove or demote the last one.
- Someone with a staff login can't use "Delete my account" in the AI Lab until an owner removes them.

### Someone forgot their password

They press **Forgot your password?** on the sign-in page. A link is emailed to them, and it works once, for about an hour. They choose a new password and enter the 6-digit code from their authenticator app. That signs them out everywhere else, and the activity log records it.

- It needs `RESEND_API_KEY` and `EMAIL_FROM` on the server, with your domain verified in Resend.
- The email alone is never enough: without the authenticator code, nothing changes.
- The AI Lab's own "Forgot password" can't change a staff password, because Supabase asks for the authenticator code first.
- **If email isn't working**, someone with access to the Supabase project runs this in the SQL Editor, then deletes the query because it contains the password:
  ```sql
  update auth.users set encrypted_password = extensions.crypt('PUT-NEW-PASSWORD-HERE', extensions.gen_salt('bf', 10)), updated_at = now()
  where email = 'you@example.com' returning email;
  ```

### An owner lost their phone

Another owner can press **Reset authenticator**. With no other owner, someone with access to the Supabase project runs this, and opens the link:
```sql
select public.staff_owner_recovery_link('you@example.com');
```
**Anyone who can use the Supabase SQL Editor can do this, and could switch off the activity log's protection.** Keep Supabase project access to owners, with two-step sign-in on that account.

### Retiring the old shared password

Once every owner has signed in with their own login, remove `ADMIN_PASSWORD` from the server settings and redeploy. The option disappears from the sign-in page.

### Testing the staff logins

`npx vitest run` checks access with a stand-in for Supabase. `tests/staff-db.test.ts` and `tests/staff-live.test.ts` also run against a real one **on your own computer**, when these are set: `TEST_SUPABASE_URL`, `TEST_SUPABASE_SERVICE_KEY`, `TEST_SUPABASE_PUBLISHABLE_KEY`, and `TEST_BASE_URL` for the running site. They refuse any address that isn't this computer. Turn on `auth.mfa.totp` in the local Supabase config. Never use the live project.

| File | Role |
|---|---|
| `src/lib/staff/roles.ts` | Roles and what each may do |
| `src/lib/server/staff/access.ts` | The access checks every page, action and export calls |
| `src/lib/server/staff/sign-in.ts` | Sign-in, invites, authenticator set-up, forgotten passwords, attempt limits |
| `supabase/migrations/0004_staff.sql` | Tables, one-owner rule, read-only activity log |

## 2. What the dashboard shows

| Section | Numbers | Where they come from |
|---|---|---|
| Headline tiles | Enquiries, qualified rate, won, LARA AI sign-ups, AI generations, estimated AI cost. Each is compared with the previous period of the same length. | Leads, profiles and usage tables |
| Leads over time | Enquiries, LARA AI sign-ups and newsletter sign-ups per day/week/month. Hover a column for exact numbers, or press "Show as table". | `leads` |
| Pipeline | How many enquiries reached contacted, qualified and won, plus counts per stage | The stage you set in **Leads** |
| Where leads come from | Leads per channel: Google Ads, organic search, AI assistants, social, referral, email, direct… with won counts | Each lead's first visit (below) |
| Google Ads | Leads from ads, how many you won, and how many carry a click ID (for uploading conversions) | Google Ads click IDs |
| Campaigns / Keywords | Leads and wins per campaign and keyword | `utm_campaign` / `utm_term` (set up in §4) |
| Landing pages / Referring sites | The page each lead first landed on, and the other sites that sent leads | First visit |
| What enquirers ask for | Service, industry, budget and country, with wins | Enquiry forms |
| LARA AI | Members, new sign-ups, active members, newsletter opt-in, the sign-up funnel (account created → confirmed → profile → used a tool), email vs Google, most-used tools, errors, generations per day | `lara_ai_profiles`, Supabase Auth, `lara_ai_usage` |
| AI cost & limits | Estimated spend, cost per result, tokens, today's usage against the daily limits, spend per tool | `lara_ai_usage` |

**Definitions.** Spam is left out of every rate.
- **Contacted:** the lead is at Contacted, Qualified, Won or Lost.
- **Qualified:** the lead is at Qualified or Won.
- **Won:** the lead is at Won.

Days count in India time (IST).

## 3. Set up (once)

1. **Old shared password (until retired):** set `ADMIN_PASSWORD` (12+ characters) and `ADMIN_SESSION_SECRET` (32+ random characters).
2. **Data access:** set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (server-only; never `NEXT_PUBLIC_`).
3. **Database:** in the Supabase SQL Editor, run the migrations in order:
   - `0001_leads.sql`
   - `0002_lara_ai_profiles.sql`
   - `0003_insights.sql` (the usage table, plus the Won/Lost stages)
   - `0004_staff.sql` (staff logins; back up first, see §1)
   - `0005_accounts.sql` (accounts; back up first, see §8)
   - `0006_payments.sql` (payments and credit notes; back up first, see §8)
4. Redeploy. Any missing piece shows as a yellow note at the top of Insights, saying exactly what to add.

## 4. Measuring Google Ads properly

1. **Keep auto-tagging on.** Go to Google Ads → Admin → Account settings → Auto-tagging. The site then records Google's click ID (`gclid`) with every lead that came from an ad.
2. **Add campaign and keyword names.** Go to Google Ads → Admin → Account settings → Tracking → **Final URL suffix**:
   ```
   utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_term={keyword}
   ```
   The Campaigns and Keywords cards then show which ones bring leads and wins. `{campaignid}` is Google's number for the campaign; you can see the name next to it in Google Ads.
3. **Mark outcomes in Leads.** Move each lead through New → Contacted → Qualified → **Won** or **Lost**. These stages drive the conversion rates and the "Won" column everywhere.
4. **Optional, recommended later: tell Google Ads which clicks became clients.**
   - **Export CSV** in Leads, filter for Won leads that have a `gclid`, and upload them in Google Ads → Goals → Conversions → Uploads.
   - Google can then optimise for real clients instead of form fills.

## 5. LARA AI members

**Members** lists everyone who completed a LARA AI sign-up, combining:
- their profile (name, email, phone, business, newsletter choice)
- their account (email or Google, last sign-in)
- their tool use (number of results, most-used tool, last used)
- their sign-up lead (where they first came from, and their pipeline stage, which you change in Leads)

- **Search** by name, email, business or phone.
- **Filter:** newsletter opt-in, has phone, used a tool, Google or email.
- **Export CSV** keeps the current search and filter. It includes a `newsletter_opt_in` column: **only send marketing emails to members with `yes`**. Members who said no can still be contacted about their account or a request they made.
- **"Started but didn't finish sign-up"** (at the bottom) lists accounts that never completed the profile, usually unconfirmed emails. Don't add these to marketing lists.
- The Insights page shows the six newest members, with a link here.

## 6. Privacy

- A visitor's first-visit details (landing page, referring site, campaign tags, Google click ID) stay in their browser for that visit only. They're sent to you only with a form or LARA AI sign-up.
- LARA AI usage rows store the member, tool, time, outcome and token counts, **never** what they typed or the AI's answer. If a member deletes their account, their rows remain as anonymous counts.
- The privacy policy describes both.

## 7. Limits of this version

- Each view loads up to 5,000 leads and 20,000 usage rows for the selected period. That's plenty for now; past that, the oldest data in the window is left out.
- The per-member and site-wide daily limits are enforced in server memory. The dashboard's "Today" numbers come from the database, so they're accurate across servers.
- The activity log covers sign-ins, staff changes and everything done in Accounts. Changing a lead's stage isn't logged yet, and the old shared password can't show who used it.

## 8. Accounts

This keeps your quotes and invoices. It doesn't replace Tally or your CA, and doesn't file GST returns.

### First set-up (once, in this order)

1. **Take a backup** in Supabase.
2. **Run `supabase/migrations/0005_accounts.sql`** in the SQL Editor. It only adds new tables, functions and a private file bucket, and is safe to run twice.
   Then run **`0006_payments.sql`**, which adds payments, credit notes and statements and keeps everything already there. If you ever run 0005 again, run 0006 again straight after it.
3. **Then deploy the code.**
4. **Fill in Accounts → Settings.** Nothing is filled in for you; anything empty shows "Not set". Legal name, address, state and GST registration (with GSTIN) are needed before anything can be issued.
5. **Bank details** (owners only) and a **logo** with dark text. Without bank details, invoices simply leave that part out.
6. **Saved services:** the name, SAC code and GST rate of what you sell. Get the codes and rates from your CA.
7. **Email:** set `RESEND_API_KEY` and `EMAIL_FROM` on the server, with your domain verified in Resend. Without them, download the PDF and send it yourself.

### How it works

- **Draft → Issued → Cancelled.** A draft can be changed or deleted. Issuing gives it a number and today's date (India time) and locks it. An issued document can't be changed or deleted by anyone; it can only be cancelled, with a reason. Its number stays on record and is never reused.
- **Numbers** look like `20261231-001`: year, month, day, then a count that runs through the financial year and restarts on 1 April. Quotes start with `Q-`, proformas with `PI-`. An optional prefix for invoices can be up to 3 characters, because Rule 46 allows 16 in all.
- **Copies of the day.** The client, company and bank details are copied onto the document when it's issued. Later changes don't alter it.
- **GST.** Same state: CGST + SGST. Another state: IGST. The place of supply decides, and starts as the client's state. Exports and SEZ: under LUT without IGST, or with IGST. If Settings says you aren't registered, no GST appears and it's called "Invoice", not "Tax invoice".
- **Exact totals.** Money is kept in whole paise, tax is rounded to the paisa on each line, and totals aren't rounded to the rupee.
- **Turn into invoice** makes one draft invoice from an issued quote or proforma.
- **PDFs** are drawn in the browser from the locked figures the first time someone from Accounts opens the issued document, then stored privately. Only that first copy is kept. Links to it last one minute.
- **Email** goes out only after a person has seen the preview and pressed Send.
- **Bank details** can be changed only by an owner who enters their password again. It's logged (last 4 digits only), and other owners see a notice.

### Payments, credit and statements

- **Record payment** takes one payment for one or several invoices. **TDS** goes in its own box per invoice: for a ₹1,18,000 invoice, ₹1,08,000 received + ₹10,000 TDS makes it Paid. The site never works out or guesses the TDS.
- **Statuses change by themselves:** Issued, Part paid, Paid, Overdue (something is still due after the due date), or Credited (settled by credit notes alone).
- **Money left over** is kept as the client's **unused credit**. Use it from an invoice's page, or record a refund. It is never used automatically. An advance for work not yet billed can need GST straight away: ask your CA.
- **A saved payment can't be edited.** Reverse it with a reason and enter it again. Both stay on record. If part of it was refunded, reverse the refund first.
- **Other currencies:** enter the amount in the invoice's currency, the rupees on your bank statement, and any bank charge.
- **Credit notes** start from an issued invoice, for all or part of it, and use that invoice's GST. They get their own number (`CN-20261231-001`) when issued. If the invoice was already paid, the amount becomes the client's unused credit.
- **Cancelling** isn't possible for an invoice with a payment or credit note. If the invoice is already in a GST return, make a credit note instead. The form warns when it's after 30 November following the invoice's financial year, the last date to reduce GST in a return.
- **Statement of account** is on each client's page: opening balance, invoices, credit notes, payments, TDS, refunds and closing balance, one currency at a time. Save it as a PDF, or preview and send it.
- **Overview:** "Owed to us today" always means today. The figures under it follow the period you choose, in rupees. Credit notes are taken off and cancelled invoices left out. Every figure opens its list. Money out is refunds only until expenses arrive in stage 4.

### Not covered yet

- 0% GST or exempt sales, which need a bill of supply. The system refuses to issue them.
- Expenses, vendor bills, recurring invoices and reports with CSV export (stage 4).
- Reverse charge, debit notes, receipt PDFs, and GST on advances.
- Exchange gains and losses. Outstanding amounts in other currencies use the invoice's own rate.
- E-invoicing (IRN and QR code).
- PDFs print English and European letters and ₹, but not Devanagari or emoji. The forms say so.

Ask your CA to look at one sample invoice before you send the first real one.

### Testing Accounts

`npx vitest run tests/accounts-` checks the money, GST, forms and PDF. With the local Supabase settings from §1 (and storage switched on), it also checks numbering, locking, payments saved at the same moment, roles, files and email rules. No email is ever sent by the tests.

| File | Role |
|---|---|
| `src/lib/accounts/money.ts`, `gst.ts` | The only place amounts and GST are worked out |
| `src/lib/accounts/input.ts` | Checks what people type, and what stops a document being issued |
| `src/lib/accounts/pdf.ts`, `public/fonts/` | The PDF, and the font with ₹ (Noto Sans, Open Font License) |
| `src/app/admin/accounts/actions.ts` | Every change; each one checks the role first |
| `src/lib/server/accounts/` | Reading data, private files, email |
| `src/lib/accounts/periods.ts` | Financial years, quarters and months |
| `supabase/migrations/0005_accounts.sql` | Tables, numbering, locking and roles |
| `supabase/migrations/0006_payments.sql` | Payments, credit, balances, statements and the overview's figures |
