// Edge function: scheduled. Run hourly by Supabase Cron (see README). Header x-cron-secret is checked against the vault secret ktip_cron_secret (see supabase/cron.sql).
// Jobs: slides released email, answer deadline reminder (24h before), payment reminder (3 days after registering, once, only if no payment reference has been entered).
import { createClient } from "npm:@supabase/supabase-js@2";
import { sendMail } from "../_shared/mail.ts";
import { templates } from "../_shared/templates.ts";

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: ok } = await db.rpc("check_cron_secret", { p: req.headers.get("x-cron-secret") ?? "" });
  if (ok !== true) return new Response("forbidden", { status: 403 });
  const now = new Date(), iso = now.toISOString(), report: Record<string, number> = {};
  const { data: sessions } = await db.from("sessions").select("*").in("status", ["open", "closed"]);

  async function go(r: any, s: any, t: string, stamp?: string) {
    const m = templates[t]({ name: r.profiles.full_name, session: s, amount_due: r.amount_due });
    // Stamp first: if the stamp cannot be saved we never send, so nobody can be emailed twice.
    if (stamp) {
      const { error } = await db.from("registrations").update({ [stamp]: iso }).eq("id", r.id);
      if (error) { await db.from("email_log").insert({ user_id: r.user_id, session_id: s.id, to_email: r.profiles.email, template: t, subject: m.subject, status: "failed", error: ("stamp: " + error.message).slice(0, 300) }); return; }
    }
    try {
      await sendMail(r.profiles.email, m.subject, m.html);
      await db.from("email_log").insert({ user_id: r.user_id, session_id: s.id, to_email: r.profiles.email, template: t, subject: m.subject });
      report[t] = (report[t] ?? 0) + 1;
    } catch (e) {
      if (stamp) await db.from("registrations").update({ [stamp]: null }).eq("id", r.id);
      await db.from("email_log").insert({ user_id: r.user_id, session_id: s.id, to_email: r.profiles.email, template: t, subject: m.subject, status: "failed", error: String(e).slice(0, 300) });
    }
  }
  for (const s of sessions ?? []) {
    const base = () => db.from("registrations").select("*, profiles(full_name,email)").eq("session_id", s.id).eq("status", "registered");
    if (s.slides_release_at && new Date(s.slides_release_at) <= now && s.slides_url) {
      const { data } = await base().in("payment_status", ["paid", "waived"]).is("slides_notified_at", null);
      for (const r of data ?? []) await go(r, s, "slides_released", "slides_notified_at");
    }
    if (s.answers_deadline) {
      const dl = new Date(s.answers_deadline).getTime();
      if (dl > now.getTime() && dl - now.getTime() < 864e5) {
        const { data } = await base().in("payment_status", ["paid", "waived"]).is("submitted_at", null).is("reminder_sent_at", null).not("slides_notified_at", "is", null);
        for (const r of data ?? []) await go(r, s, "deadline_reminder", "reminder_sent_at");
      }
    }
    const cutoff = new Date(now.getTime() - 3 * 864e5).toISOString();
    const { data: unpaid } = await base().eq("payment_status", "pending").lt("created_at", cutoff).is("payment_reminded_at", null).is("delegate_payment_ref", null);
    for (const r of unpaid ?? []) await go(r, s, "payment_reminder", "payment_reminded_at");
  }
  return new Response(JSON.stringify(report), { headers: { "Content-Type": "application/json" } });
});
