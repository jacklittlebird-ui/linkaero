# Complete the EMAAS work order

## What is missing today
The paper EMAAS charge note (RMF) prints 32 rows on each side. The app shows each service only once, so the per-hour side has 18 rows instead of 32 and the two sides no longer line up row by row like the paper.

Rows the paper repeats (each repeat is its own line, so a service used more than once, such as a GPU connected several times, can have its own quantity and From/To times):

```text
Per Unit:  120 PASSENGER TRANSP O PER TRIP  x3
Per Hour:  204 GROUND POWER UNIT            x4
           205 CONVEYOR BELT                x3
           206 PASSENGER STEPS              x4
           208 TRACTOR                      x2
           211 PALLET DOLLY                 x2
           214 BAGGAGE CARTS                x2
           217 SEMI SKILLED WORKER          x2
           254 DCS & Departure fees         x2
```

## Changes
1. Rebuild the EMAAS lists to match the paper exactly, row by row, in printed order, including the repeated rows above (32 per side, then the existing "Others" rows).
2. Each repeated row gets its own entry, so typing in one does not fill the others.
3. EAS, Egypt Air and ZAS forms stay as they are.
4. Check in the preview: open a new Handling report at RMF, choose EMAAS, compare both columns with the paper and type into two GPU rows separately.

## Technical details
- `src/lib/handlingWorkOrders.ts`: rewrite `EMAAS_UNIT` / `EMAAS_HOUR`; repeated codes use distinct keys (`204`, `204-2`, `204-3`, ...) while displaying the same printed code. Saved line keys for first occurrences are unchanged, so any EMAAS report already saved keeps its entries.
- No database change.
