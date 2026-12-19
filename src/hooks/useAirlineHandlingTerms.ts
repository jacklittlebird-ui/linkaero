import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { parseHandlingTerms, type HandlingTerms } from "@/lib/airlineHandlingBilling";

export interface AirlineHandlingContract { id: string; contract_no: string; airline: string; airline_iata: string | null; terms: HandlingTerms }
export const airlineHandlingTermsKey = ["contracts", "handling_terms"] as const;

/** Active airline contracts that carry a handling price list. */
export function useAirlineHandlingContracts() {
  const { session } = useAuth();
  return useQuery({
    queryKey: airlineHandlingTermsKey,
    enabled: !!session,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<AirlineHandlingContract[]> => {
      const { data, error } = await supabase.from("contracts")
        .select("id,contract_no,airline,airline_iata,status,handling_terms")
        .not("handling_terms", "is", null).eq("status", "Active").order("airline");
      if (error) throw error;
      return (data || []).flatMap(c => {
        const terms = parseHandlingTerms(c.handling_terms);
        return terms ? [{ id: c.id, contract_no: c.contract_no, airline: c.airline, airline_iata: c.airline_iata, terms }] : [];
      });
    },
  });
}

/** The handling contract of one airline (matched by name), or null. */
export function useAirlineHandlingContract(airline: string | null | undefined) {
  const q = useAirlineHandlingContracts();
  const key = (airline || "").trim().toLowerCase();
  return { contract: key ? q.data?.find(c => c.airline.trim().toLowerCase() === key) ?? null : null, isLoading: q.isLoading };
}
