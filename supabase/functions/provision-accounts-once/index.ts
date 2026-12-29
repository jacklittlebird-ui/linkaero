import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
const HASH = "61b1f90f3ddaef357d1891a6cb0a71fea6d0d46585d81b5e6c404f658c4ed198";
const IDS = ["4a17bdfb-6da2-4c05-b85e-c20ca835e2c8", "ea95d9c7-e659-4aa5-9905-001cfa379c31", "0ad5da33-1a74-4592-8609-760c37467bd7", "d7b80c57-612a-453a-9bf7-75ffdde74d66", "2605379a-0027-42df-a86c-1805fe597c19", "8b50383f-9019-4d4d-a509-56938bcd0195"];
const Body = z.object({ items: z.array(z.object({ id: z.string().uuid().refine((v) => IDS.includes(v)), email: z.string().email().endsWith("@linkagency.com"), password: z.string().min(8) })).max(6) });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(req.headers.get("x-setup-token") ?? ""));
  if ([...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("") !== HASH) return json({ error: "denied" }, 401);
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return json({ error: p.error.flatten() }, 400);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const out = [];
  for (const { id, email, password } of p.data.items) {
    const { error } = await admin.auth.admin.updateUserById(id, { email, password, email_confirm: true });
    out.push({ email, ok: !error, error: error?.message });
  }
  return json(out);
});
