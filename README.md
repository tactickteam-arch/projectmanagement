# Sangeetha Mobiles – Store Launch Tracker

Tracks every new store from location filing to soft launch. Store owners and Sangeetha's departments each update their own steps; approvers sign off in the app; HQ sees status, delays and costs for every store on one dashboard.

Source of truth: **`Sangeetha_New_Outlet_Launch_SOP_v2.pptx`** (New Outlet Launch SOP v2, 11 slides). Points the slides leave open: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).

## The SOP flow (21 steps)

| Stage | Step | Filled in by | Approved by |
|---|---|---|---|
| 1 | Location filing: site proposal + 41-point MOU sheet | Store owner, ASM, SH, BH, State Admin | Boss + CEO. On approval every internal team is informed |
| 2 | 8-point landlord check (commercial terms, 3-phase kW load, 8 civil points, landlord's written confirmation) | State Admin, ASM, Accounts | RK ("all 8 points cleared") |
| 3 | Token advance + MOU | Legal, BH, State Admin, HO | Accounts. Then HO records the payment (the step turns green) and Manju / Mahesh / Shwetha ("Records the APX PO number") record the APX PO |
| 4 | Legal & statutory: agreement, S&E, trade, labour, GST, balance deposit | Legal, Tax team, HO | None. Runs alongside stages 3–5; done after the keys |
| Q | Interiors vendor quotation (weeks 1–2) | Interiors, State Admin | RK |
| 6·1 | External sign board (T-7) | Marketing, State Admin | None |
| T-7 | Advance material ordering | Interiors, State Admin, Marketing, IT/Admin | None |
| 5 | Key handover: 8-point audit, T-7 rule | State Admin + store owner | RK. Acceptance = Day 0; every Stage 6 team is told to start |
| 6·2–6·5 | On site, strict order: furniture → electrical & IT cabling → AC → in-shop branding | Interiors, State Admin, IT/Admin, Marketing | None |
| 6 | 8 department tracks: Marketing, Interiors, Brand promoters, HR, Stocks, Finance & IT, Trade licence, Launch planning | Each department | None: each marks its own track green |
| 7 | Soft launch: readiness audit + launch (planned on Day 38) | ASM | Gate: all 8 departments green |

Checked automatically (a failing check blocks completion and approval):
- **Slide 4:** 3-phase power only; sanctioned kW by store size (≤500 sq ft 7.5 kW … ≤3,000 sq ft 30 kW).
- **Slide 6, T-7:** no key handover unless the sign board and material ordering were finished at least 7 days before it.
- **Slide 8:** split AC below 1,000 sq ft, cassette from 1,000; at least 1 ton per 150 sq ft.
- **Slides 3/5:** every mandatory MOU point filled, PAN / IFSC / GSTIN / account / phone formats, required documents uploaded; landlord KYC hidden from teams that don't need it (PAN: Accounts and Legal; bank details: Accounts, and HO on step 3; Aadhaar: last 4 digits only).
- **Slide 10/11:** the 13-week schedule; daily delay alerts, a T-7 alert one week before the expected keys, and the weekly RAG report every Monday.

Step definitions live in `src/modules/*.ts`; the SOP rules in `src/lib/sop-rules.ts`.

## Run locally

Needs Node.js 20+.

```bash
npm install            # also generates the Prisma client
cp .env.example .env   # fill in database URLs and SESSION_SECRET (32+ random chars)
npm run db:migrate     # create tables
npm run db:sync-steps  # write the 21 SOP steps into module_templates and give every store all steps
npm run db:seed        # demo data (9 fictional stores, 23 demo users) — runs the step sync itself
npm run dev            # http://localhost:3000
```

Production mode: `npm run build && npm start`. To sign in from a phone on the same Wi-Fi over plain http, set `COOKIE_SECURE=false`. For a local Postgres without TLS, set `DATABASE_SSL=disable` (Supabase always uses verified TLS).

**Upgrading an existing database to SOP v2:** run `npm run db:migrate` (adds the expected key date) and then `npm run db:sync-steps` (adds the new steps to every store and retires the old ones).

**Upgrading to responsible person, TAT and floors (4 Dec 2026):** run `npm run db:migrate` (adds `store_modules.assignee_id`, `stores.floors` / `floor_other` and the Second Floor value, and copies each store's single floor into the new list), then `npm run db:sync-steps`, then `npm run db:assign-steps` to see who each existing step would go to and `npm run db:assign-steps -- --apply` to save it. It fills only steps with nobody responsible: open steps get the one person who can do them, completed steps the team member who last updated them. The rest are chosen on each store's Responsibility & TAT tab.

**Earlier upgrade to the launch flow (17 Nov):**
1. Run `npm run db:migrate`. This adds teams, `edit_teams` and `approver_team`, and renames Store Location to Location filing.
2. Run `npm run db:sync-steps`. This adds the new steps to every store, retires the old module types and recomputes statuses.
3. Existing stores move to the new steps. New steps start as Not Started, so many stores show an earlier status than before. A store that already had keys keeps them: its handover counts as accepted and its department tracks are scheduled from that date.

## Live site (from 20 Dec 2026)

- https://sangeetha-store-tracker.vercel.app (Vercel). A push to `main` deploys it.
- **Real stores only.** The demo stores, their files and alerts were deleted on 20 Dec 2026 and the demo logins switched off. A full backup was kept outside this repository. Never run `npm run db:seed` against the live database; train on a local copy.
- **Live accounts:** HQ admin (held by Tactick; its password is kept privately, never in this repository), Manjunath J and Sumanth. Other staff are added in Settings → Users from Sangeetha's staff list.
- **Database changes:** apply a migration to the live database (and record it in `_prisma_migrations`) before pushing code that needs it. Take a backup first.
- **Before switching on e-mail codes** (Microsoft 365: `M365_TENANT_ID`, `M365_CLIENT_ID`, `M365_CLIENT_SECRET` and `M365_SENDER`; or Resend: `RESEND_API_KEY` + `EMAIL_FROM`): give the HQ admin account a real mailbox. Its address ends in `.test`, which cannot receive a code, and passwords stop working then (except demo addresses while `DEMO_PASSWORD_LOGIN=1`), so it could no longer sign in.

## Demo accounts (development only)

These exist only in a local or training database after `npm run db:seed`. They are switched off on the live site.

Password for all: the `SEED_PASSWORD` you set in `.env` before seeding (never write it in this public repository; a deployed site must use its own password). All data is fictional and labelled "Demo".

| Role | E-mail | Sees |
|---|---|---|
| SuperAdmin (HQ) | hq.admin@sangeetha.test | All stores |
| Regional Manager | rm.south@sangeetha.test | KA, KL, TN, TG |
| Store owner | owner.arjun@sangeetha.test | Jayanagar (store setup: blocked HR, AC in progress), Edappally (landlord check sent back by RK; quotation overdue), Gomti Nagar (waiting for Boss + CEO) |
| Store owner | owner.meera@sangeetha.test | T. Nagar (token advance waiting for Accounts), Kukatpally (all departments green), Anna Nagar (keys in 6 days, HO payment not recorded, T-7 at risk) |
| Store owner | owner.rahul@sangeetha.test | Kothrud (soft launched), Vastrapur (key handover waiting for RK) |
| Store owner | owner.fatima@sangeetha.test | Salt Lake (keys received yesterday) |

Sangeetha team members (role "Sangeetha team") see all stores. Each one edits and approves only the steps that belong to their teams:

| Team | E-mail |
|---|---|
| Boss + CEO | leadership@sangeetha.test |
| RK (also creates stores) | rk@sangeetha.test |
| Accounts | accounts@sangeetha.test |
| Head office (HO) | ho@sangeetha.test |
| Legal and Tax team | legal@sangeetha.test |
| State Admin | stateadmin@sangeetha.test |
| ASM | asm@sangeetha.test |
| Business head (BH) | bh@sangeetha.test |
| Sales head (SH · SL) | sales@sangeetha.test |
| Marketing | marketing@sangeetha.test |
| Interiors | interiors@sangeetha.test |
| Brand managers | brands@sangeetha.test |
| HR | hr@sangeetha.test |
| Purchase · e-Com (CXO) | purchase@sangeetha.test |
| Consumer finance · IT · Admin | finance.it@sangeetha.test |
| Manjunath J (creates stores, posts daily site photos, records the APX PO, closes snags) | manju@sangeetha.test |
| Sumanth (approves final designs) | sumanth@sangeetha.test |

Re-running `npm run db:seed` resets the demo data.

## Features

**Built and tested**
- Login: e-mail + password until e-mail sending is set up; then a 6-digit code by e-mail only (10 minutes, 5 tries, one use). 8-hour JWT cookie, 4 roles (HQ, Regional Manager, Store owner, Sangeetha team) plus teams; access is checked on every API call and page
- **At a glance** (14 Dec): the HQ home is one board — a row per store with its 21 steps as dots (● done, ○ to do, the current step ringed), the step it is on, who it is waiting on (Pending From), the launch date and one status in words: Red (late or blocked), Amber (due within 3 days, late to start, or waiting for an approval or payment), Green (on track) or Done (launched); same rules as the weekly RAG. The store × stage grid and the summary cards are under "Detailed view". The store page, My stores and My tasks show the same at the top
- **SOP flow page per store.** It mirrors the slides: stages 1–7, the T-7 panel, on-site order, the 8 department tracks and the all-green gate, with who does each step, the approver and what each step waits for
- **Weekly RAG** report (slide 11) with Excel and PDF export, sent to all staff every Monday; store × stage grid on the dashboard
- **My tasks** for team members: what to do now, what has been sent for approval, what is coming up
- **Approvals queue:** each approver team sees only its own steps
- **Store owner (mobile-first):** My stores, Add store with map pin picker, step forms (points, config-driven fields, checklists), camera/photo/PDF upload, save draft / mark Completed, comments
- **HQ (desktop-first):** dashboard cards, store × step grid (steps 1–5, the step-6 tracks, soft launch), filters, approve / send back with comment, status override (On Hold / Dropped), delays report, cost report with chart, map view
- **Settings:** users and teams, who fills in and approves each step, store assignment, scheduling defaults
- All spec validation rules, overall status rules, progress, overdue, days since handover
- Activity log, in-app notifications (incl. daily overdue check), Excel and PDF export of every report (store list, activity report, store report, delays, weekly RAG, costs)
- **Snags** tab: log a defect with photo or video, assign a department, a responsible person (14 Dec) and a fix-by date; fixed with an after photo/video by the department or the responsible person; closed or sent back by Manju (right "Closes snags") or HQ. Soft launch waits for every snag; late snags alert the department and the responsible person daily
- **Site photos** tab: from the keys to launch, Manju (right "Posts daily site photos") and each department post the day's photos; a store with none the day before is flagged
- **Design versions**: store layout and sign board keep every version; the design approver (Sumanth) approves the final one, which locks it
- **Timeline**: all 21 steps, planned vs actual, with today, keys and target launch
- **Responsibility & TAT** (4 Dec): every step has a responsible person (chosen by HQ, the Regional Manager or a store creator) and shows who it is pending from, start, due and completion dates, status and TAT (completion − start; days so far while open; "Not Started"). From 14 Dec, steps after the token advance count their TAT from the day the token advance was done (or their own start, if earlier). On the store's tab, the step page, the launch-flow cards, My tasks and the delays report
- **Activity report** (4 Dec): every step of every store with filters (pending, overdue, completed, not started; person; store; state), each person's performance (on time, late, average TAT, pending with them) and an Excel or PDF export (Activities + People); one store's report from its Responsibility & TAT tab
- **Floors** (4 Dec, up to the 5th floor from 14 Dec): Ground to Fifth and Other (with a description), any combination, on Add and Edit store, the store page and the store export
- **PIN code lookup** (4 Dec): a 6-digit PIN code fills State, City and Area from India Post (on Add store, a changed PIN code replaces them — 14 Dec; Edit store keeps state and city) and moves the map pin to the PIN code's area via OpenStreetMap; the pin can be dragged to the exact store; Add and Edit store
- Interiors cost vs the approved quotation; RK is alerted the first time it goes over
- E-mail copy of every alert, once e-mail is set up: Sangeetha's Microsoft 365 mailbox (`M365_TENANT_ID`, `M365_CLIENT_ID`, `M365_CLIENT_SECRET`, `M365_SENDER`; an Entra app with the Mail.Send application permission, limited to that mailbox), used first, or Resend (`RESEND_API_KEY` and `EMAIL_FROM`). Setting either also switches sign-in to e-mail codes
- WhatsApp copy of every alert (14 Dec; WhatsApp Business Platform, Meta Cloud API) to each person's mobile number (Settings → Users → Edit), once `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_TEMPLATE` are set. Template (category Utility): "Hello {{1}}, new on the Sangeetha Store Launch Tracker: {{2}} Open: {{3}}"
- Race-safe: two people saving, approving, recording or closing the same thing at once — the first one counts and the second is asked to refresh; store codes stay unique when stores are added at the same moment; the daily and weekly alerts run once
- Add to Home screen (web app manifest and icons)
- Uploaded files stored in the database (table `file_blobs`, works on Vercel), served only after an access check
- **Sign-in lockout** (20 Dec): 5 wrong passwords or e-mail codes lock the account for 15 minutes. HQ setting a new password unlocks it. A locked account is sent no new code, and the answer does not say so
- **MOU files** (20 Dec): MOU copies and signed MOUs may hold the landlord's PAN, Aadhaar and bank details, so they open only for Accounts, Legal and the person who uploaded them. Everyone else, HQ included, sees "Hidden (KYC)" with no link
- **Mistyped dates** (21 Dec): the keys, soft launch, payment, signature and stock arrival dates cannot be in the future, and any date with an impossible day or a year more than 5 years away is refused with a clear message
- **Security headers** (20 Dec): no framing by other sites, `nosniff`, HSTS, a strict referrer policy and only camera and location allowed (28 Dec: no `X-Powered-By` header)
- **Dashboard** (24 Dec): coloured counts (active, Red, Amber, Green, launched) that filter the board, then three panels — Needs attention, Late steps by department and Launching next — above the board
- **Department filter** (24 Dec): pick a department on the dashboard, the delays report or the activity report to see only its steps; the Excel and PDF are named after it
- **Send reminder** (24 Dec): HQ, the Regional Manager, Boss + CEO, RK or a store creator reminds whoever a step is waiting on (alert, and e-mail once on), with an optional note; one reminder per step every 4 hours
- **Sign-in alerts** (24 Dec): right after sign-in, a pop-up lists the person's late steps, approvals and new alerts; a red bar under the top bar shows the same counts (solid red when a step with them is late)
- **Completion report** (24 Dec): a PDF per store from its page (Progress report until it launches): stages against the plan, on time vs late, which department added the delay (only the days its own step added), and every step with its TAT
- **Map key** (24 Dec): in columns with bigger text; the pins can be coloured by stage or by Red / Amber / Green
- **Adding a store part-way** (24 Dec, HQ only): Add store → "Already under way" ticks the steps done before the tracker (with the token payment, keys, sign board and materials dates); they are saved as done without approvals and show "Done before the tracker", the teams of the steps that can start are told, and every other step counts its TAT from the day the store joined the tracker (or its own start, if later)

**Deferred**
- Offline use, vendor logins (not needed)
- Videos over about 4 MB (Vercel's request limit; needs Vercel Blob)
- Editing module field definitions in the UI (fields are config files: `src/modules/*.ts`)
- Cloud file storage (the `StorageDriver` interface in `src/lib/storage.ts` is ready for S3/Supabase Storage)

**Known limitations**
- The database is Supabase Seoul; pages take about 1–2 s from India. The pooler sometimes drops idle connections; queries now time out after 20 s instead of hanging, and a reload fixes it.
- The daily overdue check runs on the first page load of the day (no scheduler locally).
- Demo photos are generated images labelled "Sample photo".
- PIN code lookup uses two free public services (India Post's PIN code directory and OpenStreetMap Nominatim, max one request a second, answers cached a day). If they are down, the form says so and the address and pin are filled in by hand.

## Checks

```bash
npm test          # 193 unit tests (SOP rules, status, step rules, scheduling, access, store codes, TAT incl. from the token advance and from joining the tracker, responsibility, floors, PIN code, WhatsApp, the at-a-glance board, sign-in lockout, MOU files, mistyped dates, the dashboard, departments, completion report, part-way stores, reminders, e-mail sender)
npm run typecheck
npm run lint
```

End-to-end on 20 Dec (go-live): 28 checks over the real API on a throwaway local database, all passed — 5 wrong passwords lock only that account (also with 12 tries at once), the right password is refused while locked, HQ setting a password unlocks it, a correct sign-in resets the count; a signed MOU opens for Accounts and Legal and is refused for Marketing, HQ and RK, whose page shows it as hidden; all security headers; 128 page loads across 8 roles with no server errors. With e-mail codes on, 9 more: wrong codes count across a new code, the 6th try is locked and a locked account is sent no code. On the live site after the clean start, 15 read-only checks passed (the old demo password refused, the HQ admin signs in, no stores, 3 active accounts, every HQ page and the exports load).

End-to-end on 14 Dec (client answers): 69 checks over the real API on a throwaway local database, all passed — floors to the 5th (unknown floor and Other without a description refused), keys + 38 days, PAN visible to Legal but not the bank account, RK approving the interiors quotation (Leadership refused), Manju recording the APX PO (Accounts refused), TAT from the token advance in the activity report, snags with a required responsible person (who can change it, alerts, fix by the responsible person, Manju closing, RK refused, send back with a reason), soft launch by the ASM only, Excel and PDF for every report (store owners: their own store report only), mobile numbers (format, duplicates, HQ only), and every page for 16 users. PIN replace checked in the browser. Stress test on the same build: 30+ simultaneous first page loads (daily alerts sent once), 40 stores created at once (unique codes), 8 simultaneous approvals / fixes / closes (applied once), HO payment and APX PO recorded at the same moment (nothing lost), 10 simultaneous saves, 600 mixed requests at 25 at a time and 16 concurrent exports — no server errors.

End-to-end on 4 Dec: 76 checks over the real API and a throwaway local database (`npx prisma dev`), all passed: PIN code lookup (found, not found, bad format, signed out), floors on add and edit (Other needs a description, old single floor still shown, migration copies it), map pin saved, default and changed responsible person (who may assign, alerts, activity log, the responsible person filling in a step outside their team, others refused), TAT so far and future-date checks, the activity report and its filters, the three Excel exports with the new columns, and every changed page.

End-to-end on 21 Nov: 382 checks over the real API and a local database, all passed. A new 1,200 sq ft store went through all 21 steps, each done by the right partner (store owner, ASM, State Admin, Boss + CEO, RK, Legal, Accounts, HO, Purchase, Marketing, Interiors, IT/Admin, Brand managers, HR, Sales). The checks covered:
- the wrong person refused at every step, and steps locked until the earlier ones are done;
- single-phase / too-low power, wrong AC type or tonnage, the T-7 rule, missing points and documents, bad PAN / IFSC;
- KYC hidden from Marketing but shown to Accounts;
- send-back and re-submission, HO's payment gate and the APX PO;
- Day 0 planning and the notices to every department; the soft launch;
- each approver's queue, every page for every partner, the four Excel exports, the weekly RAG and Settings;
- HO seeing bank details on step 3, the RK cost alert, design versions (approve, lock, unlock), site photos and snags (including the soft launch waiting for open snags).

## Layout

```
prisma/          schema, migrations, seed
src/app/         pages ((app)/hq, owner, stores, notifications) and API routes (api/)
src/modules/     one config file per launch step (who does it, approver, points, fields, offsets, photo minimums)
src/lib/         auth, services (business rules), queries, storage, scheduling, status
src/components/  UI (shadcn/ui)
tests/           unit tests
```
