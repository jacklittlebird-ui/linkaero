import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, ListOrdered } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useVendorContracts, vendorContractsKey, type VendorContract } from "@/hooks/useVendorRates";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";

const inputCls = "w-full px-3 py-1.5 text-sm border rounded bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary";
const dmy = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1 ${className || ""}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}

/** Contracts with the companies that serve our flights (handling providers, airports), each linked to its price list. */
export function VendorContractsPanel() {
  const { data: contracts = [], isLoading, error } = useVendorContracts();
  const queryClient = useQueryClient();
  const [edit, setEdit] = useState<VendorContract | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!edit) return;
    setSaving(true);
    const { data, error: e } = await supabase.from("vendor_contracts").update({
      contract_no: edit.contract_no.trim(), title: edit.title.trim(), stations: edit.stations.trim(), service_scope: edit.service_scope.trim(),
      start_date: edit.start_date || null, end_date: edit.end_date || null, status: edit.status,
      payment_terms: edit.payment_terms.trim(), notes: edit.notes, updated_at: new Date().toISOString(),
    }).eq("id", edit.id).select("id");
    setSaving(false);
    if (e) return toast.error(e.message);
    if (!data?.length) return toast.error("Only admins and the contracts team can edit vendor contracts.");
    toast.success("Vendor contract saved");
    setEdit(null);
    queryClient.invalidateQueries({ queryKey: vendorContractsKey });
  };

  if (isLoading) return <div className="text-sm text-muted-foreground py-10 text-center">Loading vendor contracts…</div>;
  if (error) return <div className="text-sm text-destructive py-10 text-center">Could not load vendor contracts.</div>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Agreements with handling providers and airports. Their prices drive the provider cost in the service report Handling tab.</p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {contracts.map(c => {
          const priced = c.rates.length > 0;
          return (
            <div key={c.id} className="bg-card border rounded-lg p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-foreground">{c.vendor_name}</h3>
                  <p className="text-sm text-muted-foreground">{c.title}</p>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${c.status === "Active" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{c.status}</span>
              </div>
              <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">Contract no.</dt><dd className="font-medium">{c.contract_no || "Not entered"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Valid from</dt><dd className="font-medium" dir="ltr">{dmy(c.start_date) || "Not entered"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Valid to</dt><dd className="font-medium" dir="ltr">{dmy(c.end_date) || "Open"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Stations</dt><dd className="font-medium">{c.stations || "—"}</dd></div>
                <div className="col-span-2"><dt className="text-xs text-muted-foreground">Scope</dt><dd className="font-medium">{c.service_scope || "—"}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Currency</dt><dd className="font-medium">{c.currency}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Price lines</dt><dd className="font-medium">{priced ? c.rates.length : "None yet"}</dd></div>
              </dl>
              {c.notes && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-primary font-medium">Terms and conditions</summary>
                  <ul className="mt-2 list-disc ps-5 space-y-1 text-muted-foreground">
                    {c.notes.split("\n").filter(Boolean).map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </details>
              )}
              <div className="flex gap-2 pt-1">
                <Link to={`/vendor-equipment?provider=${c.provider}`} className="toolbar-btn-outline"><ListOrdered size={14} /> Prices</Link>
                <button type="button" onClick={() => setEdit(c)} className="toolbar-btn-outline"><Pencil size={14} /> Edit contract</button>
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={!!edit} onOpenChange={o => !o && setEdit(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Vendor contract — {edit?.vendor_name}</DialogTitle></DialogHeader>
          {edit && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Contract no."><input className={inputCls} value={edit.contract_no} onChange={e => setEdit({ ...edit, contract_no: e.target.value })} /></Field>
              <Field label="Status">
                <select className={inputCls} value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value })}>
                  <option>Active</option><option>Pending</option><option>Expired</option><option>Terminated</option>
                </select>
              </Field>
              <Field label="Title" className="col-span-2"><input className={inputCls} value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} /></Field>
              <Field label="Valid from"><DateInput value={edit.start_date || ""} onChange={e => setEdit({ ...edit, start_date: e.target.value || null })} /></Field>
              <Field label="Valid to (empty = open)"><DateInput value={edit.end_date || ""} onChange={e => setEdit({ ...edit, end_date: e.target.value || null })} /></Field>
              <Field label="Stations"><input className={inputCls} value={edit.stations} onChange={e => setEdit({ ...edit, stations: e.target.value })} /></Field>
              <Field label="Payment terms"><input className={inputCls} value={edit.payment_terms} onChange={e => setEdit({ ...edit, payment_terms: e.target.value })} /></Field>
              <Field label="Scope" className="col-span-2"><input className={inputCls} value={edit.service_scope} onChange={e => setEdit({ ...edit, service_scope: e.target.value })} /></Field>
              <Field label="Terms and conditions (one per line)" className="col-span-2">
                <textarea rows={7} className={inputCls} value={edit.notes} onChange={e => setEdit({ ...edit, notes: e.target.value })} />
              </Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
