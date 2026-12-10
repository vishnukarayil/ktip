// Edge function: delete-account. A delegate may delete their own account; an admin may delete any delegate.
// No paid history: the sign in, profile, registrations, answers and tickets are deleted completely.
// Paid, waived or refunded history: the registration and payment record stay, listed under the person's name followed by
// "(deleted)". Contact details, answers and certificates are removed, the sign in is disabled, and the original email
// address is free for a fresh signup.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: u } = await db.auth.getUser((req.headers.get("Authorization") ?? "").replace("Bearer ", ""));
    if (!u?.user) return json({ error: "Not signed in" }, 401);
    const b = await req.json().catch(() => ({}));
    const target: string = b.user_id ?? u.user.id;
    const { data: me } = await db.from("admins").select("user_id").eq("user_id", u.user.id).maybeSingle();
    if (target !== u.user.id && !me) return json({ error: "Admin only" }, 403);
    const { data: tIsAdmin } = await db.from("admins").select("user_id").eq("user_id", target).maybeSingle();
    if (tIsAdmin) return json({ error: "Admin accounts cannot be deleted here. Remove the admin row first." }, 400);

    const { data: prof } = await db.from("profiles").select("*").eq("id", target).maybeSingle();
    const { data: regs } = await db.from("registrations").select("id,payment_status").eq("user_id", target);
    const keepFinancial = (regs ?? []).some((r) => ["paid", "waived", "refunded"].includes(r.payment_status));

    // stored certificate and report files
    const { data: files } = await db.storage.from("certificates").list(target, { limit: 1000 });
    if (files?.length) await db.storage.from("certificates").remove(files.map((f) => `${target}/${f.name}`));
    await db.from("email_log").delete().eq("user_id", target);

    // mailing list: remove, unless they unsubscribed (then keep only the bare address so they stay suppressed)
    if (prof?.email) {
      const mail = String(prof.email).toLowerCase();
      if (prof.unsubscribed_at) await db.from("contacts").update({ full_name: null, first_name: null, phone: null, institution: null, category: null, sessions_attended: [] }).eq("email", mail);
      else await db.from("contacts").delete().eq("email", mail);
    }

    if (!keepFinancial) {
      const { error } = await db.auth.admin.deleteUser(target);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, mode: "deleted" });
    }

    const anon = `deleted-${target}@deleted.invalid`;
    const ids = (regs ?? []).map((r) => r.id);
    if (ids.length) {
      await db.from("answers").delete().in("registration_id", ids);
      await db.from("scores").delete().in("registration_id", ids);
      await db.from("certificates").delete().in("registration_id", ids);
      await db.from("registrations").update({ delegate_payment_ref: null }).in("id", ids);
    }
    await db.from("tickets").delete().eq("user_id", target);
    await db.from("profiles").update({
      full_name: /\(deleted\)$/.test(prof?.full_name ?? "") ? prof!.full_name : `${prof?.full_name ?? "Delegate"} (deleted)`, certificate_name: null, email: anon, phone: null, institution: null, designation: null,
      reg_number: null, address: null, pin: null, referral_source: null, admin_notes: null, marketing_consent: false, alumni: false,
    }).eq("id", target);
    await db.from("contacts").delete().eq("email", anon); // the profile trigger re-creates a contact row; remove it
    const { error } = await db.auth.admin.updateUserById(target, { email: anon, email_confirm: true, ban_duration: "876000h" });
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, mode: "kept_record" });
  } catch (e) { return json({ error: String(e) }, 500); }
});
