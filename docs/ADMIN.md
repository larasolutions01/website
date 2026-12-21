# LARA Admin — insights and lead management

Private area at **`/admin`**, behind your single admin password, with its own
look: navy top bar, no website header or footer, never indexed.

| Page | What it's for |
|---|---|
| **Insights** (`/admin`) | Dashboard of measurable results for 7 / 30 / 90 days or all time: leads, conversions, sources, Google Ads, LARA AI usage, AI cost |
| **Leads** (`/admin/leads`) | Every enquiry and sign-up, with filters, each lead's source, pipeline stage, and CSV export |
| **Members** (`/admin/members`) | Every LARA AI member: name, email, phone, business, sign-up method, newsletter opt-in, last sign-in, tool use, first source and lead stage — searchable, filterable, CSV export |
| Content | Opens the content manager (`/cms`) |
| Tools ↗ | Google Analytics, Search Console, Google Ads, and your Supabase project |

Everything comes from **your own data** (Supabase). Website traffic (visitors,
pages, search terms) stays in Google Analytics and Search Console, linked from
the dashboard.

---

## 1. What the dashboard shows

| Section | Numbers | Where they come from |
|---|---|---|
| Headline tiles | Enquiries, qualified rate, won, LARA AI sign-ups, AI generations, estimated AI cost. Each is compared with the previous period of the same length. | Leads, profiles and usage tables |
| Leads over time | Enquiries, LARA AI sign-ups and newsletter sign-ups per day/week/month. Hover a column for exact numbers, or press "Show as table". | `leads` |
| Pipeline | How many enquiries reached contacted, qualified and won, plus counts per stage | The stage you set in **Leads** |
| Where leads come from | Leads per channel: Google Ads, organic search, AI assistants, social, referral, email, direct… with won counts | Each lead's first visit (below) |
| Google Ads | Leads from ads, how many you won, and how many carry a click ID (for uploading conversions) | Google Ads click IDs |
| Campaigns / Keywords | Leads and wins per campaign and keyword | `utm_campaign` / `utm_term` (set up in §3) |
| Landing pages / Referring sites | The page each lead first landed on, and the other sites that sent leads | First visit |
| What enquirers ask for | Service, industry, budget and country, with wins | Enquiry forms |
| LARA AI | Members, new sign-ups, active members, newsletter opt-in, the sign-up funnel (account created → confirmed → profile → used a tool), email vs Google, most-used tools, errors, generations per day | `lara_ai_profiles`, Supabase Auth, `lara_ai_usage` |
| AI cost & limits | Estimated spend, cost per result, tokens, today's usage against the daily limits, spend per tool | `lara_ai_usage` |

**Definitions.** Spam is left out of every rate.
- **Contacted:** the lead is at Contacted, Qualified, Won or Lost.
- **Qualified:** the lead is at Qualified or Won.
- **Won:** the lead is at Won.

Days count in India time (IST).

## 2. Set up (once)

1. **Admin login:** set `ADMIN_PASSWORD` (12+ characters) and `ADMIN_SESSION_SECRET` (32+ random characters).
2. **Data access:** set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (server-only; never `NEXT_PUBLIC_`).
3. **Database:** in the Supabase SQL Editor, run the migrations in order:
   - `0001_leads.sql`
   - `0002_lara_ai_profiles.sql`
   - `0003_insights.sql` (the usage table, plus the Won/Lost stages)
4. Redeploy. Any missing piece shows as a yellow note at the top of Insights, saying exactly what to add.

## 3. Measuring Google Ads properly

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

## 4. LARA AI members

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

## 5. Privacy

- A visitor's first-visit details (landing page, referring site, campaign tags, Google click ID) stay in their browser for that visit only. They're sent to you only with a form or LARA AI sign-up.
- LARA AI usage rows store the member, tool, time, outcome and token counts, **never** what they typed or the AI's answer. If a member deletes their account, their rows remain as anonymous counts.
- The privacy policy describes both.

## 6. Limits of this version

- Each view loads up to 5,000 leads and 20,000 usage rows for the selected period. That's plenty for now; past that, the oldest data in the window is left out.
- The per-member and site-wide daily limits are enforced in server memory. The dashboard's "Today" numbers come from the database, so they're accurate across servers.
- The single shared password has no per-person audit trail. Team logins can be added later.
