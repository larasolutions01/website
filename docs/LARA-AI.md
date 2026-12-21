# AI Lab accounts — one free sign-up for every AI Lab tool

The **AI Lab** (`/ai-lab`) is its own window, opened in a **new tab** from the
website header's **AI Lab** button. Every tool inside it — **LARA ContainerIQ**
and the **five AI writing tools** — needs one **free account**: email and
password, or "Continue with Google". (This used to be the separate LARA AI app at
`/lara-ai`; those addresses now redirect into the AI Lab.)

- Opening the AI Lab shows the sign-up / sign-in box right under the hero (`#start`); signed in, it becomes a welcome bar with every tool. The top bar shows **Sign in**, or your name (→ Account) and **Sign out**.
- Each tool page keeps its public description, FAQ and structured data (indexable for search); the tool itself (`LabGate` in `src/components/ai-lab/LabGate.tsx`) shows the sign-up screen until you're signed in, then works right there — ContainerIQ and each AI writing tool alike. Account, sign-in link and password pages are `noindex`.
- Accounts use **Supabase Auth**, on the free tier. Sign-up details are stored in a `lara_ai_profiles` table, protected by Row Level Security.
- Every new member is also sent through the **lead pipeline** as a `lara_ai_signup` lead. That means an email alert (Resend), a CRM webhook, and the `leads` table / `/admin`, whichever of those are configured.
- AI generation still uses the shared Gemini setup ([AI-TOOLS.md](AI-TOOLS.md)). The AI writing API refuses anyone who isn't signed in, and limits count **per account**. ContainerIQ's calculations still run in the browser.

Until Supabase is configured, every AI Lab tool shows "AI Lab sign-up is being set up" in place of the tool.

---

## 1. What a visitor experiences

| Step | What happens |
|---|---|
| Clicks **AI Lab** (website header) | `/ai-lab` opens in a new tab; signed out, the sign-up box is under the hero, and every tool page shows it in place of the tool |
| Signs up with email | Form: full name, work email, password (8+ characters), business name *(optional)*, phone/WhatsApp *(optional)*, newsletter opt-in *(unticked)*, Terms & Privacy *(required)*. Then "Check your inbox": they confirm their email and they're in. The profile is created from the form automatically. |
| Signs up with Google | Google sign-in, then a one-time **"Tell us a little about you"** step (name prefilled from Google; business, phone, newsletter; Terms required) |
| Signed in | Welcome bar with every tool; ContainerIQ and the five AI writing tools work on their own pages, each with the same form, Generate, Copy, Copy all and Try again as before |
| **Account** page | Edit details and newsletter preference, change password (email accounts), sign out, **delete account** (type DELETE to confirm) |
| Forgot password | Reset link by email, then "Choose a new password" |

---

## 2. How it works

```
Browser (LARA AI tab)                         Next.js server (same site)                  Supabase / Google
─────────────────────                         ──────────────────────────                  ─────────────────
supabase-js: sign up / sign in / Google ─────────────────────────────────────────────────▶ Supabase Auth
  (PKCE; session kept in this browser)
fetch /api/ai-tools/<tool>  ── Bearer token ─▶ verify token (GET /auth/v1/user) ─────────▶ Supabase Auth
                                              per-account limits + site-wide cap
                                              Gemini (shared client) ────────────────────▶ Google Gemini
fetch /api/lara-ai/profile  ── Bearer token ─▶ read/write OWN row with member's token ───▶ PostgREST (RLS)
                                              first save → lead pipeline (email/CRM/DB)
DELETE /api/lara-ai/account ── Bearer token ─▶ admin delete (service-role key) ──────────▶ Supabase Auth
```

| File | Role |
|---|---|
| `src/lib/lara-ai/config.ts` | Paths, public Supabase settings, safe redirect check |
| `src/lib/lara-ai/profile.ts` | Sign-up field rules (shared by browser and server) |
| `src/lib/lara-ai/supabase-browser.ts` | Browser Supabase client (auth only) + `laraAiFetch` (adds the Bearer token) |
| `src/lib/lara-ai/server/supabase.ts` | Server: verify tokens, read/save profile, delete account (REST, no SDK) |
| `src/app/api/lara-ai/profile`, `.../account` | Profile and account APIs |
| `src/app/api/ai-tools/[tool]/route.ts` | Tools API, now members-only |
| `src/app/ai-lab/*` | AI Lab pages: home, `container-iq`, `[tool]` (each AI writing tool), `account`, `reset-password`, `auth/callback` |
| `src/components/lara-ai/*`, `src/components/ai-lab/*` | Sign-up/sign-in, profile form, account; the AI Lab frame (`AiLabShell`) and the sign-up gate (`LabGate`) |
| `src/app/(site)/*` | The website pages (route group, so the app can have its own layout; URLs unchanged) |
| `supabase/migrations/0002_lara_ai_profiles.sql` | Profiles table + RLS + `lara_ai_signup` lead type |
| `tests/lara-ai.test.ts`, `tests/ai-tools.test.ts` | Redirect safety, field rules, token checks, profile/account APIs, members-only tools API |

---

## 3. Set up Supabase (free)

You can use the same Supabase project as the leads table, or create one. For an
India audience, choose the **Mumbai (ap-south-1)** region.

1. **Run the SQL.** Open Supabase → SQL Editor and run `supabase/migrations/0001_leads.sql` (if you haven't already), then `0002_lara_ai_profiles.sql`.
2. **Copy the keys.** Go to Project Settings → API Keys.
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - **Publishable** key (or the legacy *anon* key) → `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. This key is public by design.
   - **Secret** key (or the legacy *service_role* key) → `SUPABASE_SERVICE_ROLE_KEY`. This one is **server-only**. Never use it in a `NEXT_PUBLIC_` variable. It enables "Delete my account" and lead storage. For lead storage, also set `SUPABASE_URL` to the same project URL.
3. **URL configuration.** Go to Authentication → URL Configuration.
   - Site URL: `https://larasolutions.co.in`
   - Redirect URLs (add all of these):
     - `https://larasolutions.co.in/ai-lab/auth/callback**`
     - `http://localhost:3000/ai-lab/auth/callback**` (local testing)
     - If you had already added the old `/lara-ai/auth/callback**` addresses, replace them with these (the old ones redirect, but Supabase checks the address the app sends, which is now `/ai-lab/…`).
4. **Email sign-up.** Go to Authentication → Sign In / Providers → Email.
   - Turn on **Confirm email**.
   - Set the minimum password length to **8**. Turning on the "letters and digits" requirement is recommended.
5. **Email delivery (important).** Supabase's built-in email sender is only for testing and has very low limits. Use Resend, which the site already supports, under Authentication → Emails → SMTP Settings:
   - Host `smtp.resend.com`, port `465`, username `resend`, password = your Resend API key.
   - Sender `noreply@larasolutions.co.in` (the domain must be verified in Resend), sender name `LARA AI`.
6. **Email templates (recommended).** Under Authentication → Emails → Templates, change the link in these two templates so that they work even when opened on a different device:
   - *Confirm signup*: `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email`
   - *Reset password*: `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=recovery`

   `{{ .RedirectTo }}` is the callback address the app sent, such as `http://localhost:3000/ai-lab/auth/callback?next=/ai-lab`. It already contains a `?`, so the template continues with `&`. Because the address comes from the app, links work locally and in production. Don't use `{{ .SiteURL }}` here: it always points to the live site, so local sign-ups would land there.

   With the default templates, links still work in the same browser. On another device, the person is told their email is confirmed and asked to sign in.

## 4. Set up Google sign-in

1. **Consent screen.** In Google Cloud Console, open APIs & Services → **OAuth consent screen** (Google Auth Platform).
   - User type External, app name "LARA AI", support email.
   - Authorised domain `larasolutions.co.in`.
   - Privacy policy `https://larasolutions.co.in/privacy`, terms `https://larasolutions.co.in/terms`.
   - Scopes: email, profile, openid. Then **publish** the app.
2. **OAuth client.** Go to Credentials → **Create OAuth client ID** → Web application.
   - Authorised JavaScript origins: `https://larasolutions.co.in`
   - Authorised redirect URI: the **callback URL shown on Supabase's Google provider page**, which looks like `https://<project-ref>.supabase.co/auth/v1/callback`
3. **Enable it in Supabase.** In Supabase, go to Authentication → Sign In / Providers → **Google**, turn it on, and paste the Client ID and Client Secret.
4. **Show the button.** Set `NEXT_PUBLIC_LARA_AI_GOOGLE_SIGNIN=true` and redeploy. The button stays hidden until you do this, so visitors never see a broken button.

## 5. Optional: bot protection (Cloudflare Turnstile)

The site already has Turnstile support.
1. In Supabase, go to Authentication → Attack Protection → **Enable CAPTCHA protection**, choose Turnstile, and paste the Turnstile **secret** key.
2. Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` to the matching site key.

Turn on **both or neither**. With only the Supabase side on, sign-ups fail.

## 6. Environment variables (Netlify)

| Variable | Public? | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Publishable/anon key (safe to expose; RLS protects data) |
| `NEXT_PUBLIC_LARA_AI_GOOGLE_SIGNIN` | Yes | `true` once Google is set up |
| `SUPABASE_SERVICE_ROLE_KEY` | **No** | Account deletion + lead storage (server-only) |
| `GEMINI_API_KEY` | **No** | The AI (see AI-TOOLS.md) |
| `AI_TOOLS_USER_DAILY_LIMIT` | No | Generations per account per day (default 30) |

`NEXT_PUBLIC_*` values are built into the site, so **redeploy after changing them**.

Deploy as usual: add the variables in Netlify → Site configuration →
Environment variables, run `npm run netlify:upload`, and drag the
`netlify-upload` folder onto Deploys.

## 7. Seeing your sign-ups

| Where | What you get |
|---|---|
| Supabase → Table Editor → `lara_ai_profiles` | Every member: name, email, business, phone, newsletter, sign-up method, dates. You can export it as CSV. |
| Supabase → Authentication → Users | Accounts, sign-in method, last sign-in |
| Lead email alerts (Resend + `LEAD_NOTIFICATION_EMAIL`) | One email per new member ("lara_ai_signup") |
| `leads` table / `/admin` (when lead storage is configured) | New members alongside other enquiries |

## 8. Test checklist (after deploying)

- [ ] The website header shows **AI Lab**; it opens `/ai-lab` in a **new tab**. Signed out, the sign-up box is under the hero and every tool page shows it in place of the tool; `/lara-ai` redirects to `/ai-lab`.
- [ ] `/ai-lab` and each tool page explain the tool. Their buttons open the tool in LARA AI in a new tab.
- [ ] Sign up with email: an empty submit shows the field errors. A real submit shows "Check your inbox", and the email arrives from your sender.
- [ ] The confirmation link opens LARA AI signed in, on the dashboard, greeting you by first name.
- [ ] A lead alert email arrives, and the member appears in `lara_ai_profiles`.
- [ ] Generate with each tool. Copy and Try again work.
- [ ] Sign out, then use a wrong password: "That email and password don't match…". The right password signs you back in.
- [ ] Forgot password: the email arrives, the link opens "Choose a new password", and the new password works.
- [ ] Continue with Google: you come back to LARA AI, see the one-time profile step, then the dashboard.
- [ ] Account: edit details (shows "Your details are saved"), change password, delete account (then signed out, and the account is gone from Supabase).
- [ ] Signed out, `POST /api/ai-tools/<tool>` returns 401 ("Please sign in to LARA AI").
- [ ] On a phone: the sign-up form shows first, with no sideways scrolling.

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| "LARA AI is being set up" | `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are missing. Add them, then redeploy. |
| After Google or an email link: "redirect URL not allowed" / you land on the website homepage instead of the AI Lab | Supabase didn't accept the callback address, so it used the Site URL instead. Add both redirect URLs in §3 step 3 exactly as shown, including the trailing `**`. Then test with a **new** email, because links that were already sent keep the old address. |
| Confirmation emails don't arrive | Set up custom SMTP (§3 step 5). Check Resend's logs and spam folders. |
| "Google sign-in isn't available yet" | The Google provider isn't enabled in Supabase (§4 step 3) |
| "Almost there — your email is confirmed, please sign in" | The link was opened in a different browser. Use the templates in §3 step 6 to avoid this. |
| "We couldn't load your account" | The `0002` SQL hasn't been run, or Supabase is down |
| "Online account deletion isn't switched on yet" | Set `SUPABASE_SERVICE_ROLE_KEY` |

## 10. Security notes

- The tools API, the profile API and the account API all verify the member's access token **on the server** with Supabase. The browser can't skip this check.
- Profile reads and writes use the **member's own token**, so Row Level Security limits each member to their own row. The service-role key is used only to delete an account.
- After a Google or email-link sign-in, the app only redirects to pages inside `/ai-lab`. This blocks links crafted to send people to other sites.
- Passwords are stored by Supabase (hashed); the site never sees them.
