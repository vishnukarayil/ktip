// Admin core: boot, session switcher, Overview, Sessions and cases, Delegates and payments, Tickets.
const TABS = {};        // name -> async function(el)
const TAB_LABELS = { overview: "Overview", session: "Session and cases", delegates: "Delegates and payments", tickets: "Tickets", finance: "Revenue and expenses",
  assessment: "Assessment", certificates: "Certificates", mailing: "Mailing list", promo: "Promotions", logs: "Logs", notices: "Notices" };
let SESSIONS = [], SES = null, CURTAB = "overview";

async function adminStart() {
  try {
    await renderHeader();
    await requireUser();
    if (!(await isAdmin())) { $("main").innerHTML = '<div class="card"><p>This area is for organisers only.</p></div>'; return; }
    $("#tabs").innerHTML = Object.entries(TAB_LABELS).map(([k, v]) => `<button data-tab="${k}">${v}</button>`).join("");
    $$("#tabs button").forEach(b => b.onclick = () => openTab(b.dataset.tab));
    $("#sessionSel").onchange = () => { localStorage.ktipSession = $("#sessionSel").value; SES = SESSIONS.find(s => s.id === $("#sessionSel").value); openTab(CURTAB); };
    $("#newSession").onclick = () => createSession(null);
    $("#cloneSession").onclick = () => createSession(SES);
    await loadSessions();
    openTab(location.hash.slice(1) in TAB_LABELS ? location.hash.slice(1) : "overview");
  } catch (e) { if (e.message !== "redirect") fail(e); }
}

async function loadSessions(selectId) {
  const { data, error } = await sb.from("sessions").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  SESSIONS = data;
  const want = selectId || localStorage.ktipSession;
  SES = SESSIONS.find(s => s.id === want) || SESSIONS[0] || null;
  $("#sessionSel").innerHTML = SESSIONS.map(s => `<option value="${s.id}" ${SES && s.id === SES.id ? "selected" : ""}>${esc(s.code)}: ${esc(s.title)} (${s.status})</option>`).join("") || "<option>No sessions yet</option>";
}

function openTab(name) {
  CURTAB = name; location.hash = name;
  $$("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  const el = $("#view"); el.innerHTML = '<p class="muted">Loading...</p>';
  if (!SES && name !== "session") { el.innerHTML = '<div class="card"><p>Create a session first (button above).</p></div>'; return; }
  TABS[name](el).catch(fail);
}

async function createSession(from) {
  const code = (prompt("Short code for the new session (letters and digits, e.g. GIP2027)", "") || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!code) return;
  const title = prompt("Session title", from ? "" : "New session"); if (!title) return;
  const base = from ? { ...from } : {};
  ["id", "created_at", "slides_url", "zoom_url", "zoom_details", "zoom_visible_from", "slides_release_at", "answers_deadline", "live_at", "registration_opens", "registration_closes", "early_bird_until"].forEach(k => delete base[k]);
  const row = { ...base, code, title, status: "draft", results_released: false };
  const { data, error } = await sb.from("sessions").insert(row).select().single();
  if (error) return fail(error);
  toast("Session created as a draft. Set the dates and cases next.");
  await loadSessions(data.id); openTab("session");
}

const SES_FIELDS = [
  ["code", "Code", "text"], ["title", "Title", "text"], ["subtitle", "Subtitle", "text"], ["status", "Status", "select:draft,open,closed,archived"],
  ["case_type", "Case type", "text"], ["case_count", "Number of cases", "number"],
  ["fee_consultant", "Fee, consultant (INR)", "number"], ["fee_pg", "Fee, PG (INR)", "number"], ["fee_recording", "Fee, recording only (0 to hide)", "number"],
  ["early_bird_pct", "Early bird or alumni discount %", "number"], ["early_bird_until", "Early bird until", "dt"],
  ["registration_opens", "Registration opens", "dt"], ["registration_closes", "Registration closes", "dt"], ["live_at", "Live discussion at", "dt"],
  ["slides_release_at", "Slides release at", "dt"], ["answers_deadline", "Answers deadline", "dt"], ["capacity", "Capacity (blank for unlimited)", "number"],
  ["cpd_points", "CPD points (blank until accredited)", "number"], ["cert_prefix", "Certificate prefix", "text"], ["mentor_share_pct", "Mentor share %", "number"],
  ["mentor_name", "Mentor name", "text"], ["mentor_role", "Mentor role line", "text"], ["evaluator_name", "Evaluator name", "text"], ["evaluator_role", "Evaluator role line", "text"],
  ["slides_url", "Slides link (hidden from delegates until release)", "text"],
  ["zoom_url", "Zoom link (paid delegates only)", "text"], ["zoom_details", "Meeting ID and passcode (optional, one per line)", "area"],
  ["zoom_visible_from", "Show Zoom link from (blank means 2 hours before the live session)", "dt"]
];

// ------------------------------------------------------------------ Overview
TABS.overview = async el => {
  const [{ data: regs }, { data: exp }, { count: tk }, { data: certs }, { data: bud }] = await Promise.all([
    sb.from("registrations").select("*, profiles(full_name,category)").eq("session_id", SES.id),
    sb.from("expenses").select("amount").eq("session_id", SES.id),
    sb.from("tickets").select("*", { count: "exact", head: true }).eq("session_id", SES.id).neq("status", "closed"),
    sb.from("certificates").select("kind, registrations!inner(session_id)").eq("registrations.session_id", SES.id),
    sb.from("budgets").select("planned").eq("session_id", SES.id).maybeSingle()
  ]);
  const act = regs.filter(r => r.status === "registered");
  const paid = act.filter(r => ["paid", "waived"].includes(r.payment_status));
  const rev = regs.reduce((a, r) => a + Number(r.paid_amount || 0), 0);
  const spent = (exp || []).reduce((a, e) => a + Number(e.amount), 0);
  const subm = act.filter(r => r.submitted_at).length;
  const withRef = act.filter(r => r.payment_status === "pending" && r.delegate_payment_ref).length;
  el.innerHTML = `<div class="grid c4">
    ${[["Registered", act.length], ["Waitlist", regs.filter(r => r.status === "waitlist").length], ["Paid", paid.length], ["Pending payment", act.length - paid.length],
       ["Pending with reference entered", withRef], ["Revenue", inr(rev)], ["Expenses", inr(spent)], ["Net", inr(rev - spent)],
       ["Answers submitted", subm], ["Certificates issued", (certs || []).filter(c => c.kind === "participation").length], ["EQA reports issued", (certs || []).filter(c => c.kind === "eqa_report").length], ["Open tickets", tk || 0]]
      .map(([l, v]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("")}</div>
    <div class="card"><h3>Calendar</h3><table>
      ${[["Registration opens", SES.registration_opens], ["Registration closes", SES.registration_closes], ["Live discussion", SES.live_at], ["Slides release", SES.slides_release_at], ["Answers deadline", SES.answers_deadline]]
        .map(([l, d]) => `<tr><td>${l}</td><td>${d ? fmt(d) : '<span class="muted">not set</span>'}</td></tr>`).join("")}</table></div>
    <div class="card"><h3>What needs attention</h3><ul>
      ${withRef ? `<li>${withRef} delegates have entered a payment reference. Go to Delegates and payments to confirm them.</li>` : ""}
      ${SES.slides_url ? "" : "<li>No slide link has been added yet.</li>"}
      ${!SES.slides_release_at ? "<li>Slide release time is not set. Slides will show as soon as delegates are paid.</li>" : ""}
      ${tk ? `<li>${tk} support tickets are open.</li>` : ""}
      ${SES.status === "draft" ? "<li>This session is a draft. Set the status to open to start registration.</li>" : ""}
      </ul></div>`;
};

// ------------------------------------------------------------------ Session and cases
TABS.session = async el => {
  const s = SES || {};
  const field = ([k, l, t]) => {
    const v = s[k];
    if (t.startsWith("select:")) return `<div><label>${l}</label><select data-k="${k}">${t.slice(7).split(",").map(o => `<option ${o === v ? "selected" : ""}>${o}</option>`).join("")}</select></div>`;
    if (t === "dt") return `<div><label>${l}</label><input type="datetime-local" data-k="${k}" data-t="dt" value="${toLocalInput(v)}"></div>`;
    if (t === "area") return `<div><label>${l}</label><textarea rows="3" data-k="${k}" data-t="text">${esc(v ?? "")}</textarea></div>`;
    return `<div><label>${l}</label><input type="${t}" step="any" data-k="${k}" data-t="${t}" value="${esc(v ?? "")}"></div>`;
  };
  const { data: cases } = SES ? await sb.from("session_cases").select("*, case_keys(*)").eq("session_id", SES.id).order("slide_no") : { data: [] };
  el.innerHTML = `<div class="card"><h3>Session settings</h3><div class="grid c2">${SES_FIELDS.map(field).join("")}</div>
    <label>Description (shown on the public page)</label><textarea data-k="description">${esc(s.description)}</textarea>
    <label>Payment instructions (shown to registered delegates only)</label><textarea data-k="payment_instructions">${esc(s.payment_instructions)}</textarea>
    <div class="row" style="margin-top:12px"><button id="saveS">Save session</button>
      <button class="alt" id="relRes">${s.results_released ? "Hide results from delegates" : "Release results to delegates"}</button></div></div>
    <div class="card"><h3>Cases and answer key</h3>
      <p class="muted">The key, alternatives and teaching points are visible to organisers only. Delegates see slide number, age, gender and history, and only after payment is confirmed.</p>
      <div class="tablewrap"><table id="ct"><tr><th>Slide</th><th>Age</th><th>Gender</th><th>History</th><th>Answer key</th><th>Accepted alternatives (semicolon separated)</th><th>Learning points</th><th>Ancillary tests</th><th>Molecular</th><th>Prognosis</th></tr>
      ${(cases || []).map(c => caseRow(c)).join("")}</table></div>
      <div class="row" style="margin-top:10px"><button class="small alt" id="addCase">Add case</button><button class="small" id="saveC">Save cases</button>
        <label class="muted" style="margin:0">Import CSV <input type="file" id="impC" accept=".csv" style="display:inline;width:auto"></label></div>
      <p class="muted">CSV headers: slide_no, age, gender, history, answer_key, accepted_alternatives, learning_points, ancillary, molecular, prognosis</p></div>`;

  $("#saveS").onclick = async () => {
    const upd = {};
    $$("[data-k]", el).forEach(i => { const t = i.dataset.t; let v = i.value; if (t === "dt") v = fromLocalInput(v); else if (t === "number") v = v === "" ? null : Number(v); else if (v === "") v = null; upd[i.dataset.k] = v; });
    if (upd.cert_prefix) upd.cert_prefix = upd.cert_prefix.toUpperCase();
    const { error } = await sb.from("sessions").update(upd).eq("id", SES.id);
    if (error) return fail(error);
    toast("Session saved"); await loadSessions(SES.id); TABS.session(el);
  };
  $("#relRes").onclick = async () => {
    const { error } = await sb.from("sessions").update({ results_released: !SES.results_released }).eq("id", SES.id);
    if (error) return fail(error); await loadSessions(SES.id); TABS.session(el);
  };
  $("#addCase").onclick = () => { const n = $$("#ct tr").length; $("#ct").insertAdjacentHTML("beforeend", caseRow({ slide_no: n, case_keys: null })); };
  $("#saveC").onclick = async () => {
    const rows = $$("#ct tr").slice(1).map(tr => { const g = k => tr.querySelector(`[data-c="${k}"]`).value.trim(); return { slide_no: Number(g("slide_no")), age: g("age"), gender: g("gender"), history: g("history"), answer_key: g("answer_key"), accepted_alternatives: g("accepted_alternatives"), learning_points: g("learning_points"), ancillary: g("ancillary"), molecular: g("molecular"), prognosis: g("prognosis") }; }).filter(r => r.slide_no);
    await saveCases(rows); TABS.session(el);
  };
  $("#impC").onchange = async e => {
    const rows = parseCSV(await e.target.files[0].text()).map(r => ({ ...r, slide_no: Number(r.slide_no) })).filter(r => r.slide_no);
    await saveCases(rows); TABS.session(el);
  };
};
const caseRow = c => { const k = Array.isArray(c.case_keys) ? c.case_keys[0] : c.case_keys; const i = (key, v, w = 120) => `<td><input data-c="${key}" value="${esc(v)}" style="min-width:${w}px"></td>`;
  return `<tr>${i("slide_no", c.slide_no, 50)}${i("age", c.age, 50)}${i("gender", c.gender, 50)}${i("history", c.history, 160)}${i("answer_key", k?.answer_key, 180)}${i("accepted_alternatives", k?.accepted_alternatives, 180)}${i("learning_points", k?.learning_points)}${i("ancillary", k?.ancillary)}${i("molecular", k?.molecular)}${i("prognosis", k?.prognosis)}</tr>`; };
async function saveCases(rows) {
  const a = await sb.from("session_cases").upsert(rows.map(r => ({ session_id: SES.id, slide_no: r.slide_no, age: r.age, gender: r.gender, history: r.history })));
  if (a.error) return fail(a.error);
  const b = await sb.from("case_keys").upsert(rows.filter(r => r.answer_key).map(r => ({ session_id: SES.id, slide_no: r.slide_no, answer_key: r.answer_key, accepted_alternatives: r.accepted_alternatives || null, learning_points: r.learning_points || null, ancillary: r.ancillary || null, molecular: r.molecular || null, prognosis: r.prognosis || null })));
  if (b.error) return fail(b.error);
  toast(rows.length + " cases saved");
}

// ------------------------------------------------------------------ Delegates and payments
let DEL = [];
TABS.delegates = async el => {
  const { data, error } = await sb.from("registrations").select("*, profiles(*)").eq("session_id", SES.id).order("created_at");
  if (error) throw error; DEL = data;
  el.innerHTML = `<div class="card noprint"><div class="row">
    <input id="dq" placeholder="Search name, email, institution" style="max-width:280px">
    <select id="dp" style="max-width:180px"><option value="">All payment states</option><option>pending</option><option>paid</option><option>waived</option><option>refunded</option></select>
    <select id="dst" style="max-width:160px"><option value="">All statuses</option><option>registered</option><option>waitlist</option><option>cancelled</option></select>
    <label class="check" style="margin:0"><input type="checkbox" id="dref"> <span>Reference entered</span></label>
    <button class="small alt" id="dx">Export CSV</button></div>
    <div class="row" style="margin-top:8px"><b>Selected:</b>
      <button class="small" data-bulk="paid">Mark paid</button><button class="small alt" data-bulk="waived">Waive fee</button>
      <button class="small alt" data-bulk="pending">Back to pending</button><button class="small danger" data-bulk="refunded">Refund</button>
      <button class="small alt" data-bulk="cancel">Cancel registration</button><button class="small alt" data-bulk="promote">Promote from waitlist</button><button class="small" data-bulk="restore">Restore cancelled</button>
      <span class="muted" id="selc"></span></div></div>
    <div class="card noprint"><b>Reconcile payments in bulk.</b> <span class="muted">Paste bank or UPI statement lines as <code>reference,amount</code> (one per line) or upload a CSV with those two columns. Delegates whose entered reference matches are marked paid after you confirm.</span>
      <textarea id="recon" placeholder="UTR123456789,1499"></textarea><div class="row"><input type="file" id="reconF" accept=".csv" style="width:auto"><button class="small" id="reconGo">Match</button></div><div id="reconOut"></div></div>
    <div class="tablewrap"><table id="dt"></table></div>`;
  const draw = () => {
    const q = $("#dq").value.toLowerCase(), p = $("#dp").value, st = $("#dst").value, ref = $("#dref").checked;
    const rows = DEL.filter(r => (!q || (r.profiles.full_name + r.profiles.email + (r.profiles.institution || "")).toLowerCase().includes(q)) && (!p || r.payment_status === p) && (!st || r.status === st) && (!ref || r.delegate_payment_ref));
    $("#dt").innerHTML = `<tr><th><input type="checkbox" id="all"></th><th>Name</th><th>Institution</th><th>Cat</th><th>Type</th><th>Status</th><th>Payment</th><th>Due</th><th>Paid</th><th>Their reference</th><th>Our reference</th><th>Registered</th><th></th></tr>` +
      rows.map(r => `<tr><td><input type="checkbox" class="sel" value="${r.id}"></td><td><b>${esc(r.profiles.full_name)}</b><br><span class="muted">${esc(r.profiles.email)}<br>${esc(r.profiles.phone)}</span></td><td>${esc(r.profiles.institution)}</td><td>${esc(r.profiles.category)}</td><td>${esc(r.reg_type)}</td><td>${esc(r.status)}</td><td>${payPill(r.payment_status)}</td>
      <td>${inr(r.amount_due)}<br><span class="muted">${esc(r.discount_label)}</span></td><td>${r.paid_amount ? inr(r.paid_amount) : ""}<br><span class="muted">${fmtDate(r.paid_at)}</span></td><td>${esc(r.delegate_payment_ref)}</td><td>${esc(r.payment_ref)}</td><td>${fmtDate(r.created_at)}</td>
      <td><button class="small alt" data-edit="${r.id}">Edit</button> <button class="small alt" data-note="${r.profiles.id}">Note</button> ${r.status === "cancelled" ? `<button class="small" data-restore="${r.id}">Restore</button> ` : ""}<button class="small danger" data-rm="${r.profiles.id}">Delete</button></td></tr>`).join("");
    $("#all").onchange = e => { $$(".sel").forEach(c => c.checked = e.target.checked); cnt(); };
    $$(".sel").forEach(c => c.onchange = cnt);
    $$("[data-edit]").forEach(b => b.onclick = () => editReg(b.dataset.edit, el));
    $$("[data-restore]").forEach(b => b.onclick = () => bulkAction("restore", [b.dataset.restore], el));
    $$("[data-rm]").forEach(b => b.onclick = async () => {
      if (!confirm("Delete this delegate's account and personal data? If they have paid, their name stays in the list as (deleted) for your payment records, with all other details removed. This cannot be undone.")) return;
      const { data, error } = await sb.functions.invoke("delete-account", { body: { user_id: b.dataset.rm } });
      if (error || data?.error) return fail(error || new Error(data.error));
      toast(data.mode === "deleted" ? "Delegate deleted" : "Delegate deleted, kept in the list as (deleted) for your payment records"); TABS.delegates(el);
    });
    $$("[data-note]").forEach(b => b.onclick = async () => { const p = DEL.find(r => r.profiles.id === b.dataset.note).profiles; const n = prompt("Private note about " + p.full_name, p.admin_notes || ""); if (n === null) return; const { error } = await sb.from("profiles").update({ admin_notes: n }).eq("id", p.id); error ? fail(error) : (p.admin_notes = n, toast("Note saved")); });
  };
  const cnt = () => $("#selc").textContent = $$(".sel:checked").length + " selected";
  ["dq", "dp", "dst", "dref"].forEach(i => $("#" + i).oninput = draw); draw();
  $("#dx").onclick = () => download(`delegates_${SES.code}.csv`, toCSV(DEL.map(r => ({ name: r.profiles.full_name, email: r.profiles.email, phone: r.profiles.phone, institution: r.profiles.institution, category: r.profiles.category, type: r.reg_type, status: r.status, payment: r.payment_status, due: r.amount_due, paid: r.paid_amount, delegate_ref: r.delegate_payment_ref, our_ref: r.payment_ref, registered: r.created_at })), ["name", "email", "phone", "institution", "category", "type", "status", "payment", "due", "paid", "delegate_ref", "our_ref", "registered"]));
  $$("[data-bulk]").forEach(b => b.onclick = () => bulkAction(b.dataset.bulk, $$(".sel:checked").map(c => c.value), el));
  const runRecon = async text => {
    const lines = parseCSV("ref,amount\n" + text.trim());
    const out = lines.map(l => { const hit = DEL.find(r => r.delegate_payment_ref && r.delegate_payment_ref.toLowerCase() === l.ref.toLowerCase()); return { l, hit }; });
    $("#reconOut").innerHTML = `<table><tr><th>Line</th><th>Matched delegate</th><th>Expected</th><th>Check</th></tr>${out.map(({ l, hit }) => `<tr><td>${esc(l.ref)}, ${esc(l.amount)}</td><td>${hit ? esc(hit.profiles.full_name) : '<span class="err">no match</span>'}</td><td>${hit ? inr(hit.amount_due) : ""}</td><td>${hit ? (Number(l.amount) === Number(hit.amount_due) ? '<span class="pill ok">amount agrees</span>' : '<span class="pill warn">amount differs</span>') : ""}</td></tr>`).join("")}</table>
      <button class="small" id="reconApply">Mark matched as paid (using the amount in the statement)</button>`;
    $("#reconApply").onclick = async () => {
      let n = 0; const ids = [];
      for (const { l, hit } of out) if (hit && hit.payment_status === "pending") {
        const { error } = await sb.from("registrations").update({ payment_status: "paid", paid_amount: Number(l.amount) || hit.amount_due, paid_at: new Date().toISOString(), payment_mode: "UPI", payment_ref: l.ref }).eq("id", hit.id);
        if (error) return fail(error); n++; ids.push(hit.id);
      }
      toast(n + " delegates marked paid"); if (ids.length) sendMail("payment_confirmed", { registration_ids: ids }); TABS.delegates(el);
    };
  };
  $("#reconGo").onclick = () => runRecon($("#recon").value);
  $("#reconF").onchange = async e => runRecon(await e.target.files[0].text().then(t => t.replace(/^.*\n/, "")));
};

async function bulkAction(kind, ids, el) {
  if (!ids.length) return toast("Select delegates first", true);
  if (kind === "paid") {
    const mode = prompt("Payment mode for these " + ids.length + " delegates (UPI, Bank, Cash)", "UPI"); if (mode === null) return;
    for (const id of ids) { const r = DEL.find(x => x.id === id); if (r.payment_status === "paid") continue;
      const { error } = await sb.from("registrations").update({ payment_status: "paid", paid_amount: r.amount_due, paid_at: new Date().toISOString(), payment_mode: mode, payment_ref: r.delegate_payment_ref || null }).eq("id", id); if (error) return fail(error); }
    toast(ids.length + " marked paid"); sendMail("payment_confirmed", { registration_ids: ids });
  } else if (kind === "waived" || kind === "pending") {
    const { error } = await sb.from("registrations").update(kind === "waived" ? { payment_status: "waived", paid_amount: 0, paid_at: new Date().toISOString() } : { payment_status: "pending", paid_amount: 0, paid_at: null }).in("id", ids); if (error) return fail(error);
  } else if (kind === "refunded") {
    if (!confirm("Mark " + ids.length + " as refunded? Remember to refund the money yourself and record the amount under Expenses if needed.")) return;
    const { error } = await sb.from("registrations").update({ payment_status: "refunded" }).in("id", ids); if (error) return fail(error);
  } else if (kind === "cancel") {
    if (!confirm("Cancel " + ids.length + " registrations?")) return;
    const { error } = await sb.from("registrations").update({ status: "cancelled" }).in("id", ids); if (error) return fail(error);
  } else if (kind === "restore") {
    const n = ids.filter(id => DEL.find(x => x.id === id)?.status === "cancelled").length;
    if (!n) return toast("None of the selected registrations are cancelled", true);
    const { error } = await sb.from("registrations").update({ status: "registered" }).in("id", ids).eq("status", "cancelled"); if (error) return fail(error);
    toast(n + " registrations restored. Payment status was not changed.");
  } else if (kind === "promote") {
    const { error } = await sb.from("registrations").update({ status: "registered" }).in("id", ids).eq("status", "waitlist"); if (error) return fail(error);
  }
  TABS.delegates(el);
}
async function editReg(id, el) {
  const r = DEL.find(x => x.id === id);
  const due = prompt("Amount due (INR) for " + r.profiles.full_name, r.amount_due); if (due === null) return;
  const label = prompt("Discount label (blank for none)", r.discount_label || ""); if (label === null) return;
  const type = prompt("Registration type: live or recording", r.reg_type); if (type === null) return;
  const { error } = await sb.from("registrations").update({ amount_due: Number(due), discount_label: label || null, reg_type: type === "recording" ? "recording" : "live" }).eq("id", id);
  error ? fail(error) : TABS.delegates(el);
}

// ------------------------------------------------------------------ Tickets
TABS.tickets = async el => {
  const { data, error } = await sb.from("tickets").select("*, profiles(full_name,email), ticket_messages(*)").eq("session_id", SES.id).order("updated_at", { ascending: false });
  if (error) throw error;
  el.innerHTML = `<div class="row noprint"><select id="tf" style="max-width:160px"><option value="">All</option><option>open</option><option>pending</option><option>closed</option></select></div><div id="tl"></div>`;
  const draw = () => {
    const f = $("#tf").value;
    $("#tl").innerHTML = data.filter(t => !f || t.status === f).map(t => `<div class="card"><div class="row"><b>${esc(t.subject)}</b> <span class="pill ${t.status === "closed" ? "" : "warn"}">${t.status}</span><span class="muted">${esc(t.profiles.full_name)} · ${esc(t.profiles.email)} · ${fmt(t.created_at)}</span></div>
      ${t.ticket_messages.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(m => `<p style="margin:6px 0"><span class="muted">${m.sender === "admin" ? "You" : "Delegate"}, ${fmt(m.created_at)}</span><br>${esc(m.body).replace(/\n/g, "<br>")}</p>`).join("")}
      <textarea data-body="${t.id}" placeholder="Reply"></textarea>
      <div class="row"><button class="small" data-reply="${t.id}">Reply and email delegate</button><button class="small alt" data-status="${t.id}:${t.status === "closed" ? "open" : "closed"}">${t.status === "closed" ? "Reopen" : "Close ticket"}</button></div></div>`).join("") || '<p class="muted">No tickets.</p>';
    $$("[data-reply]").forEach(b => b.onclick = async () => { const body = $(`[data-body="${b.dataset.reply}"]`).value.trim(); if (!body) return;
      const { error } = await sb.from("ticket_messages").insert({ ticket_id: b.dataset.reply, sender: "admin", body }); if (error) return fail(error);
      await sb.from("tickets").update({ status: "pending", updated_at: new Date().toISOString() }).eq("id", b.dataset.reply);
      sendMail("ticket_reply", { ticket_id: b.dataset.reply, body }); TABS.tickets(el); });
    $$("[data-status]").forEach(b => b.onclick = async () => { const [id, st] = b.dataset.status.split(":"); const { error } = await sb.from("tickets").update({ status: st, updated_at: new Date().toISOString() }).eq("id", id); error ? fail(error) : TABS.tickets(el); });
  };
  $("#tf").onchange = draw; draw();
};
