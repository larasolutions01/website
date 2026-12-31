# ContainerIQ as a standalone product: design

Date: 28 December 2026. Status: approved by the owner. Nothing has been built yet.

Decided by the owner: ContainerIQ becomes its own product, freight forwarders are the first paying customers, and it is built as a separate app. Everything marked **(proposed)** is a call made while writing this, open to change.

## 1. Why

ContainerIQ is a free tool on the LARA website that forgets everything when the tab closes. Freight forwarders already pay for load planners: Cargo-Planner lists $59 a month for 1 user and $99 for 5 (billed yearly), and EasyCargo $79 a month or $799 a year. Both sites describe Excel import; neither mentions PDF or AI reading (checked 28 December 2026).

**The promise:** send any packing list, get the cheapest container mix and a loading plan the crew can follow.

The aim is assumed to be subscription income **(proposed reading, not confirmed)**.

## 2. Goals, non-goals and what would make it a failure

**Goals for the first version**
1. A forwarder goes from a customer's packing list to a branded loading plan without retyping it.
2. Plans are saved by customer and can be reopened, copied and changed.
3. Up to 5 people in a company share the same work.
4. The loading crew follows the plan on a phone, with no sign-in.
5. Customer documents are never used to improve anyone's AI.

**Not in the first version:** online payments, saved product catalogue, saved freight rates, connections to forwarding systems, native phone apps, truck or air loading, languages other than English, storing the original documents.

**It has failed, even if it works, if:**
- one company can ever see another company's shipments;
- a loading crew or a forwarder's customer sees the forwarder's freight rates;
- a plan changes after the crew has been sent it;
- it is presented as a certified loading or cargo-securing plan.

**Success (proposed):** 3 forwarders paying after the pilot, each planning loads in it most weeks.

## 3. Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **Separate app** | Two sites to run, but its own brand, sign-in and customer data. Easiest to do before customer data exists. | **Chosen by the owner** |
| Paid accounts inside the LARA site | Fastest start, but looks like an agency's free tool, and is hard to split later. | Not chosen |
| Planning engine sold to other software | Large customers, slow sales, nothing for a small forwarder to use. | Possible later, on top of this |

## 4. What people can do

| Who | Can do |
|---|---|
| **Visitor** | Read the public pages, see the example plan |
| **Free account** (1 person) | Everything the planner does today, including PDF and CSV. The PDF carries ContainerIQ branding. Nothing is saved. **(proposed)** |
| **Paying company, member** | Save, open, copy and edit the company's shipments; share plans; branded PDF |
| **Paying company, owner** | The above, plus invite and remove people, set the logo, delete the company |
| **Loading crew** | Open a share link and view that one plan |

## 5. The screens

**Shipments (home for a paying company)**

```
ContainerIQ   Shipments  Customers  Company            Priya v
--------------------------------------------------------------
[ Drop a packing list here to start a new shipment ]

Search: [ reference or customer     ]   Customer: [ All v ]

REF         CUSTOMER          PLAN              UPDATED
SHP-0142    Example Exports   2x40HC + 1x20     Today, Priya
SHP-0141    Sample Foods      1x40HC            Yesterday, Raj
```

**Shipment:** today's planner (upload, check the cargo, containers with 3D and weight) with a bar above it: customer, reference, Save, Share with crew, Download PDF. The planner itself keeps working as it does now.

**Crew view (phone)**

```
SHP-0142 - Container 1 of 3 - 40 ft High Cube
[ 3D view, turns with a finger ]
Step 4 of 18:  Pallet C, 2 units, left side
[ < Back ]            [ Next > ]
Preliminary plan. Not a certified securing plan.
```

**Customers:** a name list, each opening that customer's shipments.
**Company:** name, logo, people, plan status, download our data, delete company.
**Public site:** home, how it works, pricing with a "Talk to us" form, privacy, terms.

## 6. Rules that matter

**Saving**
- A shipment stores the cargo lines, the container settings, which container option was chosen, the customer and the reference. The packing list itself is not stored; the screen says so.
- Reopening shows the same chosen option. Today the planner always returns to option 1, so this needs building.
- If a colleague saved the same shipment in the meantime, saving does not overwrite it. The person sees who saved and when, and can reload or save as a copy.
- Unsaved changes trigger a warning before leaving.
- Each shipment gets the company's next number (SHP-0001 onwards), which can be replaced with the forwarder's own reference. A customer is optional.

**Sharing**
- "Share with crew" freezes a copy of the plan. Later edits never change an existing link; the shipment shows "Shared plan is older than your latest changes" with a button to share again.
- Links are unguessable, read-only, expire after 30 days **(proposed)**, and can be turned off at once. An expired or stopped link says so and shows no plan.
- The crew view shows cargo names, sizes, weights, positions and loading steps. It never shows customer name, freight rates or cost comparisons.
- Link pages are hidden from search engines.

**Branded PDF**
- A paying company's PDF carries its own logo and name, with a small "Made with ContainerIQ".
- Freight rates and cost reasoning are left out unless the person ticks "Include rates". Off every time by default.
- The planning disclaimer stays on every PDF and crew page and cannot be removed.

**Companies and people**
- Everyone who signs up names their company and becomes its owner, on the free plan. Someone who joins by invitation joins that company instead.
- One person belongs to one company. Up to 5 people, counting invitations not yet accepted. Free companies have 1 person and can't invite.
- Invitations are by email, last 7 days, work once, and only for the invited address.
- Removing someone ends their access immediately; their shipments stay with the company.
- A company always has at least one owner.

**Paying**
- Pilot companies are invoiced by hand. LARA switches a company to paid, with an end date, directly in the database for now. No admin screen in this version.
- When the end date passes, the company can still open and download everything but cannot save or share. Its data is kept for 12 months, with two email warnings before anything is deleted. **(proposed)**
- An owner can download all shipments as files, and delete the company and everything in it after typing its name. Deleting also stops every crew link.

**AI reading**
- Runs only on a Gemini account with billing turned on. Archived Google terms (October 2025) say paid use is not used to improve products, and that prompts are kept for a limited time to detect misuse. **The current terms must be read before launch**, and the privacy page must match them.
- Works as today: the browser reads the document first; AI is used when sizes can't be found, and can be switched off.
- Limits are counted per account in the database. Today's limits live in the server's memory and count by internet address, which isn't reliable on this hosting.
- AI never calculates loads. It reads documents and explains results.

## 7. How it is built

These are the builder's calls, matching what LARA already runs.

- **New private repository and folder**, outside the LARA website. Same tools: Next.js, TypeScript, Tailwind, Cloudflare hosting, Supabase.
- **Its own Supabase project and its own keys.** No LARA website data or passwords are shared.
- **What moves over:** the planning engine, document reading, 3D view, PDF and CSV reports, the two AI routes, and their 5 test files (141 tests passing on 28 December 2026). About 9,900 lines, relying on the LARA site only for small shared parts such as buttons, sign-in and the Gemini connection.
- **What gets replaced:** LARA sign-in, LARA branding in the PDF and file names, and links to the LARA site.
- Planning keeps running in the person's browser, so hosting cost stays low.

**Data kept**

| Record | Holds |
|---|---|
| Company | name, logo, plan, paid until |
| Member | person, company, owner or member |
| Invitation | email, expiry, used or not |
| Customer | company, name |
| Shipment | company, customer, reference, cargo, settings, chosen option, summary, version number, who and when |
| Shared plan | shipment, frozen plan (compressed, since a large load has thousands of positions), expiry, stopped or not |
| Usage | account, tool, result, AI cost; never the document text |

**Keeping companies apart:** the database itself refuses any read or write outside the person's own company, not just the screens. Crew links are served by one server route that returns a single frozen plan.

**Email:** invitations and sign-in emails need a proper sending service from launch.

**New running costs to expect:** the web address, a paid Supabase plan with backups before real customer data goes in, Gemini billing by use, and the email service. Get current prices for these before setting the pilot price.

## 8. When things go wrong

| Situation | What the person sees |
|---|---|
| Document can't be read | The existing "match the columns" step, or typing the cargo |
| AI is down or the limit is reached | A plain message; the rest of the planner keeps working |
| Save fails | "Not saved", the work stays on screen, Try again |
| No 3D on the crew's phone | The numbered top view and the step list |
| Cargo doesn't fit | The existing reasons for each item left out |

## 9. Moving from the LARA site

1. Build and test the new app. The LARA page stays as it is, with no new features.
2. Run the pilot on the new app.
3. At launch, the LARA page redirects to the new app and the old planner code is removed, so there is one copy. Menu, footer, AI Lab card, sitemap, `llms.txt`, privacy page and structured data are updated.
4. People with an AI Lab account sign up again on ContainerIQ. Their LARA account keeps working for the other tools. The redirect page tells them.

## 10. How we'll know it works

- All 141 existing planner tests pass in the new app, unchanged in what they check.
- New tests prove: company A can't read, change or list company B's records in any way; a removed member loses access; an expired, stopped or guessed link shows nothing; a shared plan stays the same after the shipment changes; rates never appear in the crew data or in a PDF by default; two people saving at once don't lose work; a lapsed company can read but not save.
- One full run on a real phone and a computer: packing list, plan, save, share, crew steps, PDF.

## 11. Build order

1. **New app with today's planner** and its own sign-in.
2. **Companies, people, customers and saved shipments.**
3. **Crew link and branded PDF.**
4. **Public pages, privacy and terms**, then the pilot.
5. **Launch:** redirect the LARA page.

Each stage works on its own and can be shown to a pilot forwarder.

## 12. Still the owner's to decide

None of these stops stage 1.

| Decision | Needed by | Suggestion |
|---|---|---|
| **Name and web address.** containeriq.com is for sale at $14,888. | Stage 4 | Don't buy it now. Use "ContainerIQ" as a working name, and get a trademark search before printing or advertising it. |
| **Pilot price** | Before the first invoice | A price per company, not per person, under Cargo-Planner's $99 for 5 users |
| **Pilot companies** | Stage 2 | 3 to 5 forwarders. AKS Logistics is a candidate if they plan container loads. |
| **Who owns it** | Before the first contract | Whether customers contract with LARA Solutions or a new company. Ask your accountant. |
| **Terms and liability wording** | Before the pilot | Have a lawyer check the planning disclaimer and the limits on liability. |
