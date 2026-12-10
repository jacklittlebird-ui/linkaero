# Handling tab in the new Handling service report

## What the user gets
- In Service Reports → Handling → New Service Report, a new **Handling** tab appears right after **Civil Aviation**.
- At the top of the tab: a **Service Provider** dropdown with the allowed providers for this flight.
- Below it, the provider's own work order form, matching the paper forms that were uploaded.
- No costs for now. The forms record only quantities and times. Costs per provider come later.

## Who can be chosen as provider
- **Egypt Air Ground Services** — every station.
- **EAS** — every station.
- **EMAAS** — RMF only. When the station is RMF, EMAAS is picked automatically and is the only provider offered.
- **ZAS** — military flights at military airports only. No airport is marked as military yet, so ZAS stays hidden for now. A military flight at a normal airport gets Egypt Air or EAS.
- Changing the station or flight type clears a provider that is no longer allowed and shows a short notice.

## Work order forms
**Egypt Air (Aircraft Handling Work Order)**
- Header: work order number, shift, terminal, type of handling (Full / Ramp / Cargo / Ground Services), flight situation (Turnaround / Transit / Night Stop / Technical / Ferry), payment (Cash / Debit), passengers ARR/DEP, cargo offloading/loading KGS, operation notes.
- Four sections, each with a tick, quantity, and From/To times for the per-hour items:
  Services per Unit, Services per Hour, Services per Unit (Request), Services per Hour (Request & Excess), each listing the exact items from the form (Chocks, Marshalling, Passenger Steps, GPU, …), plus free "other" rows.
- Open/close names for the customer and for Egypt Air.

**EAS and EMAAS (Ground Handling Charge Note)**
- Header: charge note number, ramp officer, head loader, position, gate, pax in/out/transit, remarks.
- Two coded lists: Service Requested Per Unit (code, name, qty) and Per Hour (code, name, qty, from, to), using the codes on each form (EAS 100–250 and 201–218, EMAAS adds 141 Wheel Chair, 251, 253, 254 DCS & Departure fees), plus "Others".
- Names for ramp agent, ramp supervisor and airline rep.

**ZAS**
- No ZAS form was uploaded, so ZAS uses the EAS layout until the real form is provided.

Times use the existing masked HH:MM inputs. Labels sit above fields with no placeholders.

## Technical details
- Add `{ key: "handling", label: "Handling" }` after `civil-aviation` in `REPORT_TABS` (ReportFormTypes.ts) and render it in TabbedReportForm.tsx.
- New `src/lib/handlingWorkOrders.ts`: provider definitions, item catalogs per template (`egyptair`, `charge_note_eas`, `charge_note_emaas`), and `allowedHandlingProviders({ stationIata, isMilitaryFlight, isMilitaryAirport })`. Military airport = an empty set for now, ready to fill in later.
- Store the selection and entries inside `service_reports.task_sheet_data.handling_work_order` as JSON `{ provider, header, lines[] }`, with each line holding `code`, `qty`, `from` and `to`. No schema change, and the frozen flight-identity architecture is respected (station/flight type are read from the flight).
- New `src/components/serviceReport/HandlingWorkOrderTab.tsx` with sub-forms for the two templates.
- Tests in `src/lib/handlingWorkOrders.test.ts`: RMF → only EMAAS; CAI → Egypt Air + EAS; military flight at a normal airport → Egypt Air + EAS, no ZAS.
- Save a memory with the provider rules; AGENTS.md rule on where work-order data lives.

## Later
- Cost per item and per provider.
- Marking airports as military (turns ZAS on).
- ZAS's real work order layout.
