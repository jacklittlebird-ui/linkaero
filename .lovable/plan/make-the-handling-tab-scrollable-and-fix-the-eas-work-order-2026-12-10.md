# Make the Handling tab scrollable and fix the EAS work order

## What changes for you
- **Scrolling:** the service report window scrolls again, so you can move up and down through the Handling tab and every other tab.
- **EAS work order looks like the paper form:** one table with "Service Requested Per Unit" on the left and "Service Requested Per Hour" on the right, matching the printed EAS sheet row by row.
  - Codes and service names are written exactly as printed, in capitals: 100 LOAD SHEET … 250 TRANSP. FROM A/P TO HTL AND V.V on the left, and 201 LOADING PLATFORM L. DECK … MINI VAN INCLUDING DRIVER (DEP.) on the right.
  - The blank 2061 and 2071 rows are kept, plus one empty row at the bottom for other services.
  - The header matches the sheet: Date, Airline Name, Station, Ramp Officer, Head Loader, Del., Pos, Gate, Remarks. The signatures at the bottom are E.A.S. Ramp Agent, E.A.S. Ramp Supervisor and Airline Rep.
- **EMAAS** gets the same side-by-side layout with its own printed list. **Egypt Air** keeps its four sections.
- **Shorter page:**
  - Each Egypt Air section folds open and closed.
  - A **Show used only** switch hides services with no quantity.
  - The provider choice stays pinned at the top while you scroll.
- Nothing you already entered changes.

## Technical details
- **Scrolling fix:** in TabbedReportForm.tsx, the scrolling body (`flex-1 overflow-y-auto` inside `max-h-[95vh] flex flex-col`) lacks `min-h-0`, so it grows past the window. Add `min-h-0`.
- **Catalogs** in src/lib/handlingWorkOrders.ts:
  - Replace the EAS and EMAAS item lists with paired rows `{ unit?: {code,name}, hour?: {code,name} }`, in the printed order and with the printed names.
  - Line keys stay `unit:<code>` / `hour:<code>`. For codes printed more than once on the EMAAS sheet, add a row index so each line is unique.
- **HandlingWorkOrderTab.tsx:**
  - Render the charge-note template as one 8-column table: Code, Service Name, Qty | Code, Service Name, Qty, From, To.
  - Make the header grid match the sheet fields.
  - Add a Collapsible for each Egypt Air section, the "Show used only" switch, and a sticky provider bar.
- **Check:** in the browser, open a new Handling report, pick EAS, compare the rows with the scan, and scroll from top to bottom.
