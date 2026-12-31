# Roadmap
- [x] Jazeera dual-file schedule import: automatic stations, Schedule / Turn Around defaults and example-matching preview; all 62 sample rows match the third Excel file, both upload formats verified in the Clearance portal, six rule tests pass. Saves intercepted during testing; no real flights inserted.
- [x] Show station-matching Handling schedules and saved reports in the Station portal; all four real Jazeera January flights visible and completion opened as a temporary Cairo station account, three regression tests pass for pending/saved reports and station/Security separation. No report saved.
- [x] Unify Clearance and service-report Service Type choices, remove ALTEA, carry clearance selections into completion, and reset stale Jazeera pricing overrides on service-type changes; matching menus and pricing changes verified in the app as a temporary test user, 50 focused tests passed. No flight or invoice was saved during testing.
- [x] Service Report Account / Operator dropdown with active airlines; verified Jazeera contract application, switching airlines and Flight Info/Handling synchronization without saving a report; 18 focused tests pass.
- [x] Supplier collection cheques do not require a customer or invoice; issuing bank field saves and reads back, 16 entry tests passed, temporary test voucher removed.
- [x] Open complete all-history, all-currency details from treasury pool and metric cards; verified cash and custody with saved transactions, seven card dialogs, mobile scrolling and 27 unit tests.
- [x] Delete all treasury vouchers, custody/advances and their linked journals; removed 33 vouchers, 28 journals and 56 journal lines; database counts and seven card dialogs verified empty after deletion.
- [x] Display positive cash balances for all currencies and add an all-currencies view without combining monetary totals; positive/zero/negative filtering tests passed and the current empty-positive state verified in the authenticated UI.
- [x] Add quick entry buttons for receipt, payment, cost, custody, advance, Meeza and cheque vouchers; all nine forms opened in the authenticated UI without saving financial entries.
- [x] Show today's transactions directly when a currency is selected; authenticated daily statement and mobile layout verified, with no current-day transactions present; automatic scroll compiled but its final browser recheck was unavailable after the session changed.
- [x] Show saved treasury movements immediately, propagate edits/voids and notify cashiers; authenticated two-window updates verified.
- [x] Add separate Meeza balance, treasury funding and general-expense payments; funding, edits, spending and voids verified.
- [x] Add separate collection-cheque balance and receipt/payment forms with customer/invoice linkage; saved linked cheque verified.
- [x] Verify instrument flows, operational balance rules and change notifications; approved cheque-payment journal updates and voids verified, test vouchers cancelled.
- [x] Synchronize treasury receipt/payment tabs with menu links and browser history; authenticated UI verified opening payments and selecting payment on account without an invoice; no financial voucher saved.
- [x] Print treasury movement, T-account, custody and separate advance statements together
- [x] Require all four cost centres on cost vouchers in the form and database
- [x] Separate advances from custody with employee-repayment settlement and balance refresh
- [ ] Email month-end advance statement to HR at hr@linkagency.com — waiting for sender-domain setup; sending and scheduling are not implemented yet
- [x] Verify cost-voucher supplier picker (434 chart accounts) and flight number/date inputs; no financial test voucher saved
- [x] Verify treasury period statement against existing movements, Excel download and PDF print with logo; monthly report loads, persisted flight-cost readback not tested
- [x] Restore cash-box selection: 11 cash boxes configured with exact chart links; EGP selection verified in authenticated UI without financial test entries
- [x] Automatic treasury voucher numbers and easier account search (Arabic spelling normalization, code search, complete paginated account list)
- [x] Audit current-account entries and chart completeness: all 1,503 codes in the 2025 chart are present; database has two additional cash-in-transit accounts
- [ ] Automatic live CBE feed: blocked because official website rejects requests and no verified buy/sell endpoint is available; stored official rates resolve sell for receipts / buy for payments, missing rates block new foreign-currency vouchers
- [x] Cash-box linkage blocker removed; picker verified without creating financial test records (persisted voucher creation remains untested)
- [x] Custody settlement: settlement screen with expense lines, auto journal (DR expenses + DR cash return, CR custody)
- [x] Block vouchers when cash box / bank has no linked chart account
- [x] Chart of accounts: new account must have a parent (inherits type, level)
- [x] Income statement: Revenue, Direct costs, Station costs, Gross profit, G&A, Other items, Net profit
- [x] Calendar picker on every date field in accounting/treasury tabs

- [x] Rebuild treasury overview with financial cards, real-data charts and internal balance-equation tab; authenticated desktop/mobile, period controls, account selection, Excel download and Meeza voucher navigation verified without new financial records.
- [x] Arabic interface displays fully right-to-left: direction provider, tabs/menus/dialogs/tables flip with the language, charts mirror their axes; verified in Arabic and English on desktop and phone.

- [x] Open Treasury accounts on the Treasury overview and display the shared welcome banner with name, date and live clock; authenticated root redirect, reload, desktop/mobile layout and two landing-rule tests verified.

- [x] Vendor contracts and price lists (Egypt Air, EMAAS, Marsa Alam airport) under Contracts and Prices; provider cost calculated in the service report Handling tab; Egypt Air cost verified in the app, EMAAS by tests only
- [x] Copy the provider's calculated total into the report's Handling Fee; verified in the app
- [x] Apply Marsa Alam reduced landing and parking fees (04/11/2026 - 31/03/2027) in Civil Aviation calculations; tested by rules only, not on a saved RMF report; housing is not charged at RMF by the existing rules
- [x] EAS price list loaded (205 price lines) and EAS work orders priced; A320 at Cairo, transit, toilet, push-back with tax and passenger steps by half hours verified in the app
- [x] Jazeera Airways added with its ground handling contract and 2027/2028 price list; contract price list verified in the app
- [x] Jazeera invoice rules: per-flight charge matched against all 413 sample flights and the sample credit note; report Handling tab and monthly documents verified in the app without saving a flight or an invoice
- [ ] Create a real Jazeera monthly handling invoice from approved reports — not exercised yet; waits on the first approved Jazeera service reports
- [ ] Real Jazeera contract number — waits on the user (LNK-CTR-2027-J9-GH is a placeholder)
- [x] Irregularity Reports: PDF per report in the Security Irregularity Report form and Excel record in the AVSEC register layout; form fields added, editing added; verified in the app with a test report (removed)

- [x] Irregularity report station/year 000/001 numbering, locked station/creation dates, full-field sorted Excel and signature-free PDF verified in the app as a temporary test user; test reports removed.
- [x] Existing reports renumbered as IRR-2026-LUXOR-000 and IRR-2026-RMF-000; both dates aligned with original creation.

- [x] Jazeera Airways service report rules: larger Security/Handling tabs; no Civil Aviation tab, estimated billing or parking/housing charges; delay time as HH:MM; printing and sealing always charged; check-in system provider (IPORT charged per passenger out); Wheelchairs-In/Out; Service Provider shown but locked; verified in the app on an unsaved new report as a temporary test user, not on a clearance-created flight (none exists yet)

- [x] Station Handling save fixed (report linked to its flight, sent for review), pipeline step 1 on arrival and step 2 after saving, charges hidden in Clearance/Station/Operations for all airlines, Jazeera Flight Info without Services & Tags and Currency, validated HH:MM time boxes; verified in the app as a temporary Cairo station user (test report removed)
- [x] Security report list, task sheet and Excel export show no amounts to Station/Operations; verified in the app as a temporary Operations user
- [x] Final review: Handling Fee and provider cost changeable only by Accounts (database rule), approve/reject only by Operations, provider price lists hidden from Station/Operations, HH:MM checked in form and database, Accounts can now save Handling reports, list updates at once after Approve/Reject; verified in the app and against the database with a temporary test account on three test flights (all removed)
- [ ] Stored amounts on saved reports, invoices and airline contract prices are still readable through the data connection by Station/Operations accounts (hidden on screen only) — needs a change to the protected flight views; waits on the user's approval
- [ ] Catering, fuel and hotel line prices and the calculated civil aviation amounts are not locked to Accounts in the database — waits on the user's decision
- [x] Security/Handling account split: station accounts and secops see Security only, operations sees Handling only; security report view closed to people not signed in (owner approved 29/12/2026)
- [x] Handling station accounts created for CAI, SPX, ATZ, HMB, LXR and Borg El Arab (ALY); each checked by signing in
- [x] Account / Operator locked for Station and Operations in Handling service reports (screen and database)
- [x] Unify Clearance and Operations operational Excel exports, including flight dates and saved report details; browser downloads match all 99 Handling rows / 79 columns and one completed Security flight / 44 columns, including every value and both dates. Nine focused tests and typecheck pass. Existing list filters and Security workflow tabs remain unchanged; no real flight/report modified.
