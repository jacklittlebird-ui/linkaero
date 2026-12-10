# Make the Handling tab scrollable and shorter

## What changes for you
- The service report window scrolls again, so you can move up and down through the Handling tab (and every other tab).
- The Handling work order gets much shorter:
  - Each section (for example "Service Requested Per Unit") folds open and closed. Only the first one starts open.
  - Per-unit services show in two columns side by side instead of one long list.
  - A **Show used only** switch hides services with no quantity, which helps when you review a filled report.
  - The provider choice and the section headings stay pinned at the top while you scroll, so you always know where you are.
- Nothing you entered changes, and the way it is saved stays the same.

## Technical details
- Cause: the report window's scrolling body (`flex-1 overflow-y-auto` inside a `max-h-[95vh] flex flex-col` box in TabbedReportForm.tsx) has no `min-h-0`, so it grows past the window instead of scrolling. Add `min-h-0` there. This fixes every tab.
- HandlingWorkOrderTab.tsx:
  - Wrap each section in a collapsible (`Collapsible` from ui). The open state is local, with the first section open by default.
  - Lay out per-unit rows in a `md:grid-cols-2` grid of compact rows (code, name, qty). Per-hour sections keep a table with tighter row height.
  - Add a "Show used only" switch that filters rows to those with a qty or a filled other line.
  - Make the provider bar `sticky top-0` inside the scroll area.
- Check in the browser: open a new Handling report, pick EAS, and scroll from top to bottom with the wheel to confirm the bottom section is reachable.
