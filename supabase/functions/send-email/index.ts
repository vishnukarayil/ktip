// Edge function: send-email. Called from the browser with the user's JWT.
// Delegates may trigger only mails about their own registration or ticket. Admin only for the rest.
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendMail } from "../_shared/mail.ts";
import { templates } from "../_shared/templates.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const OWN = new Set(["registration_received", "ticket_opened"]);
const ADMIN_ONLY = new Set(["payment_confirmed", "payment_reminder", "slides_released", "deadline_reminder", "results_released", "certificate_ready", "ticket_reply"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: u } = await admin.auth.getUser((req.headers.get("Authorization") ?? "").replace("Bearer ", ""));
    if (!u?.user) return json({ error: "Not signed in" }, 401);
    const { data: isAdm } = await admin.from("admins").select("user_id").eq("user_id", u.user.id).maybeSingle();
    const b = await req.json(); const t: string = b.template;
    if (!templates[t]) return json({ error: "Unknown template" }, 400);
    if (ADMIN_ONLY.has(t) && !isAdm) return json({ error: "Admin only" }, 403);

    const jobs: { to: string; user_id: string; session_id: string | null; data: Record<string, unknown> }[] = [];
    if (t === "registration_received" || b.registration_ids) {
      const ids: string[] = b.registration_ids ?? [b.registration_id];
      const { data: regs } = await admin.from("registrations").select("*, profiles(*), sessions(*), certificates(kind)").in("id", ids);
      for (const r of regs ?? []) {
        if (OWN.has(t) && r.user_id !== u.user.id) continue;
        jobs.push({ to: r.profiles.email, user_id: r.user_id, session_id: r.session_id, data: { name: r.profiles.full_name, session: r.sessions, amount_due: r.amount_due, discount_label: r.discount_label, waitlist: r.status === "waitlist", eqa: (r.certificates ?? []).some((c: any) => c.kind === "eqa_report") } });
      }
    } else if (t.startsWith("ticket_") || t === "admin_new_ticket") {
      const { data: tk } = await admin.from("tickets").select("*, profiles(*)").eq("id", b.ticket_id).single();
      if (!tk || (!isAdm && tk.user_id !== u.user.id)) return json({ error: "Not allowed" }, 403);
      if (t === "ticket_opened") {
        const to = Deno.env.get("GMAIL_USER") ?? "vishnu@pathonotes.in";
        const d = { name: tk.profiles.full_name, email: tk.profiles.email, subject: tk.subject };
        const m = templates.admin_new_ticket(d); await sendMail(to, m.subject, m.html, tk.profiles.email);
        await admin.from("email_log").insert({ to_email: to, template: "admin_new_ticket", subject: m.subject, session_id: tk.session_id });
      }
      jobs.push({ to: tk.profiles.email, user_id: tk.user_id, session_id: tk.session_id, data: { name: tk.profiles.full_name, subject: tk.subject, body: b.body } });
    }
    let sent = 0;
    for (const j of jobs) {
      const m = templates[t](j.data);
      try { await sendMail(j.to, m.subject, m.html); sent++; await admin.from("email_log").insert({ user_id: j.user_id, session_id: j.session_id, to_email: j.to, template: t, subject: m.subject }); }
      catch (e) { await admin.from("email_log").insert({ user_id: j.user_id, session_id: j.session_id, to_email: j.to, template: t, subject: m.subject, status: "failed", error: String(e).slice(0, 300) }); }
    }
    return json({ sent, total: jobs.length });
  } catch (e) { return json({ error: String(e) }, 500); }
});
