/** Returns an error response unless the caller is a signed-in admin. */
export async function requireAdmin(req: Request, admin: any, headers: Record<string, string>): Promise<Response | null> {
  const deny = (status: number, error: string) =>
    new Response(JSON.stringify({ error }), { status, headers: { ...headers, "Content-Type": "application/json" } });
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return deny(401, "Sign in required");
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return deny(401, "Sign in required");
  const { data: role } = await admin.from("user_roles").select("id").eq("user_id", data.user.id).eq("role", "admin").maybeSingle();
  return role ? null : deny(403, "Admins only");
}
