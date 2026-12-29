import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useChannel } from "@/contexts/ChannelContext";
import { canSeeService, type ServiceKind } from "@/lib/serviceScope";

/** Sends accounts limited to the other service back to their home page. */
export default function ServiceGate({ service, children }: { service: ServiceKind; children: ReactNode }) {
  const { serviceScope, loading } = useChannel();
  if (loading) return null;
  if (!canSeeService(serviceScope, service)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
