# Treasury overview print: no margins, signatures on every page, orientation choice

## What changes
- Printing from the treasury overview (statement, T-Account, pending items and advances) asks for the paper direction first: Portrait or Landscape.
- Page margins are removed, so the content uses the whole sheet.
- The signature line (أمين الخزينة، المراجع، رئيس الحسابات، المدير المالي، يعتمد) is printed at the bottom of every page, including when a table runs onto extra pages, and never covers table rows.
- The one-page/three-page rule stays, measured against the chosen direction.

## Technical details
- `src/lib/printTable.ts` `printRtlReport`: add `orientation?: "portrait" | "landscape"`; `@page{size:A4 <orientation>;margin:0}`; reserve bottom space with a repeating `tfoot` spacer per table plus a fixed `.sig` at `bottom:0`, so it repeats on every physical page; the fit check uses the height for the chosen direction (297mm or 210mm minus the signature band).
- Treasury overview print button: a small menu with "طباعة طولي" / "طباعة عرضي" that passes the orientation.
- Check in the browser that both choices open the print page with the right `@page` size and the signature on each page.
