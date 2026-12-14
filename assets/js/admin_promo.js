// Admin: Mailing list, Promotions, Logs.

const MERGE_COLS = ["email", "firstname", "fullname", "category", "institution", "alumni", "session_title", "session_code", "register_url", "unsubscribe_url"];

async function loadContacts() {
  const { data, error } = await sb.from("contacts").select("*").order("created_at", { ascending: false }).limit(10000);
  if (error) { fail(error); return []; }
  return data;
}
async function registeredEmails() {
  const { data } = await sb.from("registrations").select("status, payment_status, reg_type, profiles(email, full_name)").eq("session_id", SES.id);
  const all = new Set(), paid = new Set(), unpaid = new Set(), paidLive = [];
  (data || []).filter(r => r.status === "registered").forEach(r => { const e = (r.profiles?.email || "").toLowerCase(); all.add(e); (["paid", "waived"].includes(r.payment_status) ? paid : unpaid).add(e);
    if (["paid", "waived"].includes(r.payment_status) && r.reg_type !== "recording" && e) paidLive.push({ email: e, full_name: r.profiles?.full_name || "" }); });
  return { all, paid, unpaid, paidLive };
}
function segmentOf(contacts, name, reg) {
  const ok = contacts.filter(c => c.marketing_ok !== false && !c.unsubscribed_at);
  const not = c => !reg.all.has(c.email.toLowerCase());
  switch (name) {
    case "alumni_not_registered": return ok.filter(c => c.alumni && not(c));
    case "all_not_registered": return ok.filter(not);
    case "new_contacts_not_registered": return ok.filter(c => !c.alumni && not(c));
    case "registered_unpaid": return ok.filter(c => reg.unpaid.has(c.email.toLowerCase()));
    case "registered_paid": return ok.filter(c => reg.paid.has(c.email.toLowerCase()));
    case "everyone": return ok;
  }
  return [];
}
const SEGMENTS = { alumni_not_registered: "Alumni who have not registered", all_not_registered: "Everyone who has not registered", new_contacts_not_registered: "New contacts (non alumni) not registered", registered_unpaid: "Registered, payment pending", registered_paid: "Registered and paid", everyone: "Everyone who agreed to emails" };
const regUrl = () => `${K.SITE_URL}/login.html?next=dashboard.html&session=${SES.id}`;
const unsubUrl = c => `${K.SITE_URL}/unsubscribe.html?t=${c.unsub_token}`;
function mergeRows(list) {
  return list.map(c => ({ email: c.email, firstname: ((c.first_name || (c.full_name || "").split(" ")[0] || "") + " " + (c.salutation || "")).trim(), fullname: c.full_name || "", category: c.category || "", institution: c.institution || "", alumni: c.alumni ? "yes" : "no", session_title: SES.title, session_code: SES.code, register_url: regUrl(), unsubscribe_url: unsubUrl(c) }));
}
function xlsxDownload(name, rows, cols) {
  const ws = XLSX.utils.json_to_sheet(rows, { header: cols }); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Contacts"); XLSX.writeFile(wb, name);
}
async function logPromo(kind, channel, segment, n) { await sb.from("promo_log").insert({ session_id: SES.id, kind, channel, segment, recipient_count: n }); }

// ------------------------------------------------------------------ Mailing list
TABS.mailing = async el => {
  const [contacts, reg] = await Promise.all([loadContacts(), registeredEmails()]);
  const unsub = contacts.filter(c => c.unsubscribed_at).length;
  el.innerHTML = `<div class="grid c4"><div class="kpi"><b>${contacts.length}</b><span>Contacts</span></div><div class="kpi"><b>${contacts.filter(c => c.alumni).length}</b><span>Alumni</span></div><div class="kpi"><b>${unsub}</b><span>Unsubscribed</span></div><div class="kpi"><b>${segmentOf(contacts, "everyone", reg).length}</b><span>Can be emailed</span></div></div>
  <div class="card noprint" style="margin-top:12px"><h3>Export for mail merge (Mailmeteor)</h3>
    <p class="muted">Unsubscribed people and those who did not agree to emails are always left out. Column names match merge tags such as {{firstname}} and {{unsubscribe_url}}. Add the unsubscribe link in your template footer.</p>
    <div class="row"><select id="seg" style="max-width:360px">${Object.entries(SEGMENTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select><span id="segn" class="muted"></span>
      <button id="xl">Download Excel</button><button class="alt" id="cs">Download CSV</button></div></div>
  <div class="card noprint"><h3>Import contacts</h3>
    <p class="muted">CSV with a header row. Recognised columns: email, name (or full_name), first_name, salutation, phone, institution, category, alumni (yes or no), sessions_attended (semicolon separated codes). Existing emails are updated, nobody is ever resubscribed.</p>
    <div class="row"><input type="file" id="imp" accept=".csv,.xlsx" style="width:auto"><label style="margin:0"><input type="checkbox" id="impAl"> Mark all as alumni</label><button id="impGo">Import</button></div></div>
  <div class="row noprint"><input id="q" placeholder="Search contacts" style="max-width:300px"><button class="alt small" id="addC">Add one contact</button><button class="alt small" id="expAll">Export everything (backup)</button></div>
  <div class="tablewrap"><table><tr><th>Name</th><th>Email</th><th>Category</th><th>Institution</th><th>Alumni</th><th>Sessions</th><th>Status</th><th></th></tr><tbody id="cbody"></tbody></table></div>`;
  const upd = () => { const n = segmentOf(contacts, $("#seg").value, reg).length; $("#segn").textContent = n + " recipients"; };
  $("#seg").onchange = upd; upd();
  const out = async ch => { const k = $("#seg").value, list = segmentOf(contacts, k, reg); if (!list.length) return toast("Nobody in this segment", true); const rows = mergeRows(list); const f = `mailmerge_${SES.code}_${k}`;
    ch === "x" ? xlsxDownload(f + ".xlsx", rows, MERGE_COLS) : download(f + ".csv", toCSV(rows, MERGE_COLS)); await logPromo("mailmerge", "mailmerge_csv", k, list.length); };
  $("#xl").onclick = () => out("x"); $("#cs").onclick = () => out("c");
  $("#expAll").onclick = () => download("contacts_backup.csv", toCSV(contacts.map(c => ({ ...c, sessions_attended: (c.sessions_attended || []).join(";") })), ["email", "full_name", "first_name", "salutation", "phone", "institution", "category", "alumni", "sessions_attended", "marketing_ok", "unsubscribed_at", "source", "created_at"]));
  const draw = () => { const q = $("#q").value.toLowerCase(); $("#cbody").innerHTML = contacts.filter(c => !q || (c.email + " " + (c.full_name || "") + " " + (c.institution || "")).toLowerCase().includes(q)).slice(0, 300).map(c => `<tr><td>${esc(c.full_name)}</td><td>${esc(c.email)}</td><td>${esc(c.category)}</td><td>${esc(c.institution)}</td><td>${c.alumni ? "yes" : ""}</td><td>${esc((c.sessions_attended || []).join(", "))}</td><td>${c.unsubscribed_at ? '<span class="pill bad">unsubscribed</span>' : c.marketing_ok === false ? '<span class="pill">no consent</span>' : '<span class="pill ok">ok</span>'}</td><td><button class="small alt" data-ed="${esc(c.email)}">Edit</button></td></tr>`).join(""); $$("[data-ed]").forEach(b => b.onclick = () => editContact(b.dataset.ed, contacts, el)); };
  $("#q").oninput = debounce(draw, 200); draw();
  $("#addC").onclick = () => editContact(null, contacts, el);
  $("#impGo").onclick = async () => {
    const f = $("#imp").files[0]; if (!f) return toast("Choose a file", true);
    let rows;
    if (f.name.toLowerCase().endsWith(".xlsx")) { const wb = XLSX.read(await f.arrayBuffer()); const j = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" }); rows = j.map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, "_"), String(v).trim()]))); }
    else { const p = parseCSV(await f.text()); const h = p[0].map(x => x.trim().toLowerCase().replace(/\s+/g, "_")); rows = p.slice(1).filter(r => r.some(x => x.trim())).map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || "").trim()]))); }
    const allAl = $("#impAl").checked, existing = new Map(contacts.map(c => [c.email.toLowerCase(), c]));
    const up = [], seen = new Set();
    rows.forEach(r => { const email = (r.email || r.e_mail || r.email_id || "").toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(email) || seen.has(email)) return; seen.add(email);
      const full = r.full_name || r.name || ""; const old = existing.get(email) || {};
      const ses = (r.sessions_attended || "").split(/[;|]/).map(s => s.trim()).filter(Boolean);
      up.push({ email, full_name: full || old.full_name || null, first_name: r.first_name || old.first_name || (full.replace(/^(dr\.?|prof\.?)\s+/i, "").split(" ")[0]) || null, salutation: r.salutation || old.salutation || "Madam", phone: r.phone || old.phone || null, institution: r.institution || old.institution || null, category: r.category || old.category || null,
        alumni: allAl || /^(y|yes|true|1)$/i.test(r.alumni || "") || !!old.alumni, sessions_attended: [...new Set([...(old.sessions_attended || []), ...ses])], source: old.source || "import" }); });
    if (!up.length) return toast("No valid email addresses found", true);
    if (!confirm(`Import ${up.length} contacts (${up.filter(u => !existing.has(u.email)).length} new)?`)) return;
    for (let i = 0; i < up.length; i += 500) { const { error } = await sb.from("contacts").upsert(up.slice(i, i + 500), { onConflict: "email" }); if (error) return fail(error); }
    toast("Imported"); TABS.mailing(el);
  };
};
async function editContact(email, contacts, el) {
  const c = contacts.find(x => x.email === email) || {};
  const v = (k, p) => prompt(p, c[k] || "");
  const e = email || (prompt("Email") || "").trim().toLowerCase(); if (!e) return;
  const full_name = v("full_name", "Full name"); if (full_name === null) return;
  const salutation = v("salutation", "Salutation (Sir or Madam)"); const institution = v("institution", "Institution"); const category = v("category", "Category (Consultant or PG)");
  const alumni = confirm("Mark as alumni?\nOK = yes, Cancel = no");
  const { error } = await sb.from("contacts").upsert({ email: e, full_name, first_name: full_name.replace(/^(dr\.?|prof\.?)\s+/i, "").split(" ")[0], salutation: salutation || "Madam", institution, category, alumni, source: c.source || "manual" }, { onConflict: "email" });
  error ? fail(error) : TABS.mailing(el);
}

// ------------------------------------------------------------------ Promotions
function recommend(reg) {
  const now = Date.now(), t = d => d ? new Date(d).getTime() : null, day = 864e5;
  const opens = t(SES.registration_opens), closes = t(SES.registration_closes), rel = t(SES.slides_release_at);
  const out = [];
  if (SES.status === "open" || SES.status === "closed") {
    if (closes && closes > now && closes - now < 1.5 * day) out.push({ kind: "last_day", why: "Registration closes within 36 hours.", seg: "all_not_registered" });
    if (rel && rel <= now && rel > now - 3 * day && (!closes || closes > now)) out.push({ kind: "slides_out", why: "Slides were released in the last 3 days and registration is still open.", seg: "all_not_registered" });
    if (opens && opens <= now && opens > now - 3 * day) out.push({ kind: "new_session", why: "Registration opened in the last 3 days. Reach alumni first.", seg: "alumni_not_registered" });
    if (reg.unpaid.size && closes && closes > now) out.push({ kind: "last_day", why: `${reg.unpaid.size} registered delegates have not paid. A reminder is useful.`, seg: "registered_unpaid", reminder: true });
  }
  if (SES.status === "draft") out.push({ kind: "new_session", why: "Session is still a draft. Open it, then announce.", seg: "alumni_not_registered" });
  if (!out.length) out.push({ kind: "new_session", why: "Nothing urgent. Pick a message to send.", seg: "all_not_registered" });
  return out;
}
const fx = d => d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "";
const fxt = d => d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit", hour12: true }) : "";
function copyOf(kind, reminder) {
  const S = SES, fee = `Consultants ₹${Number(S.fee_consultant).toLocaleString("en-IN")} | PG students ₹${Number(S.fee_pg).toLocaleString("en-IN")}`.replace(/ \| /g, "   ");
  const eb = S.early_bird_until && new Date(S.early_bird_until) > new Date() ? `Early bird ${Number(S.early_bird_pct)}% off until ${fx(S.early_bird_until)}` : "";
  const C = {
    new_session: { tag: "NEW SESSION", head: S.title, sub: S.subtitle || `${S.case_count} ${S.case_type} cases with expert discussion`, lines: [`Learn with ${mentorName()}, your mentor for every case`, `${S.case_count} digital slides to review at your own pace`, S.live_at ? `Live discussion with ${mentorName()} on ${fxt(S.live_at)}` : `Live discussion with ${mentorName()}`, "EQA style answer submission with a personal performance report", "Certificate for every delegate"], cta: "Register now", note: S.registration_closes ? `Registration closes ${fx(S.registration_closes)}` : "", subject: `${S.title} is open for registration`, intro: `We are happy to open registration for ${S.title}, mentored by ${mentorName()}.` },
    slides_out: { tag: "SLIDES ARE OUT", head: S.title, sub: "The digital slides have been released", lines: [`${S.case_count} cases are now available to registered delegates`, S.answers_deadline ? `Submit your diagnoses by ${fxt(S.answers_deadline)}` : "Submit your diagnoses on your delegate page", "Your EQA report follows once results are released"], cta: "Still time to register", note: S.registration_closes ? `Registration closes ${fx(S.registration_closes)}` : "", subject: `The slides for ${S.title} are out`, intro: `The digital slides for ${S.title} have been released.` },
    last_day: { tag: reminder ? "PAYMENT REMINDER" : "LAST DAY TO REGISTER", head: S.title, sub: reminder ? "Your registration is waiting for payment" : "Registration closes soon", lines: reminder ? ["Pay using the details on your delegate page", "Enter your payment reference so that we can confirm quickly", "Payment status is updated every three days"] : [`${S.case_count} ${S.case_type} cases`, S.live_at ? `Live discussion on ${fxt(S.live_at)}` : "Live discussion with the mentor", "Certificate for every delegate"], cta: reminder ? "Open my dashboard" : "Register today", note: S.registration_closes ? `Closes ${fxt(S.registration_closes)}` : "", subject: reminder ? `A gentle reminder about your ${S.code} registration` : `Last day to register for ${S.title}`, intro: reminder ? `Your registration for ${S.title} is still awaiting payment.` : `Registration for ${S.title} closes soon.` },
    zoom_link: { service: true, tag: "LIVE SESSION LINK", head: S.title, sub: "Your joining details for the live discussion", lines: [S.live_at ? `Live discussion with ${mentorName()} on ${fxt(S.live_at)} IST` : `Live discussion with ${mentorName()}`, ...String(S.zoom_details || "").split("\n").map(x => x.trim()).filter(Boolean), "Please join a few minutes early", "Your slides and answer sheet are on your delegate page"], cta: "Join on Zoom", href: S.zoom_url || "", note: "", subject: `Your Zoom link for ${S.title}`, intro: `Here are your joining details for the live discussion of ${S.title}, with ${mentorName()}.` }
  };
  const c = C[kind]; c.fee = c.service ? "" : fee; c.eb = c.service ? "" : eb; return c;
}
const mentorName = () => SES.mentor_name || K.MENTOR;
const photoUrl = () => new URL(K.MENTOR_PHOTO, K.SITE_URL + "/").href;
function flyerHTML(kind, reminder) {
  const c = copyOf(kind, reminder), m = mentorName();
  return `<div id="flyer" style="width:1080px;height:1350px;box-sizing:border-box;padding:64px 80px 56px;background:linear-gradient(160deg,#1f2e4a 0%,#2c4270 60%,#1f2e4a 100%);color:#f4f6fa;font-family:Georgia,'Times New Roman',serif;display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden">
  <div style="position:absolute;inset:26px;border:2px solid #c9d1de;opacity:.55"></div>
  <div style="position:relative;text-align:center"><div style="letter-spacing:.35em;font-size:24px;color:#c9d1de">${esc(K.SITE_NAME.toUpperCase())}</div>
    <div style="margin:26px auto 0;display:inline-block;padding:10px 34px;border:2px solid #e2e7f0;font-size:30px;letter-spacing:.22em">${esc(c.tag)}</div></div>
  <div style="position:relative;display:flex;align-items:center;justify-content:center;gap:40px;margin:8px 0">
    <img src="${esc(photoUrl())}" crossorigin="anonymous" onerror="this.remove()" style="width:250px;height:250px;border-radius:50%;object-fit:cover;object-position:center top;border:6px solid #e2e7f0;background:#2c4270">
    <div style="text-align:left"><div style="letter-spacing:.3em;font-size:22px;color:#f3d98b">YOUR MENTOR</div>
      <div style="font-size:50px;line-height:1.1;font-weight:700;margin-top:10px">${esc(m)}</div>
      ${SES.mentor_role ? `<div style="font-size:26px;margin-top:10px;font-style:italic;color:#d5dbe7;max-width:560px">${esc(SES.mentor_role)}</div>` : ""}</div></div>
  <div style="position:relative;text-align:center"><div style="font-size:60px;line-height:1.1;font-weight:700">${esc(c.head)}</div><div style="font-size:30px;margin-top:14px;color:#d5dbe7;font-style:italic">${esc(c.sub)}</div></div>
  <div style="position:relative;font-size:31px;line-height:1.4">${c.lines.map(l => `<div style="margin:7px 0;padding-left:44px;position:relative"><span style="position:absolute;left:0;color:#c9d1de">◆</span>${esc(l)}</div>`).join("")}</div>
  <div style="position:relative;text-align:center"><div style="font-size:28px;color:#d5dbe7">${esc(c.fee)}</div>${c.eb ? `<div style="font-size:26px;margin-top:6px;color:#f3d98b">${esc(c.eb)}</div>` : ""}${c.note ? `<div style="font-size:25px;margin-top:6px;color:#d5dbe7">${esc(c.note)}</div>` : ""}
    <div style="margin-top:20px;display:inline-block;background:#e2e7f0;color:#1f2e4a;padding:14px 52px;font-size:36px;font-weight:700">${esc(c.cta)}</div>
    <div style="font-size:28px;margin-top:14px">${esc(K.SITE_URL.replace(/^https?:\/\//, ""))}</div>
    <div style="font-size:23px;margin-top:12px;color:#c9d1de">Questions? ${esc(K.CONTACT_NAME)} | ${esc(K.CONTACT_PHONE)} | ${esc(K.CONTACT_EMAIL)}</div></div></div>`;
}
function emailHTML(kind, reminder) {
  const c = copyOf(kind, reminder), m = mentorName();
  return `<div style="font-family:Georgia,serif;max-width:600px;margin:auto;color:#1c2433;line-height:1.6"><div style="background:#1f2e4a;color:#fff;padding:22px 26px;text-align:center"><div style="letter-spacing:.25em;font-size:12px;color:#c9d1de">${esc(K.SITE_NAME.toUpperCase())}</div><div style="font-size:22px;margin-top:6px">${esc(c.head)}</div></div>
<div style="padding:24px 26px;border:1px solid #d9dee8;border-top:0">
<table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:14px"><tr><td style="width:96px;vertical-align:middle"><img src="${esc(photoUrl())}" alt="${esc(m)}" width="88" height="88" style="width:88px;height:88px;border-radius:50%;object-fit:cover;display:block"></td>
<td style="vertical-align:middle"><div style="font-size:11px;letter-spacing:.2em;color:#8a6d1f">YOUR MENTOR</div><div style="font-size:20px;font-weight:bold">${esc(m)}</div>${SES.mentor_role ? `<div style="font-size:13px;color:#5a6478;font-style:italic">${esc(SES.mentor_role)}</div>` : ""}</td></tr></table>
<p>Dear {{firstname}},</p><p>${esc(c.intro)}${c.service ? "" : " " + esc(c.sub) + "."}</p><ul>${c.lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul>
${c.service ? "" : `<p><b>Fee:</b> ${esc(c.fee)}${c.eb ? `<br><b>${esc(c.eb)}</b>` : ""}${c.note ? `<br>${esc(c.note)}` : ""}</p>`}
<p style="text-align:center;margin:26px 0"><a href="${c.service ? esc(c.href) : esc(regUrl())}" style="background:#1f2e4a;color:#fff;padding:12px 28px;text-decoration:none">${esc(c.cta)}</a></p>
<p>Any questions? Please write to <a href="mailto:${esc(K.CONTACT_EMAIL)}">${esc(K.CONTACT_EMAIL)}</a> or WA ${esc(K.CONTACT_PHONE)}.</p>
<p>With warm regards,<br>${esc(SES.evaluator_name || K.CONTACT_NAME)}<br>${esc(K.SITE_NAME)}</p></div>
<p style="font-size:12px;color:#7a8499;text-align:center">${c.service ? `You are receiving this because you are registered for ${esc(SES.title)}. Please do not forward the link.` : `You are receiving this because you attended or showed interest in our sessions. <a href="{{unsubscribe_url}}">Unsubscribe</a>`}</p></div>`;
}
function waText(kind, reminder) {
  const c = copyOf(kind, reminder);
  return `*${c.tag}*\n${c.head}\nWith your mentor *${mentorName()}*\n\n${c.intro}\n${c.lines.map(l => "• " + l).join("\n")}${c.fee ? "\n\n" + c.fee : ""}${c.eb ? "\n" + c.eb : ""}${c.note ? "\n" + c.note : ""}\n\n${c.cta}: ${c.service ? c.href : K.SITE_URL}\nQuestions? ${K.CONTACT_NAME}, ${K.CONTACT_PHONE}, ${K.CONTACT_EMAIL}`;
}
TABS.promo = async el => {
  const [contacts, reg] = await Promise.all([loadContacts(), registeredEmails()]);
  const recs = recommend(reg);
  el.innerHTML = `<div class="card"><h3>Suggested now</h3>${recs.map(r => `<div class="row" style="margin:6px 0"><span class="pill ok">${esc(copyOf(r.kind, r.reminder).tag)}</span><span>${esc(r.why)}</span><span class="muted">${segmentOf(contacts, r.seg, reg).length} recipients</span><button class="small" data-use="${r.kind}:${r.seg}:${r.reminder ? 1 : 0}">Use this</button></div>`).join("")}</div>
  <div class="card noprint"><div class="row"><div><label>Message</label><select id="pk"><option value="new_session">New session</option><option value="slides_out">Slides are out</option><option value="last_day">Last day to register</option><option value="zoom_link">Zoom link for paid delegates</option></select></div>
    <div><label>Audience</label><select id="ps">${Object.entries(SEGMENTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}<option value="paid_live">Paid delegates attending live (Zoom link only)</option></select></div>
    <div><label>&nbsp;</label><label style="margin:0"><input type="checkbox" id="pr"> Payment reminder wording</label></div></div>
    <div class="row" style="margin-top:12px"><button id="dlPng">Download WhatsApp flyer (PNG)</button><button class="alt" id="cpWa">Copy WhatsApp caption</button><button class="alt" id="cpHtml">Copy email HTML</button><button class="alt" id="dlHtml">Download email HTML</button><button class="alt" id="dlMM">Download mail merge Excel</button></div>
    <p class="err" id="zw"></p><p class="muted">Paste the email HTML into the Mailmeteor template (source view) and send from vishnu@pathonotes.in. Subject line is shown below.</p></div>
  <div class="grid c2"><div><h3>WhatsApp flyer</h3><div id="fwrap" style="width:432px;height:540px;overflow:hidden;border:1px solid #d9dee8"><div id="fscale" style="transform:scale(.4);transform-origin:top left;width:1080px"></div></div><h3>WhatsApp caption</h3><textarea id="wa" rows="10" readonly></textarea></div>
  <div><h3>Email</h3><p><b>Subject:</b> <span id="subj"></span></p><div id="ep" style="border:1px solid #d9dee8;padding:8px;background:#fff"></div></div></div>`;
  const cur = () => ({ k: $("#pk").value, rem: $("#pr").checked && $("#pk").value === "last_day" });
  const render = () => { const { k, rem } = cur();
    if (k === "zoom_link") $("#ps").value = "paid_live"; else if ($("#ps").value === "paid_live") $("#ps").value = "all_not_registered";
    $("#dlPng").disabled = k === "zoom_link"; $("#zw").textContent = k === "zoom_link" ? (SES.zoom_url ? "This message contains the Zoom link. There is no flyer for it, because flyers are public. Send it only to the paid delegates audience." : "No Zoom link is saved for this session yet. Add it in the Session tab first.") : ""; $("#fscale").innerHTML = flyerHTML(k, rem); $("#wa").value = waText(k, rem); $("#ep").innerHTML = emailHTML(k, rem); $("#subj").textContent = copyOf(k, rem).subject; };
  ["pk", "ps", "pr"].forEach(i => $("#" + i).onchange = render); render();
  $$("[data-use]").forEach(b => b.onclick = () => { const [k, s, r] = b.dataset.use.split(":"); $("#pk").value = k; $("#ps").value = s; $("#pr").checked = r === "1"; render(); });
  const n = () => $("#ps").value === "paid_live" ? reg.paidLive.length : segmentOf(contacts, $("#ps").value, reg).length;
  $("#dlPng").onclick = async () => {
    const host = document.createElement("div"); host.style.cssText = "position:fixed;left:-9999px;top:0"; host.innerHTML = flyerHTML(cur().k, cur().rem); document.body.appendChild(host);
    await Promise.all([...host.querySelectorAll("img")].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    const cv = await html2canvas(host.firstElementChild, { scale: 1, useCORS: true }); host.remove();
    cv.toBlob(async b => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `flyer_${SES.code}_${cur().k}.png`; a.click(); await logPromo(cur().k, "whatsapp_html", $("#ps").value, n()); }, "image/png");
  };
  $("#cpWa").onclick = async () => { await navigator.clipboard.writeText($("#wa").value); toast("Caption copied"); };
  $("#cpHtml").onclick = async () => { await navigator.clipboard.writeText(emailHTML(cur().k, cur().rem)); toast("Email HTML copied"); await logPromo(cur().k, "email_html", $("#ps").value, n()); };
  $("#dlHtml").onclick = () => download(`email_${SES.code}_${cur().k}.html`, `<!doctype html><meta charset="utf-8"><body>${emailHTML(cur().k, cur().rem)}</body>`, "text/html");
  $("#dlMM").onclick = async () => {
    if ($("#ps").value === "paid_live") {
      if (!reg.paidLive.length) return toast("No paid live delegates yet", true);
      const rows = reg.paidLive.map(d => ({ email: d.email, firstname: (d.full_name || "").replace(/^(dr\.?|prof\.?)\s+/i, "").split(" ")[0], fullname: d.full_name, session_title: SES.title, session_code: SES.code }));
      xlsxDownload(`mailmerge_${SES.code}_paid_live.xlsx`, rows, ["email", "firstname", "fullname", "session_title", "session_code"]); return logPromo(cur().k, "mailmerge_csv", "paid_live", rows.length);
    }
    const list = segmentOf(contacts, $("#ps").value, reg); if (!list.length) return toast("Nobody in this audience", true); xlsxDownload(`mailmerge_${SES.code}_${$("#ps").value}.xlsx`, mergeRows(list), MERGE_COLS); await logPromo(cur().k, "mailmerge_csv", $("#ps").value, list.length); };
};

// ------------------------------------------------------------------ Logs
TABS.logs = async el => {
  const [{ data: em }, { data: pr }, { data: au }] = await Promise.all([
    sb.from("email_log").select("*").eq("session_id", SES.id).order("created_at", { ascending: false }).limit(200),
    sb.from("promo_log").select("*").eq("session_id", SES.id).order("created_at", { ascending: false }).limit(100),
    sb.from("audit_log").select("*").order("at", { ascending: false }).limit(200)
  ]);
  const failed = em.filter(e => e.status !== "sent").length;
  el.innerHTML = `<div class="card"><h3>Emails sent by the site ${failed ? `<span class="pill bad">${failed} failed</span>` : ""}</h3><div class="tablewrap"><table><tr><th>When</th><th>To</th><th>Template</th><th>Subject</th><th>Status</th></tr>
    ${em.map(e => `<tr><td>${fmt(e.created_at)}</td><td>${esc(e.to_email)}</td><td>${esc(e.template)}</td><td>${esc(e.subject)}</td><td>${e.status === "sent" ? "sent" : `<span class="pill bad">${esc(e.status)}</span> ${esc(e.error)}`}</td></tr>`).join("")}</table></div></div>
    <div class="card"><h3>Promotions prepared</h3><div class="tablewrap"><table><tr><th>When</th><th>Message</th><th>Channel</th><th>Audience</th><th>Recipients</th></tr>
    ${pr.map(p => `<tr><td>${fmt(p.created_at)}</td><td>${esc(p.kind)}</td><td>${esc(p.channel)}</td><td>${esc(p.segment)}</td><td>${p.recipient_count ?? ""}</td></tr>`).join("")}</table></div></div>
    <div class="card"><h3>Audit trail (latest 200 changes)</h3><div class="tablewrap"><table><tr><th>When</th><th>Action</th><th>Table</th><th>Row</th><th>Detail</th></tr>
    ${au.map(a => `<tr><td>${fmt(a.at)}</td><td>${esc(a.action)}</td><td>${esc(a.table_name)}</td><td>${esc(a.row_id)}</td><td><code style="font-size:11px">${esc(JSON.stringify(a.detail || {}).slice(0, 160))}</code></td></tr>`).join("")}</table></div></div>`;
};

// ------------------------------------------------------------------ Notices (banner shown on every page)
TABS.notices = async el => {
  const { data, error } = await sb.from("notices").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  const now = Date.now();
  const state = n => !n.active ? "off" : n.ends_at && new Date(n.ends_at) < now ? "ended" : n.show_from && new Date(n.show_from) > now ? "scheduled" : "showing";
  el.innerHTML = `<div class="hint">A notice appears as a coloured bar at the top of every page, for everyone, between its start and end times. Use <b>maintenance</b> to warn about planned downtime in advance (put the exact window in the message). Web addresses in the message become clickable links, and you can write [label](https://link) for a named link. Notices are public, so do not put the Zoom link or slides link in one: use the Zoom link field in the Session tab, which only paid delegates see. If the database itself cannot be reached, delegates automatically see a "temporarily unavailable" bar even without a notice.</div>
  <div class="card noprint" style="margin-top:12px"><h3>New notice</h3><div class="grid c4">
    <div><label>Type</label><select id="n_k"><option value="maintenance">Maintenance</option><option value="warning">Warning</option><option value="info">Information</option></select></div>
    <div><label>Show from</label><input type="datetime-local" id="n_f" value="${toLocalInput(new Date().toISOString())}"></div>
    <div><label>Hide after</label><input type="datetime-local" id="n_e"></div></div>
    <label>Headline</label><input id="n_t" placeholder="Planned maintenance on 14 December">
    <label>Message (optional)</label><textarea id="n_b" placeholder="The portal will be unavailable from 2:00 AM to 4:00 AM IST. Your data is safe."></textarea>
    <div class="row" style="margin-top:10px"><button id="n_add">Publish notice</button></div></div>
  <div class="tablewrap"><table><tr><th>Status</th><th>Type</th><th>Headline</th><th>Message</th><th>From</th><th>Until</th><th></th></tr>
  ${data.map(n => `<tr><td><span class="pill ${state(n) === "showing" ? "ok" : state(n) === "scheduled" ? "warn" : ""}">${state(n)}</span></td><td>${esc(n.kind)}</td><td>${esc(n.title)}</td><td>${esc(n.body)}</td><td>${fmt(n.show_from)}</td><td>${n.ends_at ? fmt(n.ends_at) : "until removed"}</td>
    <td><button class="small alt" data-tg="${n.id}:${n.active}">${n.active ? "Turn off" : "Turn on"}</button> <button class="small danger" data-dn="${n.id}">Delete</button></td></tr>`).join("") || '<tr><td colspan="7" class="muted">No notices.</td></tr>'}</table></div>`;
  $("#n_add").onclick = async () => {
    const title = $("#n_t").value.trim(); if (!title) return toast("Add a headline", true);
    const { error } = await sb.from("notices").insert({ kind: $("#n_k").value, title, body: $("#n_b").value.trim() || null, show_from: fromLocalInput($("#n_f").value) || new Date().toISOString(), ends_at: fromLocalInput($("#n_e").value) || null });
    error ? fail(error) : (toast("Notice published"), TABS.notices(el));
  };
  $$("[data-tg]").forEach(b => b.onclick = async () => { const [id, a] = b.dataset.tg.split(":"); const { error } = await sb.from("notices").update({ active: a !== "true" }).eq("id", id); error ? fail(error) : TABS.notices(el); });
  $$("[data-dn]").forEach(b => b.onclick = async () => { if (!confirm("Delete this notice?")) return; const { error } = await sb.from("notices").delete().eq("id", b.dataset.dn); error ? fail(error) : TABS.notices(el); });
};
