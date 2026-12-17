import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const appOrigin = Deno.env.get("TRACKER_APP_ORIGIN") ?? "http://127.0.0.1:8788";
const options = { auth: { persistSession: false, autoRefreshToken: false } };

Deno.serve(async (request) => {
  if (request.headers.get("Origin") !== appOrigin) return new Response(null, { status: 403 });
  const headers = {
    "Access-Control-Allow-Origin": appOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
  const reply = (status: number, message?: string) =>
    Response.json(message ? { message } : { deleted: true }, { status, headers });

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return reply(405, "Use POST.");
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply(401, "Sign in again.");

  const admin = createClient(url, serviceRole, options);
  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user?.email || !user.email_confirmed_at) return reply(401, "Sign in again.");
  const body = await request.json().catch(() => null);
  if (typeof body?.password !== "string" || !body.password || body.password.length > 1024) {
    return reply(400, "Enter your current password.");
  }

  const auth = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, options).auth;
  const confirmed = await auth.signInWithPassword({ email: user.email, password: body.password });
  if (confirmed.error || confirmed.data.user?.id !== user.id) {
    return reply(403, "Could not verify your password.");
  }
  const deleted = await admin.auth.admin.deleteUser(user.id);
  if (deleted.error) {
    await auth.signOut({ scope: "local" });
    return reply(500, "Could not delete your account. Try again.");
  }
  return reply(200);
});
