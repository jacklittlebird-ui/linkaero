import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

export function useTreasuryChanges() {
  const { user } = useAuth();
  const client = useQueryClient();
  useEffect(() => {
    if (!user) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let subscribed = false;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const key of ["treasury_vouchers_board", "treasury_vouchers", "v_treasury_balances", "notifications", "flight_cost_report"])
          void client.invalidateQueries({ queryKey: [key] });
      }, 150);
    };
    const channel = supabase.channel(`treasury:${user.id}`, { config: { private: true } })
      .on("broadcast", { event: "changed" }, refresh)
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        if (subscribed) refresh();
        else {
          const state = client.getQueryState(["treasury_vouchers_board"]);
          if (state && Date.now() - state.dataUpdatedAt > 10000 && state.fetchStatus !== "fetching") refresh();
        }
        subscribed = true;
      });
    return () => { clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [user?.id, client]);
}