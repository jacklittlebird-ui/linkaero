import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, ListOrdered, Plus, Handshake } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useVendorContracts, vendorContractsKey, type VendorContract } from "@/hooks/useVendorRates";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { GROUND_HANDLING, KNOWN_HANDLING_VENDORS, VENDOR_CATEGORIES, vendorProviderKey } from "@/lib/vendorContracts";

const inputCls = "w-full px-3 py-1.5 text-sm border rounded bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary";
const dmy = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1 ${className || ""}`}><span className="text-xs font-medium text-muted-foreground">{label}</span>{children}</label>;
}

type Draft = Omit<VendorContract, "id"> & { id: string | null; known: string };

const blank = (category: string): Draft => ({
  id: null, known: "", provider: "", vendor_name: "", service_category: category, contract_no: "", title: "", stations: "", service_scope: "",
  currency: "USD", start_date: null, end_date: null, status: "Active", payment_terms: "", notes: "",
});

/**
 * Contracts with the companies that serve our flights (handling providers, airports).
 * A vendor is created here first; its price list then opens under Prices → Vendor Prices.
 * `category` shows one service category; `exclude` shows every category but that one.
 */
export function VendorContractsPanel({ category, exclude }: { category?: string; exclude?: string }) {
  const { data: all = [], isLoading, error } = useVendorContracts();
  const contracts = all.filter(c => (category ? c.service_category === category : true) && (exclude ? c.service_category !== exclude : true));
  const queryClient = useQueryClient();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const newCategory = category || VENDOR_CATEGORIES.find(c => c !== exclude) || "Other";
  const freeKnown = KNOWN_HANDLING_VENDORS.filter(k => !all.some(c => c.provider === k.provider));

  const save = async () => {
    if (!edit) return;
    const name = edit.vendor_name.trim();
    if (!name) return toast.error("Enter the vendor name.");
    if (edit.start_date && edit.end_date && edit.end_date < edit.start_date) return toast.error("Valid to must be after Valid from.");
    const fields = {
      vendor_name: name, service_category: edit.service_category,
      contract_no: edit.contract_no.trim(), title: edit.title.trim(), stations: edit.stations.trim(), service_scope: edit.service_scope.trim(),
      currency: edit.currency, start_date: edit.start_date || null, end_date: edit.end_date || null, status: edit.status,
      payment_terms: edit.payment_terms.trim(), notes: edit.notes, updated_at: new Date().toISOString(),
    };
    let provider = edit.provider;
    setSaving(true);
    let res;
    if (edit.id) {
      res = await supabase.from("vendor_contracts").update(fields).eq("id", edit.id).select("id");
    } else {
      provider = edit.known || vendorProviderKey(name);
      if (!provider) { setSaving(false); return toast.error("Enter the vendor name in English letters or numbers."); }
      if (all.some(c => c.provider === provider)) { setSaving(false); return toast.error("This vendor already has a contract. Edit it instead."); }
      res = await supabase.from("vendor_contracts").insert({ ...fields, provider }).select("id");
    }
    setSaving(false);
    if (res.error) return toast.error(res.error.code === "42501" ? "Only admins and the contracts team can save vendor contracts." : res.error.message);
    if (!res.data?.length) return toast.error("Only admins and the contracts team can save vendor contracts.");
    toast.success(edit.id ? "Vendor contract saved" : "Vendor contract created. Add its prices under Vendor Prices.");
    setEdit(null);
    queryClient.invalidateQueries({ queryKey: vendorContractsKey });
  };

  if (isLoading) return <div className="text-sm text-muted-foreground py-10 text-center">Loading vendor contracts…</div>;
  if (error) return <div className="text-sm text-destructive py-10 text-center">Could not load vendor contracts.</div>;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="me-auto">
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Handshake size={16} className="text-primary" /> {category === GROUND_HANDLING ? "Handling providers (vendor contracts)" : "Vendor contracts"}
            <span className="text-xs bg-muted px-1.5 py-0.5 rounded-full">{contracts.length}</span>
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            {category === GROUND_HANDLING
              ? "The companies that handle our flights. Create the contract here; its price list then opens in Vendor Prices and costs the service report Handling tab."
              : "Agreements with airports and other suppliers. Create the contract here; its price list then opens in Vendor Prices."}
          </p>
        </div>
        <button type="button" onClick={() => setEdit(blank(newCategory))} className="toolbar-btn-primary"><Plus size={14} /> New vendor contract</button>
      </div>
      {contracts.length === 0 && <div className="bg-card border rounded-lg p-8 text-center text-sm text-muted-foreground">No vendor contracts here yet.</div>}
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
                <Link to={`/vendor-equipment?provider=${c.provider}`} className="toolbar-btn-outline"><ListOrdered size={14} /> {priced ? "Prices" : "Add prices"}</Link>
                <button type="button" onClick={() => setEdit({ ...c, known: "" })} className="toolbar-btn-outline"><Pencil size={14} /> Edit contract</button>
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={!!edit} onOpenChange={o => !o && setEdit(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{edit?.id ? `Vendor contract — ${edit.vendor_name}` : "New vendor contract"}</DialogTitle></DialogHeader>
          {edit && (
            <div className="grid grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto pe-1">
              {!edit.id && edit.service_category === GROUND_HANDLING && freeKnown.length > 0 && (
                <Field label="Handling provider" className="col-span-2">
                  <select className={inputCls} value={edit.known} onChange={e => {
                    const k = freeKnown.find(f => f.provider === e.target.value);
                    setEdit({ ...edit, known: e.target.value, vendor_name: k ? k.name : edit.vendor_name });
                  }}>
                    <option value="">Another vendor</option>
                    {freeKnown.map(k => <option key={k.provider} value={k.provider}>{k.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Vendor name"><input className={inputCls} value={edit.vendor_name} onChange={e => setEdit({ ...edit, vendor_name: e.target.value })} /></Field>
              <Field label="Service category">
                <select className={inputCls} value={edit.service_category} onChange={e => setEdit({ ...edit, service_category: e.target.value, known: "" })}>
                  {VENDOR_CATEGORIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </Field>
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
              <Field label="Currency">
                <select className={inputCls} value={edit.currency} onChange={e => setEdit({ ...edit, currency: e.target.value })}>
                  <option>USD</option><option>EUR</option><option>EGP</option>
                </select>
              </Field>
              <Field label="Payment terms" className="col-span-2"><input className={inputCls} value={edit.payment_terms} onChange={e => setEdit({ ...edit, payment_terms: e.target.value })} /></Field>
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
    </section>
  );
}
