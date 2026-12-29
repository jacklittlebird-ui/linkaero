# Architecture rules
- Treasury receipt/payment forms use one editable narrative for expense_item and description; shared normalization prevents conflicting voucher and accounting text while preserving legacy expense-only entries on edit.
- Treasury overview projects non-void saved voucher movements by configured cash-account pool and counterpart lines; one funding voucher affects each pool once without prematurely posting the ledger.
- Treasury edits synchronize unposted journals, posted vouchers require reversal rather than direct changes, and private per-user broadcasts invalidate operational views while persistent cashier notices record edits and voids.
- Collection-cheque voucher approval preserves the linked invoice's unpaid status; this prevents treating an uncleared instrument as collected cash.
- Supplier collection-cheque validation is shared by the form and its database guard, without customer or invoice requirements; this prevents the screen accepting a cheque that saving rejects.
- Treasury voucher tabs derive directly from URL search parameters and tab changes preserve other parameters; this keeps sidebar links and browser history synchronized without duplicate tab state.
- AppLayout's workspace owns desktop intrinsic content width so headers, statistics and wide tables scroll together; mobile keeps viewport width and local table scrolling to prevent clipping.
- Cash-box options are configured records linked to exact posting accounts in the chart, never chart IDs passed as cash-box IDs; this preserves voucher foreign keys and ledger linkage.
- Treasury entry uses paginated posting-account loading and normalized Arabic/code search; this prevents API row caps and spelling variants hiding chart accounts.
- Treasury voucher numbers are reserved atomically for the authenticated user when opening the form and consumed by the insert trigger, with insert-time numbering for legacy clients; CBE side rates are enforced server-side without altering unchanged historical vouchers.
- Airline-specific Air France staff fields and print rows share a single definition in the security task-sheet module; this prevents arrival/departure labels and saved keys drifting between the form and PDF.
- Store airline-specific operational fields in existing task_sheet_data JSON, retaining flight_schedules as the flight identity source; this avoids schema changes and preserves the frozen SSoT architecture.
- Keep the Vercel asset proxy rewrite before the SPA fallback so uploaded report logos and print-image requests resolve to images rather than index.html on self-hosted deployments.- Treasury vouchers require their cash box/bank to be linked to a chart account (DB trigger), and custody settlement posts its own multi-line journal via settle_custody_with_lines; this keeps every treasury movement on exact ledger accounts.
- Income statement sections are classified by account code in src/lib/incomeStatement.ts; one place to adjust the revenue/cost/station/admin/other split.
- Treasury Vouchers are the single entry point for all cash/bank receipts and payments (Treasury nav links point there); bank-to-cash cheques go through the Cash in Transit account (code 120130001) as two vouchers, so cash only increases when the cashier receives it and nothing is double-posted.
- Treasury cost-voucher suppliers come from chart posting accounts under code 221 (supplier_account_id), and flight cost reporting reads treasury_vouchers.flight_no/flight_date; new supplier accounts appear without extra setup.
- Treasury range statements and monthly flight-cost reports load all matching vouchers in ordered pages and refresh after voucher changes; this prevents API row limits and cached reports hiding financial movements.
- Treasury advances are reported separately from custody and repaid only through record_advance_recovery, which creates a posted receipt voucher; this keeps HR balances, cash and the ledger consistent.
- Cost vouchers enforce airline, station, service type and supplier both in the form and with a database trigger; this keeps cost reports complete for all clients.

- Treasury charts consume the same projected pool movements and currency-scoped summaries as statements; this keeps visual analytics consistent without combining currencies or changing ledger logic.
- Treasury dashboard all-currency balances remain separate per currency, and currency selection opens today's statement; quick-entry URL flags are consumed after cash accounts load to open the existing voucher form once.
- Treasury pool and metric cards open all-history, all-currency detail statements from the same projected movements; daily currency selection remains independent so card drill-down never hides older transactions.
- The Arabic interface renders right-to-left: the app tree wraps Radix `DirectionProvider` with the live i18n direction, shared UI primitives use logical (start/end) utilities, and numeric/chart text stays isolated left-to-right; this keeps tabs, menus, dialogs, tables and charts flipping together with the language.

- Resolve the root landing page from the hydrated active channel, and share the welcome banner between operational home pages; this avoids a main-dashboard flash for Treasury and keeps greeting, clock and background selection consistent.
- Changing a flight's airline relinks its security dispatches to the new airline's contract and clears uninvoiced saved charges (DB trigger); stale contracts must never price a flight.
- Meeza card funding is a movement kind inside the ordinary treasury payment (PAY serial); Meeza card payments use the same payment form with their own MZA serial, assigned server-side from the cash account kind.
- Handling service-report work orders live in service_reports.handling_work_order (JSON) and provider eligibility in src/lib/handlingWorkOrders.ts; the form loads that column from the base table because the frozen flight view predates it.

- Vendor prices live in vendor_contracts / vendor_handling_rates (match_keys link a price to work-order lines or aircraft families) and each price list's charging rules in src/lib/handlingVendorCost.ts; prices stay editable without code while rules stay tested in one place.
- The Handling tab saves its calculated cost inside handling_work_order and the report form copies a priced provider's total into handlingFee; providers without a price list never overwrite the entered fee.
- Vendor contracts carry a service_category that files them under the matching Contracts tab, and Vendor Prices tabs are derived from those contracts; a price list never exists without its contract.
- Airline handling contracts keep prices and percentages in contracts.handling_terms (JSON) and charging rules in src/lib/airlineHandlingBilling.ts; per-flight invoice inputs live in service_reports.airline_billing, read from the base table because the frozen flight view predates it.
- Contract-billed monthly documents are saved as EGP invoices whose notes carry a printable document (__BILLDOC__); they are never classified as Security and print through the standard small invoice view.
- The irregularity form PDF and the AVSEC register Excel are built from data in src/lib/irregularityReport*.ts (canvas-drawn pages, exceljs workbook), not from screenshots of the page; this keeps Arabic text and the paper layouts correct regardless of the app's styling.

- Irregularity report identity is assigned by a database trigger using profile station, Cairo creation date and atomic station/year counters; immutable identity fields are omitted from client writes to keep concurrency and edit rules consistent.
- Screens decide whether to show fees, prices and totals through canSeeCharges in src/lib/chargeVisibility.ts; one place defines which portals see charges.
- Handling report money and review rules are enforced by the guard_service_report_rules trigger (fee and provider cost only by finance roles, approve/reject only by operations or finance, valid HH:MM on changed times); screens only mirror it, and server functions that reset approval set app.sr_review_reset first.
- Accounts limited to Security or Handling are rows in user_service_scopes, enforced by restrictive database policies and mirrored by src/lib/serviceScope.ts; new flight or report tables need the same policy so no screen can leak the other service.
