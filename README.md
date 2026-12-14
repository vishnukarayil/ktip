# KTIP, Krishna's Tutorials in Pathology

Registration, payments, EQA answers, certificates, mailing and promotion for each KTIP session.
Static site on GitHub Pages, data and logins on Supabase, email through Gmail, mass mail through Mailmeteor.
Everything is keyed by a **session** row, so a new session is a copy, not a rebuild.

**This repository is public. Never commit** the Supabase service role key, the Gmail app password, delegate data or exported sheets. Only the public (publishable) key goes in `assets/js/config.js` (it is designed to be public, access is enforced by row level security).

## One time setup

**Already done for you (Supabase project `ktip`, ref `guhgxvpnxxwvfnzungts`, Mumbai):** schema and storage buckets applied, function permissions locked down, `send-email` and `scheduled` edge functions deployed, hourly cron job created with a secret kept in Supabase Vault, and `assets/js/config.js` filled with the project URL and public key. Remaining steps for you:

1. **Gmail app password** (the only secret): in Google Workspace turn on 2 step verification for vishnu@pathonotes.in, create an App Password, then in Supabase dashboard, Edge Functions, Secrets, add `GMAIL_APP_PASSWORD`. Optional secrets: `GMAIL_USER`, `MAIL_FROM_NAME`, `SITE_URL` (defaults are vishnu@pathonotes.in, KTIP, https://ktip.pathonotes.in). Gmail allows about 2000 mails a day; promotions go through Mailmeteor.
2. **Auth settings**: Authentication, URL configuration: Site URL `https://ktip.pathonotes.in`, add redirect `https://ktip.pathonotes.in/*`. Authentication, SMTP: use smtp.gmail.com port 465 with the same app password so signup mails come from your address.
3. **Make yourself admin** after you sign up once on the site (SQL editor):
   `insert into admins(user_id) select id from auth.users where email = 'vishnu@pathonotes.in';`
4. **GitHub Pages**: repo Settings, Pages, deploy from branch `main` root. The `CNAME` file is included. At Squarespace DNS add a CNAME record: host `ktip`, value `vishnukarayil.github.io`. Tick Enforce HTTPS after it validates.
5. **Privacy page**: edit `privacy.html` (template) with your contact and retention wording.

The hourly job sends: slides released email (once slides_release_at passes), answer deadline reminder 24 hours before, payment reminder 3 days after registering.

### Setting up a fresh project later (next year, or a second site)

Run `supabase/schema.sql`, then `supabase/cron.sql` (replace the project ref) in the SQL editor. Deploy the two functions in `supabase/functions` (`supabase functions deploy send-email` and `supabase functions deploy scheduled --no-verify-jwt`). Fill `config.js`. Then steps 1 to 5 above.

## Running a session (checklist)

1. Admin, Overview or Session tab: **Create session, clone from the previous one**. Change title, dates, fees, capacity, payment instructions, certificate prefix and code (for example STP2026).
2. Session and cases: add each case (age, sex, history). Paste the answer key and accepted alternatives (only admins can read keys). CSV import is available. Set the slides link (TuroEducate or other). It stays hidden until release time and until the delegate is paid.
3. Set status to **open**. Promotions tab, download the "New session" flyer and email HTML. Mail merge export for alumni first.
4. Every three days: Delegates tab, reconcile against your bank or UPI statement, bulk mark paid. Delegates get a confirmation email automatically.
5. Live session link: Session tab, fill in the Zoom link (and optionally meeting ID and passcode). Paid delegates see a "Join on Zoom" button on their dashboard from 2 hours before the live time (or from the time you set), and see the time it will appear until then. Do not put it in a public notice.
6. Slides release: automatic hourly job emails paid delegates. Send the "Slides are out" flyer to unregistered contacts.
7. "Last day to register": Promotions tab suggests it when registration closes within 36 hours.
8. After the deadline: Assessment tab, review suggested scores per delegate, save. Add comments. Release results with the toggle in Session tab.
9. Certificates: Certificates tab, **Preview** to check the design, then **Generate certificates**. Every paid delegate gets a participation certificate, and delegates who submitted answers also get the EQA report. They appear on the delegate's dashboard at once. Then **Email delegates whose certificates are ready**. IDs are verifiable at `/verify.html`. Design files live in `assets/certificates`: static (not variable) `Cinzel-Regular.ttf`, `Cinzel-Bold.ttf`, `EBGaramond-Regular.ttf`, `EBGaramond-Italic.ttf` in `fonts`, and transparent `mentor.png` (or `krishna.png`) and `organizer.png` (or `vishnu.png`) in `signatures`. Variable fonts must first be converted to static weights, because the PDF library ignores font weights in variable fonts.
10. Finance tab: log expenses with receipts through the session, open the financial statement (60 and 40 split, printable to PDF).
11. Archive the session (status archived) and import this session's delegates into contacts as alumni (they are added automatically at registration, mark alumni in Mailing list).

## Bringing session 01 delegates in

Mailing list tab, Import contacts. Use the old delegate tracker exported as CSV or Excel with columns `email`, `name`, `salutation`, `institution`, `category`, `sessions_attended` (e.g. `STP2025`), and tick "Mark all as alumni". Existing and unsubscribed contacts are never resubscribed. Only import people who agreed to hear from you; others stay out of exports if you leave `marketing_ok` false.

## Mail merge with Mailmeteor

Mailing list tab, choose audience, download Excel. Columns: email, firstname (first name plus salutation, for example "Ayisha Madam"), fullname, category, institution, alumni, session_title, session_code, register_url, unsubscribe_url. In Mailmeteor use `{{firstname}}`, `{{register_url}}`, and put `{{unsubscribe_url}}` in the footer. Paste the HTML from the Promotions tab as the template body.

## What the site protects

* Slides link, cases and answers appear only to paid delegates, checked in the database, not in the browser.
* Delegates cannot mark themselves paid or change their amount. Prices are computed on the server.
* Answers lock on submit. The answer key lives in an admin only table.
* Every change to payments, scores and certificates is written to an audit log.
* Unsubscribe links work without login. Delegates can edit their profile and delete their own account from the dashboard. Admins can delete any delegate (Delegates tab). Without payment history everything is erased; with payment history the person stays in your list as their name followed by (deleted), all other details are removed, the payment record stays for your accounts, and the email address becomes free for a fresh signup. Cancelled registrations can be undone with Restore (or Restore cancelled in bulk) in the Delegates tab. Admin accounts cannot be deleted this way. Deploy with `supabase functions deploy delete-account` (it was already deployed to the current project).

## Maintenance and downtime notices

Admin, Notices tab: publish a maintenance, warning or information bar that shows on every page between the times you set. Schedule it a day or two before planned maintenance. If the database cannot be reached at all, every page shows a "temporarily unavailable, your data is safe" bar automatically.

## Backups

The free Supabase plan has no automatic backups and pauses a project after a week of no use. Export regularly (Pro adds daily backups): Mailing list, "Export everything", Delegates export, Expenses export, Scores export. Store them outside this repository.

## Layout

```
index.html login.html dashboard.html verify.html unsubscribe.html privacy.html
admin/index.html            admin console
assets/js/                  config, common, dashboard, admin, admin_money, admin_certs, admin_promo
supabase/schema.sql         tables, security, functions (safe to rerun)
supabase/functions/         send-email, scheduled, delete-account, _shared (mail and wording)
assets/certificates/        optional fonts and signatures for the certificates
```

## Promotion photo and contact details

Add the mentor photo as `assets/promo/mentor.jpg` (square or portrait, about 600 by 600 pixels or larger, face near the top). The flyer, email and caption use it automatically. The photo must be on the live site for the email version, because Mailmeteor loads it from the web. Contact name, phone and email shown on promotions are set in `assets/js/config.js`.
