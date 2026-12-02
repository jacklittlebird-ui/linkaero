import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Landmark, Wallet, ClipboardCheck, ArrowLeftRight } from "lucide-react";
import WelcomeBanner from "@/components/dashboard/WelcomeBanner";
import TreasuryDailyBoard from "@/components/treasury/TreasuryDailyBoard";

export default function TreasuryPage() {
  return <div className="space-y-6" dir="rtl">
    <WelcomeBanner channel="treasury" />
    <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
      <div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-3 text-primary"><Wallet className="h-6 w-6" /></span><h1 className="text-2xl font-bold">نظرة عامة على الخزينة</h1></div>
      <nav className="flex flex-wrap gap-2" aria-label="إدارة الخزينة">
        <Button asChild variant="ghost" size="sm"><Link to="/treasury/cash-accounts"><Wallet className="me-2 h-4 w-4" />حسابات الخزينة</Link></Button>
        <Button asChild variant="ghost" size="sm"><Link to="/treasury/bank-accounts"><Landmark className="me-2 h-4 w-4" />الحسابات البنكية</Link></Button>
        <Button asChild variant="ghost" size="sm"><Link to="/treasury/bank-transfers"><ArrowLeftRight className="me-2 h-4 w-4" />التحويلات</Link></Button>
        <Button asChild variant="ghost" size="sm"><Link to="/treasury/bank-reconciliation"><ClipboardCheck className="me-2 h-4 w-4" />التسوية البنكية</Link></Button>
      </nav>
    </header>
    <TreasuryDailyBoard />
  </div>;
}
