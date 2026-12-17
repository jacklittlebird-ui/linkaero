import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { VendorRate } from "@/lib/handlingVendorCost";

export interface VendorContract {
  id: string;
  provider: string;
  vendor_name: string;
  service_category: string;
  contract_no: string;
  title: string;
  stations: string;
  service_scope: string;
  currency: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
  payment_terms: string;
  notes: string;
}

export const vendorContractsKey = ["vendor_contracts"] as const;

/** All vendor contracts with their price lines (a few hundred rows in total). */
export function useVendorContracts() {
  const { session } = useAuth();
  return useQuery({
    queryKey: vendorContractsKey,
    enabled: !!session,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data: contracts, error } = await supabase.from("vendor_contracts").select("*").order("vendor_name");
      if (error) throw error;
      const rates: VendorRate[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error: e } = await supabase.from("vendor_handling_rates").select("*").order("sort_order").order("id").range(from, from + 999);
        if (e) throw e;
        rates.push(...((data || []) as unknown as VendorRate[]));
        if (!data || data.length < 1000) break;
      }
      return (contracts as VendorContract[]).map(c => ({ ...c, rates: rates.filter(r => r.contract_id === c.id) }));
    },
  });
}

/** Active price lines of one provider (egyptair, eas, emaas, zas, emak). */
export function useVendorRates(provider: string | null | undefined) {
  const q = useVendorContracts();
  const contract = q.data?.find(c => c.provider === provider && c.status === "Active") ?? null;
  return { contract, rates: contract?.rates ?? [], isLoading: q.isLoading, error: q.error };
}
