import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Printer, FileSpreadsheet, FileText, Wallet, CreditCard, Receipt, ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Clock3, Plus, RefreshCw } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import TreasuryCharts from "./TreasuryCharts";
import { exportTreasuryWorkbook } from "@/lib/exportExcel";
import { printRtlReport } from "@/lib/printTable";
import { computeRange, isPending, isAdvance, isCustody, advanceRemaining, isOperationalVoucher, projectTreasuryPool, type TreasuryPool, TVoucher } from "@/lib/treasuryBalance";
import { useTreasuryChanges } from "@/hooks/useTreasuryChanges";
import TreasuryNotices from "./TreasuryNotices";
import { useAuth } from "@/contexts/AuthContext";
import { CalendarButton } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { dailyTreasuryTransactions, nonZeroTreasuryBalances, treasuryCardTransactions, type TreasuryDetailKind } from "@/lib/treasuryDashboard";

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const toDMY = (iso: string) => iso.split("-").reverse().join("/");
const fromDMY = (s: string) => { const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

type Row = TVoucher & { id: string; voucher_no: string; description: string; party_name: string | null; repayment_plan?: string | null; cheque_no?: string | null; cheque_date?: string | null; drawn_on_bank?: string | null; exchange_rate?: number; reference?: string | null; notes?: string | null };

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="border-s-4 border-accent ps-2 text-base font-bold">{children}</h2>
);

export default function TreasuryDailyBoard() {
  const { session } = useAuth();
  useTreasuryChanges();
  const [pool, setPool] = useState<TreasuryPool>("cash");
  const [allCurrencies, setAllCurrencies] = useState(false);
  const [activeView, setActiveView] = useState("overview");
  const [printOrientation, setPrintOrientation] = useState<"portrait" | "landscape">("portrait");
  const [detail, setDetail] = useState<{ pool: TreasuryPool; kind: TreasuryDetailKind; title: string } | null>(null);
  const [detailCurrency, setDetailCurrency] = useState("all");
  const openDetail = (selectedPool: TreasuryPool, kind: TreasuryDetailKind, title: string) => {
    setDetailCurrency("all"); setDetail({ pool: selectedPool, kind, title });
  };
  const statementRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const [repayTarget, setRepayTarget] = useState<Row | null>(null);
  const [repayAmount, setRepayAmount] = useState(0);
  const recovery = useMutation({
    mutationFn: async () => {
      if (!repayTarget || repayAmount <= 0 || repayAmount > advanceRemaining(repayTarget)) throw new Error("أدخل مبلغ سداد لا يتجاوز المتبقي");
      const { error } = await supabase.rpc("record_advance_recovery", { _voucher_id: repayTarget.id, _amount: repayAmount, _notes: "سداد الموظف للخزينة" });
      if (error) throw error;
    },
    onSuccess: () => {
      for (const key of ["treasury_vouchers_board", "treasury_vouchers", "v_treasury_balances", "journal_entries"]) qc.invalidateQueries({ queryKey: [key] });
      setRepayTarget(null); toast.success("تم تسجيل السداد وترحيل سند القبض");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const today = new Date().toISOString().slice(0, 10);
  const [fromText, setFromText] = useState(toDMY(today));
  const [toText, setToText] = useState(toDMY(today));
  const to = fromDMY(toText) ?? today;
  const fromRaw = fromDMY(fromText) ?? to;
  const from = fromRaw > to ? to : fromRaw;
  const date = to;
  const mask = (raw: string) => { const d = raw.replace(/\D/g, "").slice(0, 8); return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join("/"); };

  const { data: allVouchers = [], isLoading, error } = useQuery({
    queryKey: ["treasury_vouchers_board"],
    enabled: !!session,
    queryFn: async () => {
      const result: Row[] = [];
      for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase.from("treasury_vouchers")
        .select("id,voucher_no,voucher_type,payment_subtype,status,currency,amount,voucher_date,description,party_name,settled_amount,recovered_amount,repayment_plan,cash_account_id,bank_account_id,lines,cheque_no,cheque_date,drawn_on_bank,exchange_rate,reference,notes")
        .neq("status", "void").order("voucher_date").order("id").range(offset, offset + 999);
      if (error) throw error;
      result.push(...(data ?? []) as unknown as Row[]);
      if (!data || data.length < 1000) break;
      }
      return result;
    },
  });
  const { data: poolAccounts = [], error: accountsError } = useQuery({
    queryKey: ["treasury_pool_accounts"], enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.from("cash_accounts").select("id,gl_account_id,treasury_kind,currency,opening_balance");
      if (error) throw error;
      return data ?? [];
    },
  });
  const vouchers = useMemo(() => projectTreasuryPool(allVouchers, poolAccounts, pool), [allVouchers, poolAccounts, pool]);
  const initialBalance = (c: string, p: TreasuryPool = pool) => poolAccounts.filter((a) => a.treasury_kind === p && a.currency === c).reduce((s, a) => s + Number(a.opening_balance), 0);

  const currencies = useMemo(() => {
    const s = Array.from(new Set([...vouchers.map((v) => v.currency), ...poolAccounts.filter((a) => a.treasury_kind === pool).map((a) => a.currency)]));
    return s.length ? s.sort((a, b) => (a === "EGP" ? -1 : b === "EGP" ? 1 : a.localeCompare(b))) : ["EGP"];
  }, [vouchers, poolAccounts, pool]);
  const [cur, setCur] = useState<string | null>(null);
  const currency = cur && currencies.includes(cur) ? cur : currencies[0];
  useEffect(() => {
    if (activeView === "statement" && !allCurrencies) statementRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [activeView, allCurrencies, cur]);

  const day = computeRange(vouchers, currency, from, to, initialBalance(currency));
  const inRange = (v: Row) => v.voucher_date >= from && v.voucher_date <= to;
  const periodMovements = from === to ? dailyTreasuryTransactions(vouchers, currency, to) : vouchers.filter((v) => v.currency === currency && inRange(v));
  const ins = periodMovements.filter((v) => v.voucher_type === "receipt" && isOperationalVoucher(v));
  const outs = periodMovements.filter((v) => v.voucher_type !== "receipt" && !isPending(v) && isOperationalVoucher(v));
  const pendings = vouchers.filter((v) => v.currency === currency && isCustody(v) && v.voucher_date <= date);
  const advances = vouchers.filter((v) => v.currency === currency && isAdvance(v) && v.voucher_date <= date);
  const active = pendings.filter((v) => v.status !== "settled");
  const settled = pendings.filter((v) => v.status === "settled");
  const rows = Math.max(ins.length, outs.length, 1);

  const bayan = (v: Row) => [v.description, v.party_name].filter(Boolean).join(" — ") || "—";
  const tSide = (v: Row | undefined, money: (n: number) => string | number) => v ? [toDMY(v.voucher_date), v.voucher_no, bayan(v), money(Number(v.amount))] : ["", "", "", ""];
  const tRows = Array.from({ length: rows }, (_, i) => [...tSide(ins[i], fmt), ...tSide(outs[i], fmt)]);
  const tRowsRaw = Array.from({ length: rows }, (_, i) => [...tSide(ins[i], (n) => n), ...tSide(outs[i], (n) => n)]);
  const statement = [...ins, ...outs].sort((a, b) => a.voucher_date.localeCompare(b.voucher_date) || a.voucher_no.localeCompare(b.voucher_no));
  let run = day.opening;
  const stRows = statement.map((v) => {
    const isIn = v.voucher_type === "receipt"; const amt = Number(v.amount);
    run += isIn ? amt : -amt;
    return { date: toDMY(v.voucher_date), no: v.voucher_no, desc: bayan(v), inAmt: isIn ? amt : 0, outAmt: isIn ? 0 : amt, bal: run };
  });
  const poolName = pool === "meeza" ? "كارت ميزة" : pool === "collection_cheques" ? "شيكات تحت التحصيل" : "الخزينة النقدية";
  const period = `${poolName} — من ${toDMY(from)} إلى ${toDMY(to)} — ${currency}`;
  const summary: [string, string][] = [["رصيد أول المدة", fmt(day.opening)], ["إجمالي وارد", fmt(day.receipts)], ["إجمالي منصرف", fmt(day.payments)], ["رصيد كاش", fmt(day.cash)], ["معلقات", fmt(day.pending)], ["السلف", fmt(day.advances)], ["الرصيد النهائي", fmt(day.final)]];
  const head = ["التاريخ", "رقم الإذن", "البيان", "وارد", "منصرف", "الرصيد"];
  const doPrint = () => printRtlReport({ title: "كشف حركة الخزينة", subtitle: period, summary, head,
    body: [["", "", "رصيد أول المدة", "", "", fmt(day.opening)], ...stRows.map((r) => [r.date, r.no, r.desc, r.inAmt ? fmt(r.inAmt) : "", r.outAmt ? fmt(r.outAmt) : "", fmt(r.bal)])],
    footer: ["", "", "الإجمالي", fmt(day.receipts), fmt(day.payments), fmt(day.cash)],
    sections: [
      { title: "الخزينة — T-Account", head: ["الوارد — التاريخ", "رقم السند", "البيان", "المبلغ", "المنصرف — التاريخ", "رقم السند", "البيان", "المبلغ"], body: tRows, footer: ["", "", "إجمالي الوارد", fmt(day.receipts), "", "", "إجمالي المنصرف", fmt(day.payments)] },
      { title: "بيان المعلقات", head: ["التاريخ", "السند", "البيان", "المبلغ", "الحالة", "المسوّى"], body: pendings.map((v) => [toDMY(v.voucher_date), v.voucher_no, bayan(v), fmt(Number(v.amount)), v.status === "settled" ? "مسوّى" : "نشط", fmt(Number(v.settled_amount || 0))]) },
      { title: "بيان سلف الموظفين — HR", head: ["التاريخ", "السند", "الموظف", "السلفة", "المسدد", "المتبقي", "خطة السداد"], body: advances.map((v) => [toDMY(v.voucher_date), v.voucher_no, v.party_name || v.description, fmt(Number(v.amount)), fmt(Number(v.recovered_amount || 0)), fmt(advanceRemaining(v)), v.repayment_plan || "—"]) },
    ],
    pageGroups: [[0], [1, 2]],
    signatures: ["أمين الخزينة", "المراجع", "رئيس الحسابات", "المدير المالي", "يعتمد،"], orientation: printOrientation });
  const doExcel = () => exportTreasuryWorkbook(`treasury-statement-${currency}-${from}_${to}.xlsx`, period, [
    { name: "كشف الحركة", title: "كشف حركة الخزينة", summary, head, body: [["", "", "رصيد أول المدة", "", "", day.opening], ...stRows.map((r) => [r.date, r.no, r.desc, r.inAmt || "", r.outAmt || "", r.bal]), ["", "", "الإجمالي", day.receipts, day.payments, day.cash], ["", "", "معلقات", "", "", day.pending], ["", "", "السلف", "", "", day.advances], ["", "", "الرصيد النهائي", "", "", day.final]] },
    { name: "T-Account", title: "الخزينة — T-Account", head: ["الوارد — التاريخ", "رقم السند", "البيان", "المبلغ", "المنصرف — التاريخ", "رقم السند", "البيان", "المبلغ"], body: [...tRowsRaw, ["", "", "إجمالي الوارد", day.receipts, "", "", "إجمالي المنصرف", day.payments]] },
    { name: "المعلقات", title: "بيان المعلقات", head: ["التاريخ", "السند", "البيان", "المبلغ", "الحالة", "المسوّى"], body: pendings.map((v) => [toDMY(v.voucher_date), v.voucher_no, bayan(v), Number(v.amount), v.status === "settled" ? "مسوّى" : "نشط", Number(v.settled_amount || 0)]) },
    { name: "السلف", title: "بيان سلف الموظفين", head: ["التاريخ", "السند", "الموظف", "السلفة", "المسدد", "المتبقي", "خطة السداد"], body: advances.map((v) => [toDMY(v.voucher_date), v.voucher_no, v.party_name || v.description || "", Number(v.amount), Number(v.recovered_amount || 0), advanceRemaining(v), v.repayment_plan || "—"]) },
  ]);

  const poolSummaries = (["cash", "meeza", "collection_cheques"] as TreasuryPool[]).map((p) => {
    const movements = projectTreasuryPool(allVouchers, poolAccounts, p);
    const values = Array.from(new Set(["EGP", ...poolAccounts.filter((a) => a.treasury_kind === p).map((a) => a.currency), ...movements.map((v) => v.currency)])).map((c) => ({ currency: c, ...computeRange(movements, c, from, to, initialBalance(c, p)) }));
    return { pool: p, name: p === "cash" ? "الخزينة النقدية" : p === "meeza" ? "كارت ميزة" : "شيكات تحت التحصيل", icon: p === "cash" ? Wallet : p === "meeza" ? CreditCard : Receipt, values };
  });
  const selectPeriod = (kind: "today" | "week" | "month") => {
    const end = new Date();
    const begin = new Date(end);
    if (kind === "week") begin.setDate(begin.getDate() - 6);
    if (kind === "month") begin.setDate(1);
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    setFromText(toDMY(iso(begin))); setToText(toDMY(iso(end)));
  };
  const selectCurrency = (c: string) => {
    setCur(c); setAllCurrencies(false); selectPeriod("today"); setActiveView("statement");
  };
  const nonZeroBalances = nonZeroTreasuryBalances(poolSummaries.find((item) => item.pool === pool)?.values ?? []);
  const detailRows = detail ? treasuryCardTransactions(detail.kind === "settlements" ? allVouchers : projectTreasuryPool(allVouchers, poolAccounts, detail.pool), detail.kind) : [];
  const detailCurrencies = Array.from(new Set(detailRows.map((v) => v.currency))).sort();
  const visibleDetails = detailCurrency === "all" ? detailRows : detailRows.filter((v) => v.currency === detailCurrency);
  const statusName = (status: string) => ({ draft: "مسودة", pending_approval: "بانتظار الاعتماد", approved: "معتمد", posted: "مرحّل", settled: "مسوّى" }[status] ?? status);
  const movementName = (v: Row) => isAdvance(v) ? "سلفة" : isCustody(v) ? "عهدة / معلّق" : v.voucher_type === "receipt" ? "وارد" : "منصرف";
  const quickEntries = [
    { tab: "receipt", label: "إذن استلام", icon: ArrowDownLeft },
    { tab: "general", label: "إذن صرف", icon: ArrowUpRight },
    { tab: "cost", label: "صرف تكاليف", icon: Receipt },
    { tab: "pending_custody", label: "صرف عهدة", icon: Wallet },
    { tab: "advance", label: "صرف سلفة", icon: Clock3 },
    { tab: "meeza_funding", label: "تغذية كارت ميزة", icon: Plus },
    { tab: "meeza", label: "صرف كارت ميزة", icon: CreditCard },
    { tab: "collection_receipt", label: "استلام شيكات", icon: ArrowDownLeft },
    { tab: "collection_payment", label: "صرف شيكات", icon: ArrowUpRight },
  ];

  return (
    <div dir="rtl" className="w-[calc(100cqw-3rem)] max-md:w-full min-w-0 space-y-6">
      <TreasuryNotices />
      <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5"><Label htmlFor="tb-from">من تاريخ</Label><div className="flex gap-1"><Input id="tb-from" value={fromText} maxLength={10} className="w-32 bg-card" dir="ltr" onChange={(e) => setFromText(mask(e.target.value))} /><CalendarButton value={fromDMY(fromText)} onPick={(iso) => setFromText(toDMY(iso))} /></div></div>
          <div className="space-y-1.5"><Label htmlFor="tb-to">إلى تاريخ</Label><div className="flex gap-1"><Input id="tb-to" value={toText} maxLength={10} className="w-32 bg-card" dir="ltr" onChange={(e) => setToText(mask(e.target.value))} /><CalendarButton value={fromDMY(toText)} onPick={(iso) => setToText(toDMY(iso))} /></div></div>
          <div className="flex gap-1 rounded-md bg-muted p-1">{([['today', 'اليوم'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر']] as const).map(([key, label]) => <Button key={key} size="sm" variant="ghost" onClick={() => selectPeriod(key)}>{label}</Button>)}</div>
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" aria-label="تحديث الأرصدة" title="تحديث الأرصدة" onClick={() => { qc.invalidateQueries({ queryKey: ["treasury_vouchers_board"] }); qc.invalidateQueries({ queryKey: ["treasury_pool_accounts"] }); }}><RefreshCw className="h-4 w-4" /></Button>
          <Button size="sm" variant="outline" onClick={() => setPrintOrientation((o) => o === "portrait" ? "landscape" : "portrait")} aria-label="اتجاه الورقة" title="اتجاه الورقة عند الطباعة">{printOrientation === "portrait" ? "ورقة طولي" : "ورقة عرضي"}</Button>
          <Button size="icon" variant="outline" onClick={doPrint} disabled={isLoading || !!error || !!accountsError} aria-label="طباعة" title="طباعة"><Printer className="h-4 w-4" /></Button>
          <Button size="icon" variant="outline" onClick={doPrint} disabled={isLoading || !!error || !!accountsError} aria-label="تصدير PDF" title="تصدير PDF"><FileText className="h-4 w-4" /></Button>
          <Button size="icon" variant="outline" onClick={doExcel} disabled={isLoading || !!error || !!accountsError} aria-label="تصدير Excel" title="تصدير Excel"><FileSpreadsheet className="h-4 w-4" /></Button>
          <Button asChild size="sm" className="ms-2"><Link to="/accounting/treasury-vouchers"><Plus className="me-1 h-4 w-4" />سند جديد</Link></Button>
        </div>
      </div>
      {(error || accountsError) && <p role="alert" className="text-destructive">تعذر تحميل أرصدة الخزينة؛ أعد المحاولة.</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {poolSummaries.map((item) => <Button key={item.pool} variant="outline" onClick={() => { setPool(item.pool); setCur(null); setAllCurrencies(false); openDetail(item.pool, "all", item.name); }} className={`h-auto min-h-[154px] items-stretch whitespace-normal bg-card p-5 text-start shadow-none ${pool === item.pool ? "border-primary ring-1 ring-primary/20" : "border-border"}`}>
          <div className="w-full min-w-0">
            <div className="mb-4 flex items-center justify-between gap-2"><span className="text-base font-bold">{item.name}</span><span className={`rounded-md p-2 ${item.pool === "cash" ? "bg-success/10 text-success" : item.pool === "meeza" ? "bg-primary/10 text-primary" : "bg-warning/10 text-warning"}`}><item.icon className="h-5 w-5" /></span></div>
            {item.pool === "cash" ? <div className="space-y-2">
              {isLoading ? <Skeleton className="h-8 w-28" /> : nonZeroTreasuryBalances(item.values).map((value) => <div key={value.currency} className="flex flex-wrap items-baseline justify-between gap-3"><strong className="break-all text-2xl tabular-nums" dir="ltr">{fmt(value.final)}</strong><span className="text-sm text-muted-foreground" dir="ltr">{value.currency}</span></div>)}
              {!isLoading && !nonZeroTreasuryBalances(item.values).length && <span className="text-sm font-normal text-muted-foreground">لا توجد أرصدة غير صفرية</span>}
            </div> : <div className="flex flex-wrap items-baseline justify-between gap-3"><strong className="break-all text-3xl tabular-nums" dir="ltr">{isLoading ? "…" : fmt(item.values.find((value) => value.currency === currency)?.final ?? 0)}</strong><span className="text-sm text-muted-foreground">{currency}</span></div>}
            <div className="mt-3 text-xs font-normal text-muted-foreground">{toDMY(to)}</div>
          </div>
        </Button>)}
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="أذونات الخزينة السريعة">
        {quickEntries.map((entry) => <Button key={entry.tab} asChild variant="outline" size="sm"><Link to={`/accounting/treasury-vouchers?tab=${entry.tab}&create=1`}><entry.icon className="me-1 h-4 w-4" />{entry.label}</Link></Button>)}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3"><h2 className="text-lg font-bold">{poolName}</h2><div className="flex flex-wrap items-center gap-2"><span className="text-sm text-muted-foreground">العملة</span>{pool === "cash" && <Button size="sm" variant={allCurrencies ? "default" : "outline"} onClick={() => setAllCurrencies(true)}>جميع العملات</Button>}{currencies.map((c) => <Button key={c} size="sm" variant={!allCurrencies && c === currency ? "default" : "outline"} onClick={() => selectCurrency(c)}>{c}</Button>)}</div></div>
      {allCurrencies ? <section className="space-y-4"><Heading>أرصدة جميع العملات</Heading><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{nonZeroBalances.map((balance) => <Button key={balance.currency} variant="outline" onClick={() => selectCurrency(balance.currency)} className="h-auto min-h-24 justify-between gap-3 whitespace-normal bg-card p-4"><span dir="ltr">{balance.currency}</span><strong className="break-all text-2xl tabular-nums" dir="ltr">{fmt(balance.final)}</strong></Button>)}</div>{!isLoading && !nonZeroBalances.length && <p className="py-6 text-center text-muted-foreground">لا توجد أرصدة غير صفرية</p>}{isLoading && <Skeleton className="h-24 w-full" />}</section> : <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "إجمالي الوارد", kind: "incoming" as const, amount: day.receipts, icon: ArrowDownLeft, color: "text-success" },
          { label: "إجمالي المنصرف", kind: "outgoing" as const, amount: day.payments, icon: ArrowUpRight, color: "text-rose" },
          { label: "صافي حركة الفترة", kind: "net" as const, amount: day.receipts - day.payments, icon: ArrowLeftRight, color: "text-primary" },
          { label: "المعلقات والسلف", kind: "settlements" as const, amount: day.pending + day.advances, icon: Clock3, color: "text-warning" },
        ].map((metric) => <Button key={metric.label} variant="outline" onClick={() => openDetail(metric.kind === "settlements" ? "cash" : pool, metric.kind, metric.label)} className="h-auto items-stretch whitespace-normal bg-card p-4 text-start shadow-none"><div className="w-full min-w-0"><div className="flex items-center justify-between gap-2"><span className="text-sm font-normal text-muted-foreground">{metric.label}</span><metric.icon className={`h-4 w-4 ${metric.color}`} /></div><div className="mt-3 flex flex-wrap items-baseline gap-2">{isLoading ? <Skeleton className="h-8 w-28" /> : <strong className="break-all text-2xl tabular-nums" dir="ltr">{fmt(metric.amount)}</strong>}<span className="text-xs font-normal text-muted-foreground">{currency}</span></div></div></Button>)}
      </div>
      <Tabs value={activeView} onValueChange={setActiveView} className="min-w-0">
        <div className="overflow-x-auto border-b"><TabsList className="h-auto min-w-max justify-start gap-1 rounded-none bg-transparent p-0">
          {[["overview", "التحليلات"], ["equation", "معادلة الرصيد"], ["statement", "كشف الحركة"], ["taccount", "T-Account"], ["settlements", "العهد والسلف"]].map(([value, title]) => <TabsTrigger key={value} value={value} data-no-translate={value === "taccount" ? "true" : undefined} className="rounded-none border-b-2 border-transparent px-4 py-3 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none">{title}</TabsTrigger>)}
        </TabsList></div>
        <TabsContent value="overview" className="space-y-6 pt-5">
          <TreasuryCharts incoming={ins} outgoing={outs} from={from} to={to} currency={currency} balances={poolSummaries.map((item) => ({ name: item.pool === "cash" ? "النقدية" : item.pool === "meeza" ? "ميزة" : "الشيكات", balance: item.values.find((v) => v.currency === currency)?.final ?? 0 }))} />
          <div className="border-t pt-5"><div className="mb-3 flex items-center justify-between"><h2 className="font-bold">أحدث الحركات</h2><Button variant="ghost" size="sm" asChild><Link to="/accounting/treasury-vouchers">سندات الخزينة</Link></Button></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-sm"><thead className="bg-muted/50"><tr>{["التاريخ", "السند", "البيان", "وارد", "منصرف"].map((h) => <th className="p-3 text-right font-medium text-muted-foreground" key={h}>{h}</th>)}</tr></thead><tbody>{stRows.slice(-6).reverse().map((r, i) => <tr key={i} className="border-b"><td className="whitespace-nowrap p-3">{r.date}</td><td className="whitespace-nowrap p-3">{r.no}</td><td className="max-w-xs break-words p-3">{r.desc}</td><td className="p-3 font-semibold text-success">{r.inAmt ? fmt(r.inAmt) : "—"}</td><td className="p-3 font-semibold text-rose">{r.outAmt ? fmt(r.outAmt) : "—"}</td></tr>)}{!stRows.length && <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">{isLoading ? "جارٍ تحميل الحركات…" : "لا توجد حركات في هذه الفترة"}</td></tr>}</tbody></table></div></div>
          <section className="border-t pt-5"><h2 className="mb-4 font-bold">أرصدة جميع العملات</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{(pool === "cash" ? nonZeroBalances.map((balance) => balance.currency) : currencies).map((c) => { const balance = computeRange(vouchers, c, from, to, initialBalance(c)); return <Button key={c} variant="outline" onClick={() => selectCurrency(c)} className="h-auto min-h-20 flex-col items-start gap-2 bg-card p-3"><span className="text-xs text-muted-foreground">{c}</span><strong className="max-w-full break-all text-lg tabular-nums" dir="ltr">{fmt(balance.final)}</strong></Button>; })}</div></section>
        </TabsContent>
        <TabsContent value="equation" className="space-y-6 pt-5">
          <Heading>معادلة الرصيد لكل عملة — {poolName}</Heading>
          {currencies.map((c) => { const r = computeRange(vouchers, c, from, to, initialBalance(c)); return <section key={c} className="border-b pb-6"><div className="mb-4 flex items-center justify-between"><h3 className="text-lg font-bold">{c}</h3><span className="text-sm text-muted-foreground">حتى {toDMY(to)}</span></div><div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">{[["رصيد أول المدة", r.opening], ["+ الوارد", r.receipts], ["− المنصرف", r.payments], ["− المعلقات", r.pending], ["− السلف", r.advances], ["= الرصيد الفعلي", r.final]].map(([label, amount], i) => <div key={String(label)} className={`border-s-2 ps-3 ${i === 5 ? "border-primary text-primary" : "border-border"}`}><div className="text-sm">{label}</div><strong className="mt-1 block break-all text-xl tabular-nums" dir="ltr">{fmt(Number(amount))}</strong></div>)}</div></section>; })}
        </TabsContent>
        <TabsContent value="taccount" className="space-y-4 pt-5">
      <Heading>{poolName} — T-Account ({currency})</Heading>
      <Card className="overflow-x-auto shadow-none">
        <CardContent className="min-w-[600px] p-0">
          <div className="grid grid-cols-2 text-sm font-bold">
            <div className="bg-success/10 p-3 text-success">الوارد — التاريخ / السند / البيان / المبلغ</div>
            <div className="bg-destructive/10 p-3 text-destructive">المنصرف — التاريخ / السند / البيان / المبلغ</div>
          </div>
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="grid grid-cols-2 border-t text-sm">
              {[ins[i], outs[i]].map((v, j) => (
                <div key={j} className={`flex justify-between gap-3 p-3 ${j === 0 ? "border-l" : ""}`}>
                  {v ? (
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground">{toDMY(v.voucher_date)} — {v.voucher_no}</div>
                      <div><span className="font-semibold">البيان: </span>{[v.description, v.party_name].filter(Boolean).join(" — ") || "—"}</div>
                    </div>
                  ) : <span>—</span>}
                  {v && <span className={`shrink-0 font-bold ${j === 0 ? "text-success" : "text-destructive"}`}>{fmt(Number(v.amount))}</span>}
                </div>
              ))}
            </div>
          ))}
          <div className="grid grid-cols-2 border-t bg-muted/50 text-sm font-bold">
            <div className="flex justify-between border-l p-3"><span>إجمالي الوارد</span><span className="text-success">{fmt(day.receipts)}</span></div>
            <div className="flex justify-between p-3"><span>إجمالي المنصرف</span><span className="text-destructive">{fmt(day.payments)}</span></div>
          </div>
        </CardContent>
      </Card>

        </TabsContent>
        <TabsContent ref={statementRef} value="statement" className="space-y-4 pt-5 scroll-mt-20">
      <Heading>{from === today && to === today ? `المعاملات اليومية — ${poolName} — ${currency} — ${toDMY(today)}` : `كشف الحركة ${period}`}</Heading>
      <Card className="overflow-x-auto">
        <CardContent className="p-0">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/50"><tr>{head.map((h) => <th key={h} className="p-2 text-right">{h}</th>)}</tr></thead>
            <tbody>
              <tr className="border-t font-bold"><td className="p-2" colSpan={5}>رصيد أول المدة</td><td className="p-2">{fmt(day.opening)}</td></tr>
              {stRows.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="p-2">{r.date}</td><td className="p-2">{r.no}</td><td className="p-2">{r.desc}</td>
                  <td className="p-2 text-success">{r.inAmt ? fmt(r.inAmt) : ""}</td>
                  <td className="p-2 text-destructive">{r.outAmt ? fmt(r.outAmt) : ""}</td>
                  <td className="p-2">{fmt(r.bal)}</td>
                </tr>
              ))}
              {stRows.length === 0 && <tr className="border-t"><td colSpan={6} className="p-3 text-center text-muted-foreground">{from === today && to === today ? "لا توجد معاملات لهذه العملة اليوم" : "لا توجد حركات في هذه الفترة"}</td></tr>}
            </tbody>
          </table>
        </CardContent>
      </Card>


        </TabsContent>
        <TabsContent value="settlements" className="space-y-4 pt-5">
      <Heading>بيان سلف الموظفين ({fmt(day.advances)})</Heading>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted"><tr>{["التاريخ", "السند", "الموظف", "السلفة", "المسدد", "المتبقي", "التسوية"].map((h) => <th className="p-2 text-right" key={h}>{h}</th>)}</tr></thead>
          <tbody>{advances.map((v) => <tr className="border-t" key={v.id}>
            <td className="p-2">{toDMY(v.voucher_date)}</td><td className="p-2">{v.voucher_no}</td><td className="p-2">{v.party_name || v.description}</td>
            <td className="p-2">{fmt(Number(v.amount))}</td><td className="p-2">{fmt(Number(v.recovered_amount || 0))}</td><td className="p-2">{fmt(advanceRemaining(v))}</td>
            <td className="p-2">{["approved", "posted"].includes(v.status) && advanceRemaining(v) > 0 ? <Button size="sm" variant="outline" onClick={() => { setRepayTarget(v); setRepayAmount(advanceRemaining(v)); }}>تسوية</Button> : advanceRemaining(v) === 0 ? "مسوّاة" : "بانتظار الاعتماد"}</td>
          </tr>)}{!advances.length && <tr><td className="p-3 text-center" colSpan={7}>لا توجد سلف</td></tr>}</tbody>
        </table>
      </div>
      <Heading>تسوية المعلقات</Heading>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-4">
          <div className="mb-2 text-center font-bold text-warning">المعلقات النشطة ({fmt(day.pending)})</div>
          {active.length === 0 ? <p className="text-center text-sm text-muted-foreground">لا توجد معلقات</p> :
            active.map((v) => (
              <div key={v.id} className="flex items-center justify-between border-t py-2 text-sm">
                <span>{v.voucher_no} — {v.description || v.party_name}</span>
                <span className="flex items-center gap-2">{fmt(Number(v.amount))}
                  <Button asChild size="sm" variant="outline"><Link to="/accounting/treasury-vouchers?tab=pending_custody">تسوية</Link></Button>
                </span>
              </div>
            ))}
        </div>
        <div className="rounded-lg border border-success/40 bg-success/10 p-4">
          <div className="mb-2 text-center font-bold text-success">المعلقات المسواة (للإيضاح فقط — لا تُحسب)</div>
          {settled.length === 0 ? <p className="text-center text-sm text-muted-foreground">لا توجد</p> :
            settled.map((v) => (
              <div key={v.id} className="flex justify-between border-t py-2 text-sm text-success">
                <span>{v.voucher_no} — {v.description || v.party_name}</span><span>{fmt(Number(v.amount))}</span>
              </div>
            ))}
        </div>
      </div>
        </TabsContent>
      </Tabs>
      </>}
      <Dialog open={!!detail} onOpenChange={(open) => { if (!open) setDetail(null); }}>
        <DialogContent dir="rtl" className="flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-6xl flex-col overflow-hidden">
          <DialogHeader className="pe-8"><DialogTitle>جميع المعاملات — {detail?.title}</DialogTitle></DialogHeader>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button size="sm" variant={detailCurrency === "all" ? "default" : "outline"} onClick={() => setDetailCurrency("all")}>جميع العملات</Button>
            {detailCurrencies.map((c) => <Button key={c} size="sm" variant={detailCurrency === c ? "default" : "outline"} onClick={() => setDetailCurrency(c)}>{c}</Button>)}
            <span className="ms-auto text-sm text-muted-foreground">عدد المعاملات: {visibleDetails.length}</span>
          </div>
          <div className="min-h-0 overflow-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="bg-muted"><tr>{["التاريخ", "السند", "نوع الحركة", "البيان / الطرف", "العملة", "المبلغ", "سعر الصرف", "المسوّى / المسدد", "المتبقي", "الحالة", "بيانات الشيك / المرجع"].map((h) => <th key={h} className="p-3 text-start">{h}</th>)}</tr></thead>
              <tbody>{visibleDetails.map((v, i) => <tr key={`${v.id}-${i}`} className="border-b">
                <td className="whitespace-nowrap p-3" dir="ltr">{toDMY(v.voucher_date)}</td><td className="whitespace-nowrap p-3" dir="ltr">{v.voucher_no}</td><td className="p-3">{movementName(v)}</td>
                <td className="min-w-48 p-3">{bayan(v)}{v.notes && <div className="text-xs text-muted-foreground">{v.notes}</div>}{v.repayment_plan && <div className="text-xs text-muted-foreground">{v.repayment_plan}</div>}</td>
                <td className="p-3" dir="ltr">{v.currency}</td><td className="p-3 tabular-nums" dir="ltr">{fmt(Number(v.amount))}</td><td className="p-3 tabular-nums" dir="ltr">{fmt(Number(v.exchange_rate ?? 1))}</td>
                <td className="p-3 tabular-nums" dir="ltr">{isPending(v) ? fmt(Number(isAdvance(v) ? v.recovered_amount || 0 : v.settled_amount || 0)) : "—"}</td>
                <td className="p-3 tabular-nums" dir="ltr">{isAdvance(v) ? fmt(advanceRemaining(v)) : isCustody(v) ? fmt(v.status === "settled" ? 0 : Math.max(0, Number(v.amount) - Number(v.settled_amount || 0))) : "—"}</td>
                <td className="p-3">{statusName(v.status)}</td><td className="p-3">{[v.cheque_no, v.cheque_date ? toDMY(v.cheque_date) : null, v.drawn_on_bank, v.reference].filter(Boolean).join(" — ") || "—"}</td>
              </tr>)}{!visibleDetails.length && <tr><td colSpan={11} className="p-8 text-center text-muted-foreground">{isLoading ? "جارٍ تحميل المعاملات…" : "لا توجد معاملات"}</td></tr>}</tbody>
            </table>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!repayTarget} onOpenChange={(open) => { if (!open) setRepayTarget(null); }}>
        <DialogContent dir="rtl"><DialogHeader><DialogTitle>تسوية سلفة — {repayTarget?.voucher_no}</DialogTitle></DialogHeader>
          <p>{repayTarget?.party_name} — المتبقي: {repayTarget ? fmt(advanceRemaining(repayTarget)) : ""} {repayTarget?.currency}</p>
          <Label htmlFor="advance-repaid">المبلغ الذي سدده الموظف للخزينة</Label>
          <Input id="advance-repaid" type="number" min="0" step="0.01" value={repayAmount} onChange={(e) => setRepayAmount(Number(e.target.value))} />
          <DialogFooter><Button variant="outline" onClick={() => setRepayTarget(null)}>إلغاء</Button><Button disabled={recovery.isPending} onClick={() => recovery.mutate()}>تسجيل السداد</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
