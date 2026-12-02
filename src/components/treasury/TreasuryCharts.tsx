import { Bar, BarChart, CartesianGrid, XAxis, YAxis, ReferenceLine } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent } from "@/components/ui/chart";
import { useAppDirection } from "@/hooks/useAppDirection";
import type { TVoucher } from "@/lib/treasuryBalance";

const fmt = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
// Keep the sign on the left even inside a right-to-left page.
const compact = (value: number) => "\u200E" + Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export default function TreasuryCharts({ incoming, outgoing, balances, currency, from, to }: {
  incoming: TVoucher[]; outgoing: TVoucher[]; balances: { name: string; balance: number }[];
  currency: string; from: string; to: string;
}) {
  const dir = useAppDirection();
  const rtl = dir === "rtl";
  const grouped = new Map<string, { date: string; incoming: number; outgoing: number }>();
  for (const [items, key] of [[incoming, "incoming"], [outgoing, "outgoing"]] as const) {
    for (const item of items) {
      const row = grouped.get(item.voucher_date) ?? { date: item.voucher_date, incoming: 0, outgoing: 0 };
      row[key] += Number(item.amount);
      grouped.set(item.voucher_date, row);
    }
  }
  for (const date of [from, to]) if (!grouped.has(date)) grouped.set(date, { date, incoming: 0, outgoing: 0 });
  const data = [...grouped.values()].sort((a, b) => a.date.localeCompare(b.date));
  const hasMovements = incoming.length + outgoing.length > 0;
  return <div className="grid min-w-0 gap-6 lg:grid-cols-5">
    <section className="min-w-0 lg:col-span-3" aria-label="رسم التدفقات النقدية">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-base font-bold">الوارد والمنصرف خلال الفترة</h2><span className="text-sm text-muted-foreground">{currency}</span></div>
      <ChartContainer className="h-[260px] w-full aspect-auto" config={{ incoming: { label: "الوارد", color: "hsl(var(--success))" }, outgoing: { label: "المنصرف", color: "hsl(var(--rose))" } }} dir={dir}>
        <BarChart data={data} accessibilityLayer margin={rtl ? { left: 8, right: 0, top: 12, bottom: 0 } : { left: 0, right: 8, top: 12, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" reversed={rtl} tickLine={false} axisLine={false} minTickGap={24} tickFormatter={(date: string) => date.split("-").reverse().slice(0, 2).join("/")} />
          <YAxis orientation={rtl ? "right" : "left"} tickLine={false} axisLine={false} width={50} tickFormatter={compact} />
          <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, payload) => String(payload[0]?.payload.date ?? "").split("-").reverse().join("/")} formatter={(value, name) => <div className="flex w-full justify-between gap-6" dir="rtl"><span>{name === "incoming" ? "الوارد" : "المنصرف"}</span><strong>{fmt(Number(value))} {currency}</strong></div>} />} />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="incoming" fill="var(--color-incoming)" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
          <Bar dataKey="outgoing" fill="var(--color-outgoing)" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
      {!hasMovements && <p className="mt-2 text-center text-sm text-muted-foreground">لا توجد حركات في هذه الفترة</p>}
    </section>
    <section className="min-w-0 lg:col-span-2" aria-label="رسم أرصدة الحسابات">
      <div className="mb-4 flex items-center justify-between"><h2 className="text-base font-bold">أرصدة الحسابات المستقلة</h2><span className="text-sm text-muted-foreground">{currency}</span></div>
      <ChartContainer className="h-[260px] w-full aspect-auto" config={{ balance: { label: "الرصيد", color: "hsl(var(--primary))" } }} dir={dir}>
        <BarChart data={balances} accessibilityLayer margin={rtl ? { top: 12, right: 0, left: 8, bottom: 0 } : { top: 12, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" reversed={rtl} tickLine={false} axisLine={false} interval={0} />
          <YAxis orientation={rtl ? "right" : "left"} width={50} tickLine={false} axisLine={false} tickFormatter={compact} />
          <ReferenceLine y={0} stroke="hsl(var(--border))" />
          <ChartTooltip content={<ChartTooltipContent formatter={(value) => <strong dir="ltr">{fmt(Number(value))} {currency}</strong>} />} />
          <Bar dataKey="balance" fill="var(--color-balance)" radius={4} maxBarSize={48} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
    </section>
  </div>;
}