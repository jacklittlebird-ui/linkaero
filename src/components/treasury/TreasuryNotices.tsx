import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { BellRing } from "lucide-react";
import { toast } from "sonner";

export default function TreasuryNotices() {
  const { user } = useAuth();
  const client = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: ["notifications", "treasury", user?.id], enabled: !!user,
    queryFn: async () => {
      if (!user) return [];
      const { data, error } = await supabase.from("notifications").select("id,title,message")
        .eq("user_id", user.id).eq("category", "treasury").eq("is_read", false).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
  const acknowledge = useMutation({
    mutationFn: async (id: string) => {
      if (!user) throw new Error("يلزم تسجيل الدخول");
      const { error } = await supabase.from("notifications").update({ is_read: true }).eq("id", id).eq("user_id", user.id);
      if (error) throw error;
    },
    onSuccess: () => { void client.invalidateQueries({ queryKey: ["notifications"] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!data.length) return null;
  return <section dir="rtl" className="space-y-2 border-s-4 border-warning bg-warning/10 p-4" aria-label="تنبيهات أمين الخزينة">
    <h2 className="flex items-center gap-2 font-bold"><BellRing className="h-4 w-4" />تنبيهات التعديل والإلغاء</h2>
    {data.map((notice) => <div key={notice.id} className="flex flex-wrap items-start justify-between gap-3 border-t py-2">
      <div className="min-w-0 flex-1"><strong>{notice.title}</strong><p className="text-sm">{notice.message}</p></div>
      <Button size="sm" variant="outline" disabled={acknowledge.isPending} onClick={() => acknowledge.mutate(notice.id)}>تم الاطلاع</Button>
    </div>)}
  </section>;
}