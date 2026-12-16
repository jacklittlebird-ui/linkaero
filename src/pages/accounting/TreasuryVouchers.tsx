// Treasury Vouchers — aligned with "Treasury Spec AR v4"
// -------------------------------------------------------------
// Two umbrellas:
//   • Receipt voucher (one type)
//   • Payment vouchers (4 independent subtypes):
//       general | pending_custody | advance | cost
//
// Rules enforced here and in the database triggers:
//   • Custody vouchers create NO journal entry while outstanding — the
//     accounting entry is only created at settlement (settle_pending_custody).
//   • "Company custody" vs "Current-account custody" is a classification /
//     reporting split only — identical accounting treatment.
//   • Advance vouchers require finance-manager e-approval before printing
//     or posting, and carry a repayment plan (full or 2/3/4/6 months).
//   • Cost vouchers require the 4 cost centres and trigger the "account 8"
//     rule (flight link mandatory).
//   • Balance: opening + receipts − payments = cash balance
//              − outstanding custody − outstanding advances = final available.

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import {
  Receipt, ArrowDownCircle, ArrowUpCircle, Clock, Plus, Download,
  CheckCircle2, Send, Ban, FileCheck2, Printer, Wallet, HandCoins, RefreshCw,
} from "lucide-react";
import { exportToExcel } from "@/lib/exportExcel";
import { format } from "date-fns";
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateInput, CalendarButton } from "@/components/ui/date-input";
import linkAeroLogo from "@/assets/linkaero-logo.png";
import { ChevronsUpDown, Check, Pencil, Trash2 } from "lucide-react";
import { collectionChequeReceiptError, isSupplierCollectionCheque, filterTreasuryAccounts, selectTreasuryRate, treasuryTabFromParams, treasuryTabParams, treasuryVoucherNarrative, type TreasuryTab } from "@/lib/treasuryEntry";
import { costCentresComplete, isOperationalVoucher, type TreasuryPool } from "@/lib/treasuryBalance";
import { useTreasuryChanges } from "@/hooks/useTreasuryChanges";
import TreasuryNotices from "@/components/treasury/TreasuryNotices";

type VoucherType = "receipt" | "payment" | "pending";
type PaymentSubtype = "general" | "pending_custody" | "advance" | "cost";
type VoucherStatus =
  | "draft" | "pending_approval" | "approved" | "posted" | "settled" | "void";
type TabKey = TreasuryTab;

// Editing is allowed only before posting to the ledger.
const EDITABLE_STATUSES: VoucherStatus[] = ["draft", "pending_approval", "approved"];

const STATUS_VARIANT: Record<VoucherStatus, "default" | "secondary" | "destructive" | "outline"> = {
  draft: "outline",
  pending_approval: "secondary",
  approved: "default",
  posted: "default",
  settled: "default",
  void: "destructive",
};

const STATUS_LABEL: Record<VoucherStatus, string> = {
  draft: "Draft",
  pending_approval: "Pending Approval",
  approved: "Approved",
  posted: "Posted",
  settled: "Settled",
  void: "Void",
};

const SUBTYPE_LABEL: Record<PaymentSubtype, string> = {
  general: "General Payment",
  pending_custody: "Pending Custody",
  advance: "Advance",
  cost: "Cost Voucher",
};

const SUBTYPE_LABEL_AR: Record<PaymentSubtype, string> = {
  general: "إيصال صرف عام",
  pending_custody: "إيصال صرف معلق",
  advance: "إيصال صرف سلف",
  cost: "إيصال صرف تكلفة",
};


// Spec §2.1 — supported treasury currencies (EGP is the base/reporting currency)
const CURRENCIES = ["EGP", "USD", "EUR", "GBP", "CHF", "MAD", "JOD", "AED", "SAR"] as const;
const PARTY_TYPES = ["Customer", "Supplier", "Employee", "Other"] as const;
const REPAYMENT_PLANS: { value: string; label: string }[] = [
  { value: "full", label: "Full deduction at month end" },
  { value: "2", label: "2 monthly instalments" },
  { value: "3", label: "3 monthly instalments" },
  { value: "4", label: "4 monthly instalments" },
  { value: "6", label: "6 monthly instalments" },
];

interface Voucher {
  id: string;
  voucher_no: string;
  voucher_type: VoucherType;
  payment_subtype: PaymentSubtype | null;
  pending_kind: "company" | "current" | null;
  movement_kind?: string | null;
  expense_item: string | null;
  voucher_date: string;
  status: VoucherStatus;
  description: string;
  reference: string | null;
  currency: string;
  amount: number;
  exchange_rate: number;
  base_amount: number;
  base_currency: string | null;
  party_type: string | null;
  party_name: string | null;
  bank_account_id: string | null;
  cash_account_id: string | null;
  company_id: string | null;
  station_id: string | null;
  airline_id: string | null;
  supplier_id: string | null;
  supplier_account_id: string | null;
  flight_no: string | null;
  flight_date: string | null;
  service_type: string | null;
  flight_schedule_id: string | null;
  account_id: string | null;
  settled_amount: number | null;
  returned_amount: number;
  recovered_amount: number;
  repayment_plan: string | null;
  finance_approved_by: string | null;
  print_unlocked: boolean;
  notes: string | null;
  posted_at: string | null;
  settled_at: string | null;
  requires_approval: boolean;
  created_at: string;
}

interface Named { id: string; name: string; }
const maskDMY = (raw: string) => {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join("/");
};
const parseDMY = (s: string): string | null => {
  const m = s?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
interface AccountRow { id: string; account_name: string; currency: string; treasury_kind?: string; gl_account_id?: string | null; }
interface GlAccount { id: string; code: string; name: string; name_ar: string | null; account_type?: string; }

const emptyForm = (subtype: PaymentSubtype | null) => ({
  payment_subtype: subtype,
  instrument_mode: "cash" as TreasuryPool,
  cheque_no: "",
  cheque_date: "",
  drawn_on_bank: "",
  voucher_date: format(new Date(), "yyyy-MM-dd"),
  description: "",
  reference: "",
  expense_item: "",
  currency: "EGP",
  amount: 0,
  party_type: "",
  party_name: "",
  pending_kind: "company",
  repayment_plan: "full",
  bank_account_id: "",
  cash_account_id: "",
  company_id: "",
  station_id: "",
  airline_id: "",
  supplier_id: "",
  supplier_account_id: "",
  flight_no: "",
  flight_date: "",
  service_type: "",
  account_id: "",
  flight_schedule_id: "",
  notes: "",
  movement_kind: subtype === null ? "customer" : subtype === "general" ? "supplier" : "",
  invoice_id: "",
  vendor_invoice_id: "",
  on_account: false,
  rate_manual: false,
  manual_rate: 0,
  lines: [{ account_id: "", amount: 0, description: "" }] as VoucherLine[],
});

type VoucherLine = { account_id: string; amount: number; description: string };
const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

// Cash in Transit — the intermediate account for cheques cashed from the bank
// and later deposited into a cash box (avoids double-counting).
export const CASH_IN_TRANSIT_CODE = "120130001";

const RECEIPT_KINDS = [
  { value: "customer", label: "تحصيل من عميل / Customer collection" },
  { value: "financing", label: "تمويل من الجاري / Current-account financing" },
  { value: "cash_in_transit", label: "توريد نقدية بالطريق (شيك مصروف من البنك) / Cash in transit deposit" },
  { value: "other", label: "إيرادات / مقبوضات أخرى / Other" },
];
const PAYMENT_KINDS = [
  { value: "meeza_funding", label: "تمويل كارت ميزة من الخزينة" },
  { value: "supplier", label: "سداد لمورد / Supplier payment" },
  { value: "expense", label: "مصروف عام / General expense" },
  { value: "cash_in_transit", label: "صرف شيك لتمويل الخزينة (نقدية بالطريق) / Cheque to cash in transit" },
  { value: "other", label: "أخرى / Other" },
];

const num = (n: unknown) =>
  Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Searchable chart-of-accounts picker (search by code or by Arabic/English name).
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div className="col-span-2 flex items-center gap-3 pt-2">
      <span className="border-s-4 border-warning ps-2 text-sm font-bold text-navy">{children}</span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function VoucherLivePreview({ isReceipt, title, voucherNo, date, party, amount, currency, rate, treasuryName, lines, accounts, station, description }: {
  isReceipt: boolean; title: string; voucherNo: string; date: string; party: string; amount: number;
  currency: string; rate: number | null; treasuryName: string; lines: VoucherLine[]; accounts: GlAccount[]; station: string; description: string;
}) {
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const accName = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? `${a.code} — ${a.name_ar || a.name}` : "— لم يُحدد الحساب —";
  };
  const tName = treasuryName || "— لم تُحدد الخزينة / البنك —";
  const linesTotal = round2(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0));
  const egp = rate ? amount * rate : null;
  const ready = lines.every((l) => l.account_id && l.amount > 0) && !!treasuryName && amount > 0 && linesTotal === round2(amount);
  const treasuryRow = <tr className={`border-t ${isReceipt ? "bg-destructive/5" : "bg-success/5"}`}>
    <td className={`p-2 ${isReceipt ? "" : "pr-6"}`}>{isReceipt ? "من" : "إلى"} حـ/ {tName}</td>
    <td className="p-2 text-center font-semibold text-destructive">{isReceipt ? fmt(amount) : "—"}</td>
    <td className="p-2 text-center font-semibold text-success">{isReceipt ? "—" : fmt(amount)}</td></tr>;
  const lineRows = lines.map((l, i) => <tr key={i} className={`border-t ${isReceipt ? "bg-success/5" : "bg-destructive/5"}`}>
    <td className={`p-2 ${isReceipt ? "pr-6" : ""}`}>{isReceipt ? "إلى" : "من"} حـ/ {accName(l.account_id)}{l.description ? <div className="text-xs text-muted-foreground">{l.description}</div> : null}</td>
    <td className="p-2 text-center font-semibold text-destructive">{isReceipt ? "—" : fmt(Number(l.amount) || 0)}</td>
    <td className="p-2 text-center font-semibold text-success">{isReceipt ? fmt(Number(l.amount) || 0) : "—"}</td></tr>);
  return (
    <aside className="space-y-4 lg:sticky lg:top-0 self-start">
      <div className="rounded-lg border p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold">{title}</span>
          <span className="text-sm text-muted-foreground">{voucherNo}</span>
        </div>
        <div className="text-sm text-muted-foreground">
          {date ? format(new Date(`${date}T12:00:00`), "dd/MM/yyyy") : ""}{station ? ` • ${station}` : ""}
        </div>
        <div className="rounded-md bg-navy p-3 text-center text-navy-foreground">
          <div className="text-2xl font-bold">{fmt(amount)} <span className="text-base">{currency}</span></div>
          {currency !== "EGP" && <div className="text-sm text-warning">
            {egp !== null ? `المعادل: ${fmt(egp)} EGP` : "لا يوجد سعر صرف"}
          </div>}
        </div>
        <div className="text-sm"><span className="text-muted-foreground">{isReceipt ? "مستلم من: " : "يصرف إلى: "}</span>{party || "—"}</div>
        {description && <div className="text-sm"><span className="text-muted-foreground">البيان: </span>{description}</div>}
      </div>
      <div className="rounded-lg border">
        <div className="flex items-center justify-between border-b px-4 py-2">
          <span className="text-sm font-semibold">معاينة القيد</span>
          <Badge variant={ready ? "default" : "outline"}>{ready ? "قيد متوازن" : "غير مكتمل"}</Badge>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr><th className="p-2 text-right font-medium">الحساب</th><th className="p-2 font-medium">مدين</th><th className="p-2 font-medium">دائن</th></tr>
          </thead>
          <tbody>
            {isReceipt ? <>{treasuryRow}{lineRows}</> : <>{lineRows}{treasuryRow}</>}
            <tr className="border-t bg-navy font-semibold text-navy-foreground"><td className="p-2">الإجمالي</td>
              <td className="p-2 text-center">{fmt(isReceipt ? amount : linesTotal)}</td>
              <td className="p-2 text-center">{fmt(isReceipt ? linesTotal : amount)}</td></tr>
          </tbody>
        </table>
      </div>
    </aside>
  );
}

function AccountPicker({
  accounts, value, onChange, side, label,
}: {
  accounts: GlAccount[];
  value: string;
  onChange: (id: string) => void;
  side: "debit" | "credit";
  label?: string;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const selected = accounts.find((a) => a.id === value);
  const results = useMemo(() => filterTreasuryAccounts(accounts, q), [accounts, q]);

  return (
    <div className="col-span-2">
      <Label>
        {label ?? (side === "debit"
          ? "البند المدين (الخزينة دائنة)"
          : "البند الدائن (الخزينة مدينة)")}
      </Label>
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setQ(""); }} modal>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={open}
            className="w-full justify-between h-auto min-h-10 text-start font-normal" aria-label={label ?? (side === "debit" ? "البند المدين" : "البند الدائن")}>
            <span className="min-w-0 whitespace-normal">{selected ? `${selected.code} — ${selected.name_ar || selected.name}` : "اختر الحساب"}</span>
            <ChevronsUpDown className="ms-2 h-4 w-4 shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command shouldFilter={false}>
            <Label className="block px-3 pt-2">ابحث باسم الحساب أو رقمه</Label>
            <CommandInput value={q} onValueChange={setQ} aria-label="Search account by code or name" />
            <CommandList>
              <CommandEmpty>لا يوجد حساب مطابق</CommandEmpty>
              {results.map((a) => (
                <CommandItem key={a.id} value={a.id} onSelect={() => { onChange(a.id); setOpen(false); }}>
                  <span className="min-w-0 flex-1 whitespace-normal">{a.code} — {a.name_ar || a.name}</span>
                  {a.id === value && <Check className="ms-2 h-4 w-4 shrink-0" />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default function TreasuryVouchersPage() {
  useTreasuryChanges();
  const qc = useQueryClient();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = treasuryTabFromParams(searchParams);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [numberRequest, setNumberRequest] = useState(0);
  const [form, setForm] = useState(emptyForm(null));
  const [editing, setEditing] = useState<Voucher | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | VoucherStatus>("all");
  const [revalDate, setRevalDate] = useState<string>(format(new Date(), "yyyy-MM-dd"));
  const [settleTarget, setSettleTarget] = useState<Voucher | null>(null);
  const [settleLines, setSettleLines] = useState<{ account_id: string; amount: number; description: string }[]>([]);
  const settleSpent = settleLines.reduce((t, l) => t + Number(l.amount || 0), 0);
  const [settleNotes, setSettleNotes] = useState("");
  const [recoverTarget, setRecoverTarget] = useState<Voucher | null>(null);
  const [recoverAmount, setRecoverAmount] = useState<number>(0);

  const { data: voucherNumber, isFetching: numberLoading, isError: numberError } = useQuery({
    queryKey: ["treasury_number_reservation", numberRequest, form.payment_subtype, form.instrument_mode, form.voucher_date],
    enabled: dialogOpen && !!user && !editing,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("reserve_treasury_voucher_number", {
        _subtype: form.instrument_mode === "meeza" ? "meeza" : form.payment_subtype, _date: form.voucher_date,
      });
      if (error) throw error;
      return data as { id: string; voucher_no: string };
    },
  });

  const { data: cbeQuote, isFetching: rateLoading, refetch: refreshRate } = useQuery({
    queryKey: ["treasury_cbe_quote", form.currency, form.voucher_date],
    enabled: dialogOpen && !!user && form.currency !== "EGP",
    queryFn: async () => {
      // Pull today's official rates from the CBE website first (ignored if the site is unreachable).
      await supabase.functions.invoke("sync-cbe-rates").catch(() => null);
      const { data, error } = await supabase.rpc("treasury_cbe_quote", {
        _currency: form.currency as typeof CURRENCIES[number], _date: form.voucher_date,
      });
      if (error) throw error;
      return data as { buy_rate: number; sell_rate: number; rate_date: string; source: string } | null;
    },
  });
  const cbeRate = selectTreasuryRate(form.currency, form.payment_subtype === null ? "receipt" : "payment", cbeQuote ?? null);
  const manualActive = form.rate_manual && form.currency !== "EGP";
  const automaticRate = manualActive ? (Number(form.manual_rate) > 0 ? Number(form.manual_rate) : null) : cbeRate;

  const { data: vouchers = [] } = useQuery({
    queryKey: ["treasury_vouchers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("treasury_vouchers")
        .select("*, je:journal_entries!treasury_vouchers_journal_entry_id_fkey(entry_no)")
        .order("voucher_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Voucher[];
    },
  });

  const { data: balances = [] } = useQuery({
    queryKey: ["v_treasury_balances"],
    queryFn: async () => {
      const { data, error } = await (supabase.from as any)("v_treasury_balances").select("*");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // Spec §2.4 — daily FX revaluation log (each row is backed by a real GL journal entry)
  const { data: fxLog = [] } = useQuery({
    queryKey: ["treasury_fx_daily_log"],
    queryFn: async () => {
      const { data, error } = await (supabase.from as any)("treasury_fx_daily_log")
        .select("*")
        .order("reval_date", { ascending: false })
        .order("id", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  const revalMutation = useMutation({
    mutationFn: async (revalDate: string) => {
      const { data, error } = await (supabase.rpc as any)("run_treasury_daily_revaluation", { p_date: revalDate });
      if (error) throw error;
      return (Array.isArray(data) ? data[0] : data) as { rows_logged: number; total_difference: number } | null;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["treasury_fx_daily_log"] });
      qc.invalidateQueries({ queryKey: ["v_treasury_balances"] });
      if (!res || !res.rows_logged) toast.info("No FX differences to record for this date");
      else toast.success(`${res.rows_logged} FX difference row(s) posted to the general ledger`);
    },
    onError: (e: any) => toast.error(e.message || "Revaluation failed"),
  });



  const { data: companies = [] } = useQuery({
    queryKey: ["companies_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("id,name").order("name");
      if (error) throw error;
      return (data ?? []) as Named[];
    },
  });

  const { data: stations = [] } = useQuery({
    queryKey: ["finance_stations_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_stations").select("id,name,company_id").order("name");
      if (error) throw error;
      return (data ?? []) as (Named & { company_id: string | null })[];
    },
  });

  const { data: airlines = [] } = useQuery({
    queryKey: ["airlines_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("airlines").select("id,name").order("name");
      if (error) throw error;
      return (data ?? []) as Named[];
    },
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ["service_providers_min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("service_providers").select("id,name").order("name");
      if (error) throw error;
      return (data ?? []) as Named[];
    },
  });

  const { data: glAccounts = [] } = useQuery({
    queryKey: ["coa_min_treasury"],
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const accounts: GlAccount[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.from("chart_of_accounts")
          .select("id,code,name,name_ar,account_type").eq("is_group", false).order("code").range(offset, offset + 999);
        if (error) throw error;
        accounts.push(...(data ?? []) as GlAccount[]);
        if (!data || data.length < 1000) break;
      }
      return accounts;
    },
  });

  // Suppliers = posting accounts under the chart's suppliers branch (codes 221…); new supplier accounts appear automatically.
  const supplierAccounts = useMemo(() => glAccounts.filter((a) => a.code.startsWith("221")), [glAccounts]);

  const { data: banks = [] } = useQuery({
    queryKey: ["bank_accounts_min"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_accounts").select("id,account_name,currency").order("account_name");
      if (error) throw error;
      return (data ?? []) as AccountRow[];
    },
  });

  const { data: cash = [], isLoading: cashLoading, isError: cashLoadError } = useQuery({
    queryKey: ["cash_accounts_min"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cash_accounts").select("id,account_name,currency,treasury_kind,gl_account_id").order("account_name");
      if (error) throw error;
      return (data ?? []) as AccountRow[];
    },
  });

  const { data: openInvoices = [] } = useQuery({
    queryKey: ["tv_open_invoices"],
    queryFn: async () => {
      const { data } = await supabase.from("invoices")
        .select("id,invoice_no,operator,total,currency,status")
        .not("status", "in", "(Paid,Cancelled)").order("date", { ascending: false }).limit(500);
      return (data ?? []) as any[];
    },
  });
  const { data: openVendorInvoices = [], isLoading: vendorInvoicesLoading, isError: vendorInvoicesError } = useQuery({
    queryKey: ["tv_open_vendor_invoices"],
    queryFn: async () => {
      const { data, error } = await supabase.from("vendor_invoices")
        .select("id,invoice_no,vendor_name,total,currency,status")
        .not("status", "in", "(Paid,Cancelled)").order("date", { ascending: false }).limit(500);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  const setKind = (kind: string) => {
    const transit = kind === "meeza_funding"
      ? glAccounts.find((a) => a.id === cash.find((c) => c.treasury_kind === "meeza")?.gl_account_id)
      : glAccounts.find((a) => a.code === CASH_IN_TRANSIT_CODE);
    setForm((f) => ({
      ...f, movement_kind: kind, invoice_id: "", vendor_invoice_id: "", on_account: false,
      account_id: ["cash_in_transit", "meeza_funding"].includes(kind) && transit ? transit.id : f.account_id,
      lines: ["cash_in_transit", "meeza_funding"].includes(kind) && transit
        ? [{ ...((f.lines ?? [])[0] ?? { amount: 0, description: "" }), account_id: transit.id }, ...(f.lines ?? []).slice(1)]
        : (f.lines ?? []),
      party_type: kind === "customer" ? "Customer" : kind === "supplier" ? "Supplier" : f.party_type,
    }));
  };

  const matchesTab = (v: Voucher, tab: TabKey) => {
    const kind = cash.find((c) => c.id === v.cash_account_id)?.treasury_kind ?? "cash";
    if (tab === "meeza") return kind === "meeza";
    if (tab === "meeza_funding") return kind === "cash" && v.movement_kind === "meeza_funding";
    if (tab === "collection_receipt") return kind === "collection_cheques" && v.voucher_type === "receipt";
    if (tab === "collection_payment") return kind === "collection_cheques" && v.voucher_type === "payment";
    return kind === "cash" && (tab === "receipt" ? v.voucher_type === "receipt" : v.payment_subtype === tab);
  };

  const filtered = useMemo(
    () => vouchers.filter((v) => matchesTab(v, activeTab) && (statusFilter === "all" || v.status === statusFilter)),
    [vouchers, activeTab, statusFilter, cash],
  );

  const kpis = useMemo(() => {
    const list = vouchers.filter((v) => matchesTab(v, activeTab));
    const amount = list
      .filter(isOperationalVoucher)
      .reduce((s, v) => s + Number(v.base_amount || 0), 0);
    const outstandingCustody = vouchers
      .filter((v) => v.payment_subtype === "pending_custody" && !["settled", "void"].includes(v.status))
      .reduce((s, v) => s + Number(v.base_amount || 0), 0);
    const outstandingAdvances = vouchers
      .filter((v) => v.payment_subtype === "advance" && v.status !== "void")
      .reduce((s, v) => s + Math.max(Number(v.amount || 0) - Number(v.recovered_amount || 0), 0) * Number(v.exchange_rate || 1), 0);
    return {
      total: list.length,
      amount,
      pending: list.filter((v) => ["draft", "pending_approval"].includes(v.status)).length,
      outstandingCustody,
      outstandingAdvances,
    };
  }, [vouchers, activeTab, cash]);

  const create = useMutation({
    mutationFn: async () => {
      if (!editing && (!voucherNumber || numberLoading)) throw new Error("انتظر إصدار رقم السند");
      if (editing && !EDITABLE_STATUSES.includes(editing.status)) throw new Error("لا يمكن تعديل سند بعد ترحيله");
      if (automaticRate === null) throw new Error(manualActive ? "أدخل سعر الصرف اليدوي" : "لا يوجد سعر موثق من البنك المركزي — فعّل الإدخال اليدوي");
      if (!form.cash_account_id && !form.bank_account_id) throw new Error("اختر الخزينة أو الحساب البنكي");
      if (form.instrument_mode !== "cash" && cash.find((c) => c.id === form.cash_account_id)?.treasury_kind !== form.instrument_mode)
        throw new Error("اختر الحساب الثابت الصحيح للسند");
      const chequeError = form.payment_subtype === null ? collectionChequeReceiptError(form) : null;
      if (chequeError) throw new Error(chequeError);
      if (!form.amount || form.amount <= 0) throw new Error("المبلغ يجب أن يكون أكبر من صفر");
      if (form.payment_subtype === "cost" && !costCentresComplete(form)) throw new Error("سند التكلفة يتطلب العميل / شركة الطيران، المحطة، نوع الخدمة، والمورد");
      if ((form.lines ?? []).length === 0 || (form.lines ?? []).some((l) => !l.account_id))
        throw new Error(form.payment_subtype === null ? "اختر الحساب الدائن لكل بند" : "اختر الحساب المدين لكل بند");
      if ((form.lines ?? []).some((l) => !(Number(l.amount) > 0))) throw new Error("مبلغ كل بند يجب أن يكون أكبر من صفر");
      const linesSum = round2((form.lines ?? []).reduce((s, l) => s + Number(l.amount), 0));
      if (linesSum !== round2(form.amount))
        throw new Error(`إجمالي البنود (${num(linesSum)}) يجب أن يساوي إجمالي الخزينة (${num(form.amount)})`);

      const flightIso = parseDMY(form.flight_date);
      if (form.flight_date && !flightIso) throw new Error("تاريخ الرحلة يجب أن يكون بصيغة DD/MM/YYYY");
      if (form.payment_subtype === "cost" && (form.lines ?? []).some((l) => glAccounts.find((a) => a.id === l.account_id)?.code?.startsWith("8"))
        && (!form.flight_no.trim() || !flightIso))
        throw new Error("رقم الرحلة وتاريخها إلزاميان للحسابات التي تبدأ بـ 8");
      if (!isSupplierCollectionCheque(form) && form.movement_kind === "customer" && !form.party_name.trim())
        throw new Error("اكتب اسم العميل / Customer name is required");
      if (!isSupplierCollectionCheque(form) && form.movement_kind === "customer" && !form.on_account && !form.invoice_id && !form.reference?.trim())
        throw new Error("اختر الفاتورة المحصلة أو اكتب رقمها أو حدد دفعة تحت الحساب");
      if (!isSupplierCollectionCheque(form) && form.movement_kind === "supplier" && !form.on_account && !form.vendor_invoice_id)
        throw new Error("اختر فاتورة المورد أو حدد دفعة تحت الحساب");

      const isReceipt = form.payment_subtype === null;
      const payload: Record<string, unknown> = {
        number_reservation_id: editing ? undefined : voucherNumber?.id,
        voucher_type: isReceipt ? "receipt" : form.payment_subtype === "pending_custody" ? "pending" : "payment",
        payment_subtype: form.payment_subtype,
        pending_kind: form.payment_subtype === "pending_custody" ? form.pending_kind : null,
        repayment_plan: form.payment_subtype === "advance" ? form.repayment_plan : null,
        ...treasuryVoucherNarrative(form.description),
        voucher_date: form.voucher_date,
        reference: form.reference || null,
        currency: form.currency,
        amount: Number(form.amount),
        exchange_rate: automaticRate,
        rate_manual: manualActive,
        base_amount: 0,
        party_type: form.party_type || null,
        party_name: form.party_name || null,
        bank_account_id: form.bank_account_id || null,
        cash_account_id: form.cash_account_id || null,
        cheque_no: form.cheque_no.trim() || null,
        cheque_date: form.cheque_date || null,
        drawn_on_bank: form.drawn_on_bank.trim() || null,
        company_id: form.company_id || null,
        station_id: form.station_id || null,
        airline_id: form.airline_id || null,
        supplier_id: form.supplier_id || null,
        supplier_account_id: form.supplier_account_id || null,
        flight_no: form.flight_no.trim() || null,
        flight_date: flightIso,
        service_type: form.service_type || null,
        account_id: (form.lines ?? [])[0]?.account_id || null,
        lines: form.lines?.map((l) => ({ account_id: l.account_id, amount: round2(l.amount), description: l.description || "" })),
        flight_schedule_id: null,
        notes: form.notes || null,
        movement_kind: form.movement_kind || null,
        invoice_id: !isSupplierCollectionCheque(form) && !form.on_account && form.movement_kind === "customer" ? form.invoice_id || null : null,
        vendor_invoice_id: !isSupplierCollectionCheque(form) && !form.on_account && form.movement_kind === "supplier" ? form.vendor_invoice_id || null : null,
        on_account: form.on_account,
        status: "draft",
        created_by: user?.id ?? null,
      };
      if (editing) {
        delete payload.number_reservation_id; delete payload.status; delete payload.created_by;
        const { data, error } = await (supabase.from as any)("treasury_vouchers").update(payload)
          .eq("id", editing.id).in("status", EDITABLE_STATUSES).select("voucher_no").single();
        if (error) throw error;
        return data as { voucher_no: string };
      }
      const { data, error } = await (supabase.from as any)("treasury_vouchers").insert(payload).select("voucher_no").single();
      if (error) throw error;
      return data as { voucher_no: string };
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ["treasury_vouchers"] });
      qc.invalidateQueries({ queryKey: ["v_treasury_balances"] });
      setDialogOpen(false);
      qc.invalidateQueries({ queryKey: ["treasury_vouchers_board"] });
      qc.invalidateQueries({ queryKey: ["flight_cost_report"] });
      toast.success(editing ? `تم تعديل السند / Voucher updated: ${saved.voucher_no}` : `تم إنشاء السند / Voucher created: ${saved.voucher_no}`);
      setEditing(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const transition = useMutation({
    mutationFn: async ({ id, to }: { id: string; to: VoucherStatus }) => {
      const patch: Record<string, unknown> = { status: to };
      if (to === "posted") { patch.posted_at = new Date().toISOString(); patch.posted_by = user?.id ?? null; }
      const { error } = await (supabase.from as any)("treasury_vouchers").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["treasury_vouchers"] });
      qc.invalidateQueries({ queryKey: ["v_treasury_balances"] });
      toast.success(`Voucher ${STATUS_LABEL[v.to].toLowerCase()}`);
      qc.invalidateQueries({ queryKey: ["treasury_vouchers_board"] });
      qc.invalidateQueries({ queryKey: ["flight_cost_report"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const approveAdvance = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (supabase.rpc as any)("approve_treasury_advance", { _voucher_id: id });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["treasury_vouchers"] });
      toast.success("Advance approved by finance — printing unlocked");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const settle = useMutation({
    mutationFn: async () => {
      if (!settleTarget) return;
      const lines = settleLines.filter((l) => Number(l.amount) > 0);
      if (lines.some((l) => !l.account_id)) throw new Error("اختر حساب المصروف لكل بند");
      if (settleSpent > Number(settleTarget.amount)) throw new Error("المنصرف أكبر من قيمة العهدة");
      const { error } = await (supabase.rpc as any)("settle_custody_with_lines", {
        _voucher_id: settleTarget.id,
        _lines: lines.map((l) => ({ account_id: l.account_id, amount: Number(l.amount), description: l.description })),
        _notes: settleNotes || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["treasury_vouchers"] });
      qc.invalidateQueries({ queryKey: ["v_treasury_balances"] });
      setSettleTarget(null);
      setSettleNotes("");
      qc.invalidateQueries({ queryKey: ["treasury_vouchers_board"] });
      toast.success("تمت التسوية — رُحّل القيد وعاد الفرق إلى رصيد الخزينة");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const recover = useMutation({
    mutationFn: async () => {
      if (!recoverTarget) return;
      if (Number(recoverAmount) <= 0 || Number(recoverAmount) > Number(recoverTarget.amount) - Number(recoverTarget.recovered_amount || 0)) throw new Error("أدخل مبلغ سداد لا يتجاوز المتبقي");
      const { error } = await (supabase.rpc as any)("record_advance_recovery", {
        _voucher_id: recoverTarget.id,
        _amount: Number(recoverAmount),
        _notes: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["treasury_vouchers"] });
      qc.invalidateQueries({ queryKey: ["v_treasury_balances"] });
      setRecoverTarget(null);
      qc.invalidateQueries({ queryKey: ["treasury_vouchers_board"] });
      qc.invalidateQueries({ queryKey: ["journal_entries"] });
      toast.success("Advance instalment recorded");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const nextActions = (v: Voucher): { label: string; to: VoucherStatus; icon: React.ReactNode }[] => {
    switch (v.status) {
      case "draft":
        return [
          { label: "Submit", to: "pending_approval", icon: <Send className="h-3 w-3" /> },
          { label: "Void", to: "void", icon: <Ban className="h-3 w-3" /> },
        ];
      case "pending_approval":
        return v.payment_subtype === "advance"
          ? [{ label: "Void", to: "void", icon: <Ban className="h-3 w-3" /> }]
          : [
              { label: "Approve", to: "approved", icon: <CheckCircle2 className="h-3 w-3" /> },
              { label: "Void", to: "void", icon: <Ban className="h-3 w-3" /> },
            ];
      case "approved":
        // custody vouchers are never posted — they are settled instead
        return v.payment_subtype === "pending_custody"
          ? []
          : [{ label: "Post", to: "posted", icon: <FileCheck2 className="h-3 w-3" /> }, { label: "Void", to: "void", icon: <Ban className="h-3 w-3" /> }];
      default:
        return [];
    }
  };

  const printVoucher = (v: Voucher) => {
    if (!v.print_unlocked) {
      toast.error("Printing is locked until the finance manager approves this advance");
      return;
    }
    const w = window.open("", "_blank", "width=800,height=900");
    if (!w) return;
    const kind = v.voucher_type === "receipt" ? "Receipt Voucher / سند قبض"
      : `${SUBTYPE_LABEL[(v.payment_subtype ?? "general") as PaymentSubtype]} / سند صرف`;
    const fixedAccount = cash.find((c) => c.id === v.cash_account_id) ?? banks.find((b) => b.id === v.bank_account_id);
    const cheque = v as Voucher & { cheque_no?: string; cheque_date?: string; drawn_on_bank?: string };
    w.document.write(`
      <html dir="ltr"><head><title>${v.voucher_no}</title>
      <style>
        @page{size:A4 portrait;margin:0}
        html,body{margin:0;padding:0}
        body{font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff}
        .sheet{width:210mm;max-height:148.5mm;padding:5mm 6mm;box-sizing:border-box;overflow:hidden}
        h1{font-size:18px;margin:0;color:#000}
        table{width:100%;border-collapse:collapse;margin-bottom:3mm}
        td,th{border:1px solid #000;padding:3px 6px;font-size:14px;text-align:left;line-height:1.25}
        th{background:#fff;color:#000;font-weight:bold}
        .info th{width:20%}.info td{width:30%;font-weight:600}
        .sign{display:flex;gap:10px;padding-top:12mm}
        .box{flex:1;border-top:1.5px solid #000;padding-top:4px;text-align:center;font-size:13px;font-weight:bold;color:#000}
        .head{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:2mm;margin-bottom:2mm}
        .head img{height:44px;object-fit:contain}
        .title{display:flex;justify-content:center;align-items:center;gap:12px;margin-bottom:2mm}
        .kind{font-size:17px;font-weight:bold;padding:4px 12px;border:1.5px solid #000;background:#fff;color:#000;border-radius:6px}
        .no{color:#000;font-weight:bold;font-size:17px}
        .amt td,.amt th{background:#fff;color:#000;font-weight:bold;font-size:16px;border-top:2px solid #000;border-bottom:2px solid #000}
        @media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
      </style></head><body><div class="sheet">
      <div class="head">
        <img src="${window.location.origin}${linkAeroLogo}" alt="Link Aero" />
        <div class="co"><h1>Link Aero Trading Agency</h1></div>
      </div>
      <div class="title"><div class="kind">${kind}</div><div class="no">${v.voucher_no}</div></div>
      <table class="info">
        <tr><th>حساب الخزينة / Fixed account</th><td>${fixedAccount?.account_name ?? "—"}</td><th>Date / التاريخ</th><td>${format(new Date(v.voucher_date), "dd/MM/yyyy")}</td></tr>
        ${cheque.cheque_no ? `<tr><th>رقم الشيك / Cheque no</th><td>${cheque.cheque_no}</td><th>تاريخ الشيك / Cheque date</th><td>${cheque.cheque_date ?? "—"}</td></tr><tr><th>البنك المسحوب عليه / Drawn on</th><td colspan="3">${cheque.drawn_on_bank ?? "—"}</td></tr>` : ""}
        <tr><th>Party / الطرف</th><td>${v.party_name ?? "—"}</td><th>Journal No / رقم القيد</th><td>${(v as any).je?.entry_no ?? "—"}</td></tr>
        <tr><th>Rate / سعر التحويل</th><td>${v.exchange_rate}</td><th>Status / الحالة</th><td>${STATUS_LABEL[v.status]}</td></tr>
        <tr><th>Description / البيان</th><td colspan="3">${v.description ?? ""}</td></tr>
      </table>
      ${(() => {
        const ls = ((v as any).lines as VoucherLine[] | undefined)?.length
          ? (v as any).lines as VoucherLine[]
          : [{ account_id: v.account_id || "", amount: Number(v.amount), description: v.description || "" }];
        const rows = ls.map((l, i) => {
          const a = glAccounts.find((x) => x.id === l.account_id);
          return `<tr><td style="width:6%">${i + 1}</td><td>${a ? `${a.code} — ${a.name_ar || a.name}` : "—"}</td><td>${l.description || ""}</td><td style="text-align:right">${num(l.amount)}</td></tr>`;
        }).join("");
        return `<table><tr><th style="width:6%">#</th><th>${v.voucher_type === "receipt" ? "Credit account / الحساب الدائن" : "Debit account / الحساب المدين"}</th><th>Description / البيان</th><th style="text-align:right">Amount / المبلغ</th></tr>${rows}
          <tr class="amt"><td colspan="3">Total / الإجمالي</td><td style="text-align:right">${num(v.amount)} ${v.currency}</td></tr></table>`;
      })()}
      <div class="sign">
        <div class="box">Treasurer<br/>أمين الخزينة</div>
        <div class="box">Recipient<br/>المستلم</div>
        <div class="box">Reviewer<br/>المراجع</div>
        <div class="box">Approving Authority<br/>السلطة المعتمدة</div>
      </div></div>
      <script>window.onload=()=>{const i=document.images;let n=i.length;if(!n)return window.print();for(const im of i){const d=()=>{if(--n===0)window.print()};im.complete?d():(im.onload=im.onerror=d)}}</script>
      </body></html>`);
    w.document.close();
  };

  const openCreate = (requested: TabKey) => {
    const fundMeeza = requested === "meeza_funding";
    const tab: TabKey = fundMeeza ? "general" : requested;
    const mode: TreasuryPool = tab === "meeza" ? "meeza" : tab.startsWith("collection_") ? "collection_cheques" : "cash";
    const subtype: PaymentSubtype | null =
      tab === "receipt" || tab === "collection_receipt" || tab === "balances" || tab === "fx" ? null
        : mode !== "cash" ? "general" : (tab as PaymentSubtype);
    setSearchParams((params) => {
      const next = treasuryTabParams(params, tab === "balances" || tab === "fx" ? "receipt" : tab);
      next.delete("create");
      return next;
    }, { replace: searchParams.get("create") === "1" });
    setEditing(null);
    // Instrument pools can hold one account per currency; open on the EGP one and let the user switch.
    const account = cash.find((c) => c.treasury_kind === mode && c.currency === "EGP") ?? cash.find((c) => c.treasury_kind === mode);
    const next = { ...emptyForm(subtype), instrument_mode: mode, cash_account_id: mode === "cash" ? "" : account?.id ?? "", currency: account?.currency ?? "EGP" };
    if (mode === "meeza") next.movement_kind = "expense";
    if (mode === "collection_cheques") next.movement_kind = subtype === null ? "customer" : "other";
    if (mode === "cash" && (fundMeeza || (tab === "general" && searchParams.get("fund") === "meeza"))) {
      const card = cash.find((c) => c.treasury_kind === "meeza");
      next.movement_kind = "meeza_funding";
      next.lines = [{ account_id: card?.gl_account_id ?? "", amount: 0, description: "تغذية كارت ميزة من الخزينة" }];
      next.description = "تغذية كارت ميزة من الخزينة";
      next.account_id = card?.gl_account_id ?? "";
    }
    setForm(next);
    setNumberRequest((request) => request + 1);
    setDialogOpen(true);
  };

  useEffect(() => {
    if (searchParams.get("create") === "1" && user && !cashLoading && !cashLoadError) openCreate(activeTab);
    // The URL flag is consumed by openCreate; wait for configured cash accounts before opening instrument forms.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, user, cashLoading, cashLoadError]);

  const openEdit = (v: Voucher) => {
    const base = emptyForm(v.payment_subtype);
    const next: any = { ...base };
    for (const k of Object.keys(base)) {
      const val = (v as any)[k];
      if (val !== undefined && val !== null) next[k] = val;
    }
    next.manual_rate = Number(v.exchange_rate) || 0;
    next.instrument_mode = cash.find((c) => c.id === v.cash_account_id)?.treasury_kind ?? "cash";
    next.flight_date = v.flight_date ? v.flight_date.split("-").reverse().join("/") : "";
    Object.assign(next, treasuryVoucherNarrative(v.description, v.expense_item));
    const saved = (v as any).lines as VoucherLine[] | undefined;
    next.lines = saved && saved.length
      ? saved.map((l) => ({ account_id: l.account_id, amount: Number(l.amount), description: l.description || "" }))
      : [{ account_id: v.account_id || "", amount: Number(v.amount), description: "" }];
    setEditing(v);
    setForm(next);
    setDialogOpen(true);
  };

  const exportRows = () => {
    exportToExcel(
      filtered.map((v) => ({
        "Voucher No": v.voucher_no,
        "Type": v.voucher_type === "receipt" ? "Receipt" : SUBTYPE_LABEL[(v.payment_subtype ?? "general") as PaymentSubtype],
        "Custody Kind": v.pending_kind === "company" ? "Company" : v.pending_kind === "current" ? "Current Account" : "",
        "Date": format(new Date(v.voucher_date), "dd/MM/yyyy"),
        "Status": STATUS_LABEL[v.status],
        "Party": v.party_name || "",
        "Reference": v.reference || "",
        "Currency": v.currency,
        "Amount": Number(v.amount),
        "Rate": Number(v.exchange_rate),
        "EGP Equivalent": Number(v.base_amount),
        "Settled Amount": v.settled_amount ?? "",
        "Returned": Number(v.returned_amount || 0),
        "Recovered": Number(v.recovered_amount || 0),
        "Repayment Plan": v.repayment_plan || "",
        "Description": v.description,
      })),
      `Vouchers-${activeTab}`,
      `treasury-vouchers-${activeTab}-${format(new Date(), "yyyyMMdd")}.xlsx`,
    );
  };

  const isCustody = form.payment_subtype === "pending_custody";
  const isAdvance = form.payment_subtype === "advance";
  const isCost = form.payment_subtype === "cost";
  const isGeneral = form.payment_subtype === "general";
  const isInstrument = form.instrument_mode !== "cash";
  const fixedLabel = form.instrument_mode === "meeza" ? "كارت ميزة" : form.instrument_mode === "collection_cheques" ? "شيكات تحت التحصيل" : "الخزينة";

  const TAB_META: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: "receipt", label: "Receipts", icon: <ArrowDownCircle className="h-4 w-4" /> },
    { key: "general", label: "General Payments", icon: <ArrowUpCircle className="h-4 w-4" /> },
    { key: "pending_custody", label: "Pending Custody", icon: <Clock className="h-4 w-4" /> },
    { key: "advance", label: "Advances", icon: <HandCoins className="h-4 w-4" /> },
    { key: "cost", label: "Cost Vouchers", icon: <FileCheck2 className="h-4 w-4" /> },
    { key: "meeza", label: "سند صرف كارت ميزة", icon: <Wallet className="h-4 w-4" /> },
    { key: "collection_receipt", label: "استلام شيكات تحت التحصيل", icon: <ArrowDownCircle className="h-4 w-4" /> },
    { key: "collection_payment", label: "صرف شيكات تحت التحصيل", icon: <ArrowUpCircle className="h-4 w-4" /> },
    { key: "balances", label: "Balances", icon: <Wallet className="h-4 w-4" /> },
    { key: "fx", label: "FX Revaluation", icon: <RefreshCw className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-6 p-6">
      <TreasuryNotices />
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Receipt className="h-6 w-6" /> Treasury Vouchers
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Receipt voucher and the four payment voucher types — general, pending custody, advance and cost.
          </p>
        </div>
        {activeTab !== "balances" && activeTab !== "fx" && (
          <div className="flex gap-2 flex-wrap">
            {(["meeza", "collection_receipt", "collection_payment"] as TabKey[]).includes(activeTab) && <Button onClick={() => openCreate(activeTab)}><Plus className="h-4 w-4 me-2" />سند جديد — {TAB_META.find((t) => t.key === activeTab)?.label}</Button>}
            <Button variant="outline" onClick={exportRows}>
              <Download className="h-4 w-4 mr-2" /> Export
            </Button>
            <Button variant="secondary" onClick={() => openCreate("receipt")}>
              <ArrowDownCircle className="h-4 w-4 mr-2" /> New Receipt / سند قبض
            </Button>
            {(["general", "cost", "pending_custody", "advance"] as PaymentSubtype[]).map((s) => (
              <Button key={s} onClick={() => openCreate(s)}>
                <Plus className="h-4 w-4 mr-2" /> {SUBTYPE_LABEL[s]} / {SUBTYPE_LABEL_AR[s]}
              </Button>
            ))}
          </div>
        )}

      </div>

      <div className="grid gap-4 md:grid-cols-5">
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Vouchers in tab</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{kpis.total}</div></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">الحركات المسجلة (EGP)</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{num(kpis.amount)}</div></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Pending action</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold">{kpis.pending}</div></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Outstanding custody (EGP)</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-amber-600">{num(kpis.outstandingCustody)}</div></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Outstanding advances (EGP)</CardTitle></CardHeader>
          <CardContent><div className="text-2xl font-bold text-rose-600">{num(kpis.outstandingAdvances)}</div></CardContent></Card>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setSearchParams((params) => treasuryTabParams(params, v as TabKey))}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <TabsList className="flex-wrap h-auto">
            {TAB_META.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="gap-2">{t.icon} {t.label}</TabsTrigger>
            ))}
          </TabsList>
          {activeTab !== "balances" && activeTab !== "fx" && (
            <div className="flex items-center gap-2">
              <Label className="text-sm text-muted-foreground">Status</Label>
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}>
                <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {(Object.keys(STATUS_LABEL) as VoucherStatus[]).map((s) => (
                    <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {TAB_META.filter((t) => t.key !== "balances").map((t) => (
          <TabsContent key={t.key} value={t.key} className="mt-4">
            <Card>
              <CardContent className="pt-6 overflow-x-auto" dir="rtl">
                <Table className="[&_th]:text-right">
                  <TableHeader>
                    <TableRow>
                      <TableHead>رقم السند</TableHead>
                      <TableHead>رقم القيد</TableHead>
                      <TableHead>التاريخ</TableHead>
                      {t.key === "pending_custody" && <TableHead>نوع العهدة</TableHead>}
                      <TableHead>الطرف</TableHead>
                      <TableHead>البيان</TableHead>
                      <TableHead className="!text-left">المبلغ</TableHead>
                      <TableHead>العملة</TableHead>
                      <TableHead className="!text-left">المعادل بالجنيه</TableHead>
                      {t.key === "advance" && <TableHead className="!text-left">المتبقي</TableHead>}
                      {t.key === "pending_custody" && <TableHead className="!text-left">المسوّى / المرتد</TableHead>}
                      <TableHead>الحالة</TableHead>
                      <TableHead className="!text-left">الإجراءات</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={12} className="text-center text-muted-foreground py-8">
                          لا توجد سندات بعد.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filtered.map((v) => (
                        <TableRow key={v.id}>
                          <TableCell className="font-medium">{v.voucher_no}</TableCell>
                          <TableCell className="font-mono text-xs">{(v as any).je?.entry_no ?? "—"}</TableCell>
                          <TableCell>{format(new Date(v.voucher_date), "dd/MM/yyyy")}</TableCell>
                          {t.key === "pending_custody" && (
                            <TableCell>
                              <Badge variant="outline">
                                {v.pending_kind === "current" ? "Current Account" : "Company"}
                              </Badge>
                            </TableCell>
                          )}
                          <TableCell>{v.party_name || "—"}</TableCell>
                          <TableCell className="max-w-xs truncate" title={v.description}>{v.description}</TableCell>
                          <TableCell className="text-left">{num(v.amount)}</TableCell>
                          <TableCell>{v.currency}</TableCell>
                          <TableCell className="text-left">{num(v.base_amount)}</TableCell>
                          {t.key === "advance" && (
                            <TableCell className="text-left">
                              {num(Math.max(Number(v.amount) - Number(v.recovered_amount || 0), 0))}
                            </TableCell>
                          )}
                          {t.key === "pending_custody" && (
                            <TableCell className="text-left">
                              {v.settled_amount != null ? `${num(v.settled_amount)} / ${num(v.returned_amount)}` : "—"}
                            </TableCell>
                          )}
                          <TableCell><Badge variant={STATUS_VARIANT[v.status]}>{STATUS_LABEL[v.status]}</Badge></TableCell>
                          <TableCell className="text-left whitespace-nowrap [&>button]:ms-1">
                            {v.payment_subtype === "advance" && !v.finance_approved_by && v.status !== "void" && (
                              <Button size="sm" variant="default"
                                onClick={() => approveAdvance.mutate(v.id)} disabled={approveAdvance.isPending}>
                                <CheckCircle2 className="h-3 w-3" /><span className="ms-1">Finance Approve</span>
                              </Button>
                            )}
                            {v.payment_subtype === "pending_custody" && v.status !== "settled" && v.status !== "void" && (
                              <Button size="sm" variant="secondary"
                                onClick={() => { setSettleTarget(v); setSettleLines([{ account_id: "", amount: Number(v.amount), description: "" }]); }}>
                                <CheckCircle2 className="h-3 w-3" /><span className="ms-1">Settle</span>
                              </Button>
                            )}
                            {v.payment_subtype === "advance" && v.status !== "void" &&
                              Number(v.recovered_amount || 0) < Number(v.amount) && (
                              <Button size="sm" variant="secondary"
                                onClick={() => { setRecoverTarget(v); setRecoverAmount(0); }}>
                                <HandCoins className="h-3 w-3" /><span className="ms-1">تسوية</span>
                              </Button>
                            )}
                            {EDITABLE_STATUSES.includes(v.status) && (
                              <Button size="sm" variant="outline" onClick={() => openEdit(v)} title="تعديل / Edit">
                                <Pencil className="h-3 w-3" /><span className="ms-1">تعديل</span>
                              </Button>
                            )}
                            {nextActions(v).map((a) => (
                              <Button key={a.to} size="sm"
                                variant={a.to === "void" ? "destructive" : "outline"}
                                onClick={() => transition.mutate({ id: v.id, to: a.to })}
                                disabled={transition.isPending}>
                                {a.icon}<span className="ms-1">{a.label}</span>
                              </Button>
                            ))}
                            <Button size="sm" variant="ghost" onClick={() => printVoucher(v)}
                              title={v.print_unlocked ? "Print voucher" : "Locked until finance approval"}>
                              <Printer className="h-3 w-3" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        ))}

        <TabsContent value="balances" className="mt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Treasury balances per currency — original currency and EGP equivalent
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Receipts − Payments = Cash balance · less outstanding custody · less outstanding advances = Final available cash
              </p>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Currency</TableHead>
                    <TableHead>حساب الخزينة</TableHead>
                    <TableHead className="text-right">Receipts</TableHead>
                    <TableHead className="text-right">Payments</TableHead>
                    <TableHead className="text-right">Cash Balance</TableHead>
                    <TableHead className="text-right">Outstanding Custody</TableHead>
                    <TableHead className="text-right">Outstanding Advances</TableHead>
                    <TableHead className="text-right">Final Available</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    <TableHead className="text-right">Final Available (EGP)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {balances.length === 0 ? (
                    <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                      No balances yet.
                    </TableCell></TableRow>
                  ) : balances.map((b, i) => (
                    <TableRow key={i}>
                      <TableCell className="font-medium">{b.currency}</TableCell>
                      <TableCell>{cash.find((c) => c.id === b.cash_account_id)?.account_name ?? banks.find((a) => a.id === b.bank_account_id)?.account_name ?? "—"}</TableCell>
                      <TableCell className="text-right">{num(b.receipts)}</TableCell>
                      <TableCell className="text-right">{num(b.payments)}</TableCell>
                      <TableCell className="text-right font-semibold">{num(b.cash_balance)}</TableCell>
                      <TableCell className="text-right text-amber-600">{num(b.custody_outstanding)}</TableCell>
                      <TableCell className="text-right text-rose-600">{num(b.advances_outstanding)}</TableCell>
                      <TableCell className="text-right font-bold">{num(b.final_available_cash)}</TableCell>
                      <TableCell className="text-right">{b.rate_today ?? "—"}</TableCell>
                      <TableCell className="text-right font-bold">{num(b.final_available_cash_egp)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Spec §2.4 — daily FX revaluation: EGP equivalent only, real GL entry per run */}
        <TabsContent value="fx" className="mt-4">
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-end justify-between gap-4 flex-wrap">
                <div>
                  <CardTitle className="text-base">Daily FX revaluation (CBE rate of the same day)</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1">
                    EGP value (today) − EGP value (yesterday) for the same foreign-currency balance.
                    The foreign-currency balance never changes; each difference posts a real journal entry
                    to FX Revaluation Gain / Loss.
                  </p>
                </div>
                <div className="flex items-end gap-2">
                  <div>
                    <Label className="text-xs">Revaluation date</Label>
                    <DateInput  value={revalDate} onChange={(e) => setRevalDate(e.target.value)} className="w-44" />
                  </div>
                  <Button onClick={() => revalMutation.mutate(revalDate)} disabled={revalMutation.isPending}>
                    <RefreshCw className="h-4 w-4 mr-2" /> Run revaluation
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Currency</TableHead>
                    <TableHead className="text-right">FX Balance</TableHead>
                    <TableHead className="text-right">Rate (prev)</TableHead>
                    <TableHead className="text-right">Rate (today)</TableHead>
                    <TableHead className="text-right">EGP (prev)</TableHead>
                    <TableHead className="text-right">EGP (today)</TableHead>
                    <TableHead className="text-right">FX Difference (EGP)</TableHead>
                    <TableHead>GL Entry</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fxLog.length === 0 ? (
                    <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">
                      No revaluation recorded yet.
                    </TableCell></TableRow>
                  ) : fxLog.map((f) => (
                    <TableRow key={f.id}>
                      <TableCell>{f.reval_date}</TableCell>
                      <TableCell className="font-medium">{f.currency}</TableCell>
                      <TableCell className="text-right">{num(f.fx_balance)}</TableCell>
                      <TableCell className="text-right">{f.rate_prev ?? "—"}</TableCell>
                      <TableCell className="text-right">{f.rate_today ?? "—"}</TableCell>
                      <TableCell className="text-right">{num(f.base_value_prev)}</TableCell>
                      <TableCell className="text-right">{num(f.base_value_today)}</TableCell>
                      <TableCell className={`text-right font-bold ${Number(f.fx_difference) < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                        {num(f.fx_difference)}
                      </TableCell>
                      <TableCell>
                        {f.journal_entry_id
                          ? <Badge variant="default">Posted</Badge>
                          : <Badge variant="outline">—</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>


      {/* Create voucher */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent dir="rtl" className="max-w-6xl max-h-[92vh] overflow-y-auto text-right">
          <DialogHeader className={`-mx-6 -mt-6 rounded-t-lg border-b px-6 py-4 ${form.payment_subtype === null ? "bg-success/10 border-success/30" : form.payment_subtype === "pending_custody" || form.payment_subtype === "advance" ? "bg-warning/10 border-warning/30" : "bg-destructive/10 border-destructive/30"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3 pe-10">
              <DialogTitle className="text-xl">
                {editing ? "تعديل " : ""}{form.movement_kind === "meeza_funding" ? "تغذية كارت ميزة — تحويل من الخزينة" : form.payment_subtype ? SUBTYPE_LABEL_AR[form.payment_subtype] : "سند قبض"}{isInstrument ? ` — ${fixedLabel}` : ""}
              </DialogTitle>
              <Badge variant={form.payment_subtype === null ? "default" : "secondary"} className="text-sm">
                {editing ? editing.voucher_no : voucherNumber?.voucher_no ?? "…"}
              </Badge>
            </div>
          </DialogHeader>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid grid-cols-2 gap-4 content-start">
            <SectionTitle>البيانات الأساسية</SectionTitle>
            {form.payment_subtype && !isInstrument && (
              <div className="col-span-2">
                <Label>نوع إيصال الصرف</Label>
                <Select value={form.payment_subtype}
                  onValueChange={(v) => setForm({ ...form, payment_subtype: v as PaymentSubtype })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(SUBTYPE_LABEL) as PaymentSubtype[]).map((s) => (
                      <SelectItem key={s} value={s}>{SUBTYPE_LABEL[s]}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>
              <Label>رقم السند</Label>
              <Input aria-label="Voucher Number" value={editing ? editing.voucher_no : numberLoading ? "جاري إصدار الرقم…" : voucherNumber?.voucher_no ?? ""} readOnly />
              {numberError && <p className="mt-1 text-sm text-destructive">تعذر إصدار رقم السند؛ أعد فتح النموذج.</p>}
            </div>
            <div>
              <Label>تاريخ السند</Label>
              <DateInput  value={form.voucher_date} onChange={(e) => setForm({ ...form, voucher_date: e.target.value })} />
            </div>
            <div>
              <Label>الشركة</Label>
              <Select value={form.company_id} onValueChange={(v) => setForm({ ...form, company_id: v, station_id: "" })}>
                <SelectTrigger><SelectValue placeholder="اختر الشركة" /></SelectTrigger>
                <SelectContent>
                  {companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{isCost ? "مركز التكلفة 2 — المطار / المحطة (إلزامي)" : "المحطة / الفرع"}</Label>
              <Select value={form.station_id} onValueChange={(v) => setForm({ ...form, station_id: v })}
                disabled={!form.company_id || !stations.some((s: any) => s.company_id === form.company_id)}>
                <SelectTrigger><SelectValue placeholder={form.company_id && !stations.some((s: any) => s.company_id === form.company_id) ? "لا توجد محطات لهذه الشركة" : "اختر المحطة"} /></SelectTrigger>
                <SelectContent>
                  {stations.filter((s: any) => s.company_id === form.company_id).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {isCustody && (
              <div>
                <Label>نوع العهدة</Label>
                <Select value={form.pending_kind} onValueChange={(v) => setForm({ ...form, pending_kind: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="company">عهدة شركة</SelectItem>
                    <SelectItem value="current">عهدة جاري</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {isAdvance && (
              <div>
                <Label>خطة السداد</Label>
                <Select value={form.repayment_plan} onValueChange={(v) => setForm({ ...form, repayment_plan: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {REPAYMENT_PLANS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}

            {isCost && (
              <>
                <div>
                  <Label>مركز التكلفة 1 — العميل / شركة الطيران (إلزامي)</Label>
                  <Select value={form.airline_id} onValueChange={(v) => setForm({ ...form, airline_id: v })}>
                    <SelectTrigger><SelectValue placeholder="اختر الشركة" /></SelectTrigger>
                    <SelectContent>
                      {airlines.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>مركز التكلفة 3 — نوع الخدمة (إلزامي)</Label>
                  <Select value={form.service_type} onValueChange={(v) => setForm({ ...form, service_type: v })}>
                    <SelectTrigger><SelectValue placeholder="اختر الخدمة" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Security">Security</SelectItem>
                      <SelectItem value="Handling">Handling</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <AccountPicker accounts={supplierAccounts} value={form.supplier_account_id} side="debit"
                  label="مركز التكلفة 4 — المورد (من دليل الحسابات، إلزامي)"
                  onChange={(id) => {
                    const a = supplierAccounts.find((x) => x.id === id);
                    setForm((f) => ({ ...f, supplier_account_id: id, party_type: f.party_type || "Supplier",
                      party_name: f.party_name || (a ? a.name_ar || a.name : "") }));
                  }} />
                <div className="col-span-2 text-xs text-muted-foreground">
                  مركز التكلفة 2 (المحطة) محدد بالأعلى، والحساب المحاسبي يُختار بالأسفل.
                </div>
                <div>
                  <Label htmlFor="tv-flight-no">رقم الرحلة (إلزامي للحسابات التي تبدأ بـ 8)</Label>
                  <Input id="tv-flight-no" value={form.flight_no}
                    onChange={(e) => setForm({ ...form, flight_no: e.target.value.toUpperCase() })} />
                </div>
                <div>
                  <Label htmlFor="tv-flight-date">تاريخ الرحلة (DD/MM/YYYY)</Label>
                  <div className="flex gap-1"><Input id="tv-flight-date" value={form.flight_date} maxLength={10} inputMode="numeric"
                    onChange={(e) => setForm({ ...form, flight_date: maskDMY(e.target.value) })} />
                  <CalendarButton value={/^\d{2}\/\d{2}\/\d{4}$/.test(form.flight_date || "") ? form.flight_date.split("/").reverse().join("-") : null}
                    onPick={(iso) => setForm((f) => ({ ...f, flight_date: iso.split("-").reverse().join("/") }))} />
                  </div>
                </div>
              </>
            )}

            <SectionTitle>الحساب والطرف</SectionTitle>
            {(form.payment_subtype === null || isGeneral) && (
              <div className="col-span-2">
                <Label>{form.payment_subtype === null ? "نوع المقبوضات" : "نوع المدفوعات"}</Label>
                <Select value={form.movement_kind} disabled={form.instrument_mode === "meeza" && form.payment_subtype === null} onValueChange={setKind}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(form.payment_subtype === null ? RECEIPT_KINDS : PAYMENT_KINDS).map((k) => (
                      <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>
                    ))}
                    {form.payment_subtype === null && form.instrument_mode === "collection_cheques" && <SelectItem value="supplier">استلام من مورد / Supplier</SelectItem>}
                  </SelectContent>
                </Select>
                {form.movement_kind === "cash_in_transit" && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {form.payment_subtype === null
                      ? "القيد: من حـ/ الخزينة إلى حـ/ نقدية بالطريق — يُقفل الحساب الوسيط عند التوريد."
                      : "القيد: من حـ/ نقدية بالطريق إلى حـ/ البنك — اختر البنك المسحوب عليه الشيك."}
                  </p>
                )}
              </div>
            )}

            {!isSupplierCollectionCheque(form) && (form.movement_kind === "customer" || form.movement_kind === "supplier") && (form.payment_subtype === null || isGeneral) && (
              <div className="col-span-2 rounded border p-3 space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <Checkbox id="voucher-on-account" checked={form.on_account}
                    onCheckedChange={(checked) => setForm((f) => ({ ...f, on_account: checked === true, invoice_id: "", vendor_invoice_id: "" }))} />
                  <Label htmlFor="voucher-on-account">
                  دفعة تحت الحساب (بدون ربط بفاتورة)
                  </Label>
                </div>
                {!form.on_account && form.movement_kind === "customer" && (
                  <div>
                    <Label>الفاتورة المحصلة</Label>
                    <Input className="mb-2" aria-label="رقم الفاتورة يدوياً" value={form.reference ?? ""}
                      onChange={(e) => {
                        const typed = e.target.value;
                        const match = openInvoices.find((i) => String(i.invoice_no ?? "").trim().toLowerCase() === typed.trim().toLowerCase());
                        setForm({ ...form, reference: typed, invoice_id: match?.id ?? "",
                          party_name: form.party_name || match?.operator || "" });
                      }} />
                    <p className="mb-2 text-xs text-muted-foreground">اكتب رقم الفاتورة يدوياً أو اخترها من القائمة.</p>
                    <Select value={form.invoice_id} onValueChange={(v) => {
                      const inv = openInvoices.find((i) => i.id === v);
                      setForm({ ...form, invoice_id: v, party_name: form.party_name || inv?.operator || "",
                        reference: inv?.invoice_no ?? form.reference });
                    }}>
                      <SelectTrigger><SelectValue placeholder="اختر الفاتورة" /></SelectTrigger>
                      <SelectContent className="max-h-72">
                        {openInvoices.map((i) => (
                          <SelectItem key={i.id} value={i.id}>
                            {i.invoice_no} • {i.operator} • {i.currency} {num(i.total)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {!form.on_account && form.movement_kind === "supplier" && (
                  <div>
                    <Label>فاتورة المورد</Label>
                    <Select value={form.vendor_invoice_id} onValueChange={(v) => {
                      const inv = openVendorInvoices.find((i) => i.id === v);
                      setForm({ ...form, vendor_invoice_id: v, party_name: form.party_name || inv?.vendor_name || "",
                        reference: inv?.invoice_no ?? form.reference });
                    }}>
                      <SelectTrigger disabled={vendorInvoicesLoading || vendorInvoicesError || openVendorInvoices.length === 0}>
                        <SelectValue placeholder={vendorInvoicesLoading ? "جارٍ تحميل فواتير الموردين" : vendorInvoicesError ? "تعذر تحميل فواتير الموردين" : openVendorInvoices.length === 0 ? "لا توجد فواتير موردين مفتوحة" : "اختر فاتورة المورد"} />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {openVendorInvoices.map((i) => (
                          <SelectItem key={i.id} value={i.id}>
                            {i.invoice_no} • {i.vendor_name} • {i.currency} {num(i.total)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {form.movement_kind === "customer"
                    ? "الحساب الدائن = حساب العميل في شجرة الحسابات (اختره بالأسفل)."
                    : "الحساب المدين = حساب المورد في شجرة الحسابات (اختره بالأسفل)."}
                </p>
              </div>
            )}

            <div className="col-span-2 space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-navy">
                  {form.payment_subtype === null ? `البنود الدائنة (${fixedLabel} مدينة)` : `البنود المدينة (${fixedLabel} دائنة)`}
                </span>
                <Button type="button" size="sm" variant="outline"
                  onClick={() => setForm((f) => ({ ...f, lines: [...(f.lines ?? []), { account_id: "", amount: 0, description: "" }] }))}>
                  <Plus className="h-4 w-4 me-1" /> إضافة بند
                </Button>
              </div>
              {(form.lines ?? []).map((l, i) => (
                <div key={i} className="grid grid-cols-2 gap-3 rounded-md bg-muted/30 p-3">
                  <div className="col-span-2 flex items-center justify-between text-sm font-medium">
                    <span>بند {i + 1}</span>
                    {(form.lines ?? []).length > 1 && <Button type="button" size="sm" variant="ghost" aria-label="حذف البند"
                      onClick={() => setForm((f) => { const lines = (f.lines ?? []).filter((_, j) => j !== i); return { ...f, lines, account_id: lines[0]?.account_id || "" }; })}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>}
                  </div>
                  <AccountPicker accounts={form.instrument_mode === "meeza" ? glAccounts.filter((a) => a.account_type === "Expense" && !a.code.startsWith("8")) : glAccounts} value={l.account_id}
                    side={form.payment_subtype === null ? "credit" : "debit"}
                    onChange={(id) => setForm((f) => {
                      const lines = (f.lines ?? []).map((x, j) => j === i ? { ...x, account_id: id } : x);
                      return { ...f, lines, account_id: lines[0]?.account_id || "" };
                    })} />
                  <div>
                    <Label>مبلغ البند</Label>
                    <Input type="number" min="0" step="0.01" value={l.amount || ""}
                      onChange={(e) => { const val = parseFloat(e.target.value) || 0;
                        setForm((f) => ({ ...f, lines: (f.lines ?? []).map((x, j) => j === i ? { ...x, amount: val } : x) })); }} />
                  </div>
                  <div>
                    <Label>بيان البند</Label>
                    <Input value={l.description}
                      onChange={(e) => { const val = e.target.value;
                        setForm((f) => ({ ...f, lines: (f.lines ?? []).map((x, j) => j === i ? { ...x, description: val } : x) })); }} />
                  </div>
                </div>
              ))}
              {(() => {
                const sum = round2((form.lines ?? []).reduce((s, l) => s + (Number(l.amount) || 0), 0));
                const diff = round2((Number(form.amount) || 0) - sum);
                return (
                  <div className={`flex flex-wrap items-center justify-between gap-2 rounded-md p-2 text-sm ${diff === 0 && sum > 0 ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"}`}>
                    <span>إجمالي البنود: <b>{num(sum)}</b> — إجمالي الخزينة: <b>{num(form.amount)}</b> — الفرق: <b>{num(diff)}</b></span>
                    {diff !== 0 && sum > 0 && <Button type="button" size="sm" variant="outline"
                      onClick={() => setForm((f) => ({ ...f, amount: sum }))}>اجعل إجمالي الخزينة = إجمالي البنود</Button>}
                  </div>
                );
              })()}
            </div>

            <div>
              <Label>نوع الطرف</Label>
              <Select value={form.party_type} onValueChange={(v) => {
                if (form.instrument_mode === "collection_cheques" && (v === "Supplier" || v === "Customer")) {
                  setKind(v === "Supplier" ? "supplier" : "customer");
                  setForm((f) => ({ ...f, party_type: v, party_name: "", reference: "" }));
                } else setForm({ ...form, party_type: v });
              }}>
                <SelectTrigger><SelectValue placeholder="اختر النوع" /></SelectTrigger>
                <SelectContent>
                  {PARTY_TYPES.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{isSupplierCollectionCheque(form) ? "اسم المورد (اختياري)" : isCustody || isAdvance ? "المستفيد" : "اسم الطرف"}</Label>
              <Input value={form.party_name} onChange={(e) => setForm({ ...form, party_name: e.target.value })} />
            </div>
            <SectionTitle>الخزينة والمبلغ</SectionTitle>
            {form.instrument_mode === "collection_cheques" && <>
              <div><Label>رقم الشيك</Label><Input aria-label="رقم الشيك" value={form.cheque_no} onChange={(e) => setForm({ ...form, cheque_no: e.target.value })} /></div>
              <div><Label>تاريخ الشيك</Label><DateInput value={form.cheque_date} onChange={(e) => setForm({ ...form, cheque_date: e.target.value })} /></div>
              <div className="col-span-2"><Label htmlFor="cheque-issuing-bank">اسم البنك المُصدر للشيك</Label><Input id="cheque-issuing-bank" value={form.drawn_on_bank} onChange={(e) => setForm({ ...form, drawn_on_bank: e.target.value })} /></div>
            </>}
            <div>
              <Label>الحساب البنكي</Label>
              <Select value={form.bank_account_id}
                disabled={isInstrument || form.movement_kind === "meeza_funding"}
                onValueChange={(v) => setForm({ ...form, bank_account_id: v, cash_account_id: "", currency: banks.find((b) => b.id === v)?.currency || form.currency })}>
                <SelectTrigger><SelectValue placeholder="اختر البنك" /></SelectTrigger>
                <SelectContent>
                  {banks.map((b) => <SelectItem key={b.id} value={b.id}>{b.account_name} ({b.currency})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{isInstrument ? `الحساب الثابت — ${fixedLabel}` : "الخزينة النقدية"}</Label>
              <Select value={form.cash_account_id}
                disabled={cashLoading || cashLoadError || cash.length === 0}
                onValueChange={(v) => setForm({ ...form, cash_account_id: v, bank_account_id: "", currency: cash.find((c) => c.id === v)?.currency || form.currency })}>
                <SelectTrigger><SelectValue placeholder="اختر الخزينة" /></SelectTrigger>
                <SelectContent>
                  {cash.filter((c) => (c.treasury_kind ?? "cash") === form.instrument_mode).map((c) => <SelectItem key={c.id} value={c.id}>{c.account_name} ({c.currency})</SelectItem>)}
                </SelectContent>
              </Select>
              {(cashLoading || cashLoadError || cash.length === 0) && <p className="mt-1 text-sm text-muted-foreground">
                {cashLoading ? "جاري تحميل الخزائن…" : cashLoadError ? "تعذر تحميل الخزائن" : "لا توجد خزائن مسجلة"}
              </p>}
            </div>
            <div>
              <Label>العملة</Label>
              <Select value={form.currency} disabled={!!(form.cash_account_id || form.bank_account_id)}
                onValueChange={(v) => setForm({ ...form, currency: v })}>
                <SelectTrigger aria-label="Currency"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>المبلغ</Label>
              <Input type="number" min="0" step="0.01" value={form.amount}
                onChange={(e) => setForm({ ...form, amount: parseFloat(e.target.value) || 0 })} />
            </div>
            <div className="col-span-2">
              <div className="flex items-center justify-between">
                <Label>{manualActive ? "سعر الصرف (إدخال يدوي)" : form.payment_subtype === null ? "سعر بيع البنك المركزي" : "سعر شراء البنك المركزي"}</Label>
                {form.currency !== "EGP" && <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" aria-label="Manual rate" checked={form.rate_manual}
                    onChange={(e) => setForm({ ...form, rate_manual: e.target.checked, manual_rate: form.manual_rate || cbeRate || 0 })} />
                  إيقاف الربط وإدخال السعر يدوياً
                </label>}
              </div>
              <div className="flex gap-2">
                {manualActive
                  ? <Input aria-label="Manual exchange rate" type="number" min="0" step="0.0001" value={form.manual_rate || ""}
                      onChange={(e) => setForm({ ...form, manual_rate: parseFloat(e.target.value) || 0 })} />
                  : <Input aria-label="CBE exchange rate" value={automaticRate ?? ""} readOnly />}
                {form.currency !== "EGP" && !manualActive && <Button variant="outline" size="icon" aria-label="Refresh CBE rate" title="تحديث سعر البنك المركزي"
                  disabled={rateLoading} onClick={() => refreshRate()}><RefreshCw className="h-4 w-4" /></Button>}
              </div>
              {form.currency !== "EGP" && !manualActive && <p className={`mt-1 text-sm ${automaticRate === null ? "text-destructive" : "text-muted-foreground"}`}>
                {rateLoading ? "جاري التحقق من السعر…" : automaticRate === null
                  ? "لا يوجد سعر موثق متاح من البنك المركزي لهذه العملة والتاريخ."
                  : `البنك المركزي المصري — ${cbeQuote?.rate_date ? format(new Date(`${cbeQuote.rate_date}T12:00:00`), "dd/MM/yyyy") : ""}`}
              </p>}
            </div>
            <SectionTitle>البيان</SectionTitle>
            <div className="col-span-2">
              <Label htmlFor="voucher-description">بند المصروف / البيان المحاسبي</Label>
              <Input id="voucher-description" value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, ...treasuryVoucherNarrative(e.target.value) }))} />
            </div>
            <div className="col-span-2">
              <Label>ملاحظات</Label>
              <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <VoucherLivePreview
            isReceipt={form.payment_subtype === null}
            title={form.payment_subtype ? SUBTYPE_LABEL_AR[form.payment_subtype] : "سند قبض"}
            voucherNo={editing ? editing.voucher_no : voucherNumber?.voucher_no ?? ""}
            date={form.voucher_date}
            party={form.party_name}
            amount={Number(form.amount) || 0}
            currency={form.currency}
            rate={automaticRate}
            treasuryName={(form.cash_account_id ? cash.find((c) => c.id === form.cash_account_id)?.account_name : banks.find((b) => b.id === form.bank_account_id)?.account_name) ?? ""}
            lines={(form.lines ?? [])}
            accounts={glAccounts}
            station={stations.find((x) => x.id === form.station_id)?.name ?? ""}
            description={form.description}
          />
          </div>
          <DialogFooter className="gap-2 border-t pt-4 sm:justify-start">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>إلغاء</Button>
            <Button onClick={() => create.mutate()} disabled={create.isPending || (!editing && (numberLoading || !voucherNumber)) || rateLoading || automaticRate === null}>
              {create.isPending ? "جاري الحفظ…" : editing ? "حفظ التعديلات" : "حفظ السند"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Settle custody */}
      <Dialog open={!!settleTarget} onOpenChange={(o) => !o && setSettleTarget(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Settle custody {settleTarget?.voucher_no}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              قيمة العهدة: {num(settleTarget?.amount)} {settleTarget?.currency}. سجّل المنصرف الفعلي على بنوده؛
              يُرحّل القيد تلقائياً (البنود مدينة، العهدة دائنة) ويعود الفرق إلى رصيد الخزينة.
            </p>
            {settleLines.map((l, i) => (
              <div key={i} className="grid grid-cols-2 gap-2 rounded border p-2">
                <AccountPicker accounts={glAccounts} value={l.account_id} side="debit"
                  onChange={(id) => setSettleLines((ls) => ls.map((x, j) => j === i ? { ...x, account_id: id } : x))} />
                <div>
                  <Label>المبلغ المنصرف</Label>
                  <Input type="number" min="0" step="0.01" value={l.amount}
                    onChange={(e) => setSettleLines((ls) => ls.map((x, j) => j === i ? { ...x, amount: parseFloat(e.target.value) || 0 } : x))} />
                </div>
                <div>
                  <Label>البيان</Label>
                  <Input value={l.description}
                    onChange={(e) => setSettleLines((ls) => ls.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
                </div>
                {settleLines.length > 1 && (
                  <Button variant="ghost" size="sm" className="col-span-2 text-destructive"
                    onClick={() => setSettleLines((ls) => ls.filter((_, j) => j !== i))}>حذف البند</Button>
                )}
              </div>
            ))}
            <Button variant="outline" size="sm"
              onClick={() => setSettleLines((ls) => [...ls, { account_id: "", amount: 0, description: "" }])}>
              <Plus className="h-3 w-3" /><span className="ml-1">إضافة بند مصروف</span>
            </Button>
            <div>
              <Label>ملاحظات التسوية</Label>
              <Textarea rows={2} value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} />
            </div>
            <div className="text-sm space-y-1">
              <div>إجمالي المنصرف: <span className="font-semibold">{num(settleSpent)}</span></div>
              <div>يعود إلى الخزينة:{" "}
                <span className="font-semibold">{num(Math.max(Number(settleTarget?.amount || 0) - settleSpent, 0))} {settleTarget?.currency}</span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSettleTarget(null)}>Cancel</Button>
            <Button onClick={() => settle.mutate()} disabled={settle.isPending}>
              {settle.isPending ? "جارٍ التسوية..." : "تسوية وترحيل القيد"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Record advance recovery */}
      <Dialog open={!!recoverTarget} onOpenChange={(o) => !o && setRecoverTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Record advance recovery {recoverTarget?.voucher_no}</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Remaining balance:{" "}
              {num(Math.max(Number(recoverTarget?.amount || 0) - Number(recoverTarget?.recovered_amount || 0), 0))}{" "}
              {recoverTarget?.currency} · Plan: {recoverTarget?.repayment_plan ?? "—"}
            </p>
            <div>
              <Label>Instalment amount</Label>
              <Input type="number" min="0" step="0.01" value={recoverAmount}
                onChange={(e) => setRecoverAmount(parseFloat(e.target.value) || 0)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecoverTarget(null)}>Cancel</Button>
            <Button onClick={() => recover.mutate()} disabled={recover.isPending}>
              {recover.isPending ? "Saving..." : "Record recovery"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
