// Delegate dashboard: profile, registration, payment status, slides, EQA answers, results, certificates, tickets.
let ME, PROFILE;

(async () => {
  try {
    await renderHeader();
    ME = await requireUser();
    PROFILE = await ensureProfile(ME);
    renderProfile();
    await renderSessions();
  } catch (e) { if (e.message !== "redirect") fail(e); }
})();

async function ensureProfile(user) {
  let { data } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (data) return data;
  const m = user.user_metadata || {};
  const row = {
    id: user.id, email: user.email, full_name: m.full_name || user.email,
    certificate_name: m.certificate_name || m.full_name || "", salutation: m.salutation ?? "Madam",
    phone: m.phone, institution: m.institution, category: m.category || "Consultant",
    designation: m.designation, reg_number: m.reg_number, address: m.address, pin: m.pin,
    referral_source: m.referral_source,
    privacy_consent_at: m.privacy_consent ? new Date().toISOString() : null,
    marketing_consent: !!m.marketing_consent, marketing_consent_at: m.marketing_consent ? new Date().toISOString() : null
  };
  const r = await sb.from("profiles").insert(row).select().single();
  if (r.error) throw r.error;
  return r.data;
}

function renderProfile() {
  const p = PROFILE;
  const missing = !p.privacy_consent_at || !p.address || !p.phone;
  $("#profile").innerHTML = `<div class="card">
    <div class="row"><b>${esc(p.full_name)}</b><span class="muted">${esc(p.email)} · ${esc(p.category || "")} · ${esc(p.institution || "")}</span>
      <button class="small alt" id="editP" style="margin-left:auto">${missing ? "Complete your profile" : "Edit profile"}</button></div>
    <form id="pf" hidden>
      <div class="two"><div><label>Full name</label><input name="full_name" value="${esc(p.full_name)}" required></div>
      <div><label>Name for certificate (without Dr.)</label><input name="certificate_name" value="${esc(p.certificate_name)}" required></div></div>
      <div class="two"><div><label>Mobile</label><input name="phone" value="${esc(p.phone)}" required></div>
      <div><label>Institution or city</label><input name="institution" value="${esc(p.institution)}"></div></div>
      <div class="two"><div><label>Category</label><select name="category">${["Consultant", "PG", "Other"].map(c => `<option ${c === p.category ? "selected" : ""}>${c}</option>`).join("")}</select></div>
      <div><label>Designation</label><input name="designation" value="${esc(p.designation)}"></div></div>
      <label>Postal address</label><textarea name="address" required>${esc(p.address)}</textarea>
      <div class="two"><div><label>PIN code</label><input name="pin" value="${esc(p.pin)}" required></div>
      <div><label>Registration number (optional)</label><input name="reg_number" value="${esc(p.reg_number)}"></div></div>
      <label class="check"><input type="checkbox" name="privacy" ${p.privacy_consent_at ? "checked" : ""} required> <span>I accept the <a href="privacy.html" target="_blank">privacy notice</a>.</span></label>
      <label class="check"><input type="checkbox" name="marketing" ${p.marketing_consent ? "checked" : ""}> <span>Email me about future sessions.</span></label>
      <div class="row" style="margin-top:10px"><button>Save</button><button type="button" class="alt danger" id="delMe" style="margin-left:auto">Delete my account</button></div>
    </form></div>`;
  if (missing) $("#pf").hidden = false;
  $("#editP").onclick = () => $("#pf").hidden = !$("#pf").hidden;
  $("#delMe").onclick = async () => {
    if (prompt("This permanently deletes your account and personal details. If you have paid for a session, your name stays in the organiser's payment records, with all other details removed. Type DELETE to confirm.") !== "DELETE") return;
    const { data, error } = await sb.functions.invoke("delete-account", { body: {} });
    if (error || data?.error) return fail(error || new Error(data.error));
    await sb.auth.signOut(); location.href = "index.html";
  };
  $("#pf").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const upd = Object.fromEntries(["full_name", "certificate_name", "phone", "institution", "category", "designation", "address", "pin", "reg_number"].map(k => [k, (f.get(k) || "").trim()]));
    upd.certificate_name = upd.certificate_name.replace(/^dr\.?\s*/i, "");
    if (!PROFILE.privacy_consent_at && f.get("privacy")) upd.privacy_consent_at = new Date().toISOString();
    const mk = !!f.get("marketing");
    if (mk !== !!PROFILE.marketing_consent) { upd.marketing_consent = mk; upd.marketing_consent_at = mk ? new Date().toISOString() : null; }
    const { data, error } = await sb.from("profiles").update(upd).eq("id", ME.id).select().single();
    if (error) return fail(error);
    PROFILE = data; toast("Profile saved"); renderProfile(); renderSessions();
  };
}

async function renderSessions() {
  const [{ data: sess, error: e1 }, { data: regs, error: e2 }] = await Promise.all([
    sb.from("public_sessions").select("*").order("live_at", { ascending: false }),
    sb.from("registrations").select("*").eq("user_id", ME.id)
  ]);
  if (e1 || e2) return fail(e1 || e2);
  const byId = Object.fromEntries(sess.map(s => [s.id, s]));
  const mine = regs.filter(r => byId[r.session_id]);
  const myIds = new Set(mine.map(r => r.session_id));
  const now = new Date();
  const openOnes = sess.filter(s => s.status === "open" && !myIds.has(s.id) && (!s.registration_closes || new Date(s.registration_closes) > now));
  const target = new URLSearchParams(location.search).get("session");

  let html = "";
  if (openOnes.length) {
    html += "<h2>Open for registration</h2>" + openOnes.map(s => `<div class="card" id="open-${s.id}" ${s.id === target ? 'style="border-color:#1f2e4a;border-width:2px"' : ""}>
      <b>${esc(s.title)}</b> ${s.subtitle ? `<span class="muted">${esc(s.subtitle)}</span>` : ""}
      <p class="muted">${s.live_at ? "Live discussion " + fmt(s.live_at) + ". " : ""}Fee: ${inr(PROFILE.category === "PG" ? s.fee_pg : s.fee_consultant)}${s.early_bird_until && new Date(s.early_bird_until) > now && s.early_bird_pct > 0 ? ` (early bird ${s.early_bird_pct}% off applies automatically until ${fmt(s.early_bird_until)})` : ""}</p>
      ${Number(s.fee_recording) > 0 ? `<label>Registration type</label><select id="rt-${s.id}"><option value="live">Live and slides</option><option value="recording">Recording and slides only</option></select>` : ""}
      <div class="row" style="margin-top:10px"><button data-reg="${s.id}" ${PROFILE.privacy_consent_at ? "" : "disabled"}>Register</button>
      ${PROFILE.privacy_consent_at ? "" : '<span class="err">Accept the privacy notice in your profile first.</span>'}</div></div>`).join("");
  }
  html += "<h2>My sessions</h2>" + (mine.length ? mine.map(r => `<div class="card" id="reg-${r.id}"><p class="muted">Loading ${esc(byId[r.session_id].title)}...</p></div>`).join("") : '<p class="muted">You have not registered for a session yet.</p>');
  $("#sessions").innerHTML = html;

  $$("[data-reg]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    const rt = $("#rt-" + b.dataset.reg)?.value || "live";
    const { data, error } = await sb.rpc("register_for_session", { p_session: b.dataset.reg, p_reg_type: rt });
    if (error) { b.disabled = false; return fail(error); }
    toast(data.status === "waitlist" ? "You are on the waitlist" : "Registered. See the payment instructions below.");
    sendMail("registration_received", { registration_id: data.id });
    renderSessions();
  });
  for (const r of mine) renderReg(r, byId[r.session_id]);
}

const refMsg = ref => ref ? `<div style="margin-top:10px;padding:10px 12px;background:#e9f6ee;border:1px solid #b7dfc2;border-radius:6px">&#10003; <b>Thank you. We have received your payment reference</b> (${esc(ref)}). We will confirm your payment within about three days and email you as soon as it is done. If you made a mistake, change the reference above and save it again.</div>` : "";

async function renderReg(r, s) {
  const el = $("#reg-" + r.id);
  const paid = ["paid", "waived"].includes(r.payment_status);
  const released = !s.slides_release_at || new Date(s.slides_release_at) <= new Date();
  const wantsLive = r.reg_type !== "recording" && r.status === "registered";
  const [{ data: pay }, { data: slides }, { data: live }] = await Promise.all([
    sb.rpc("session_payment_info", { p_session: s.id }),
    paid ? sb.rpc("my_slides_url", { p_session: s.id }) : Promise.resolve({ data: null }),
    paid && wantsLive ? sb.rpc("my_live_info", { p_session: s.id }) : Promise.resolve({ data: null })
  ]);
  const li = Array.isArray(live) ? live[0] : live;
  const liveBlock = !wantsLive || !s.live_at ? "" : `<div class="live"><b>Live discussion</b> · ${fmt(s.live_at)}<br>${
    !paid ? '<span class="muted">The joining link appears here once your payment is confirmed.</span>'
    : li?.zoom_url ? `<a class="btn" href="${esc(li.zoom_url)}" target="_blank" rel="noopener">Join on Zoom</a>${li.zoom_details ? `<div class="muted" style="margin-top:6px;white-space:pre-line">${linkify(li.zoom_details)}</div>` : ""}`
    : li?.visible_from ? `<span class="muted">The Zoom link will appear here on ${fmt(li.visible_from)}.</span>`
    : '<span class="muted">The Zoom link will be shared here before the session.</span>'}</div>`;
  el.innerHTML = `
    <div class="row"><h3 style="margin:0">${esc(s.title)}</h3>
      <span class="pill ${r.status === "registered" ? "ok" : r.status === "waitlist" ? "warn" : "bad"}">${esc(r.status)}</span> ${payPill(r.payment_status)}</div>
    <p class="muted">${s.live_at ? "Live discussion: " + fmt(s.live_at) + " · " : ""}Amount: <b>${inr(r.amount_due)}</b>${r.discount_label ? " (" + esc(r.discount_label) + ")" : ""}</p>
    ${r.status === "waitlist" ? '<div class="hint">The session is full. We will contact you if a place opens.</div>' : ""}
    ${r.status === "registered" && r.payment_status === "pending" ? `<div class="hint"><b>How to pay</b><br>${esc(pay || "Payment instructions will be shared by email.").replace(/\n/g, "<br>")}
      <p style="margin:8px 0 4px">After paying, enter your payment reference (UTR or transaction ID). Payment status is updated every three days.</p>
      <div class="row"><input id="utr-${r.id}" placeholder="Payment reference" value="${esc(r.delegate_payment_ref)}" style="max-width:320px"><button class="small" data-utr="${r.id}">Save reference</button></div><div id="utrmsg-${r.id}">${refMsg(r.delegate_payment_ref)}</div></div>` : ""}
    ${["registered", "waitlist"].includes(r.status) && r.payment_status === "pending" ? `<p><button class="small alt" data-cancel="${r.id}">Cancel my registration</button> <span class="muted">You can cancel any time before paying.</span></p>` : ""}
    ${r.status === "cancelled" && r.payment_status === "pending" && s.status === "open" && (!s.registration_closes || new Date(s.registration_closes) > new Date()) ? `<p><button class="small" data-rereg="${r.id}">Register again</button> <span class="muted">You cancelled this registration.</span></p>` : ""}
    ${paid ? `<p class="muted" style="font-size:.9em">Need to cancel or ask for a refund? Please write to <a href="mailto:${esc(K.CONTACT_EMAIL)}">${esc(K.CONTACT_EMAIL)}</a> from your registered email address, with your payment reference.</p>` : ""}
    ${liveBlock}
    <h3>Slides</h3><div id="sl-${r.id}">${
      !paid ? '<p class="muted">Slides unlock once your payment is confirmed.</p>'
      : !released ? `<p class="muted">Slides will be released on ${fmt(s.slides_release_at)}. You will get an email.</p>`
      : slides ? `<p><a class="btn" href="${esc(slides)}" target="_blank" rel="noopener">Open digital slides</a></p>` : '<p class="muted">The slide link is not available yet.</p>'}</div>
    <div id="an-${r.id}"></div><div id="rs-${r.id}"></div><div id="tk-${r.id}"></div>`;
  $$("[data-utr]", el).forEach(b => b.onclick = async () => {
    const v = $("#utr-" + r.id).value.trim();
    if (!v) return toast("Please type your payment reference first", true);
    b.disabled = true;
    const { error } = await sb.from("registrations").update({ delegate_payment_ref: v }).eq("id", r.id);
    b.disabled = false;
    if (error) return fail(error);
    r.delegate_payment_ref = v;
    $("#utrmsg-" + r.id).innerHTML = refMsg(v);
    toast("Payment reference saved. Thank you.");
  });
  $$("[data-cancel]", el).forEach(b => b.onclick = async () => {
    if (!confirm(`Cancel your registration for ${s.title}? You can register again later while registration is open.`)) return;
    b.disabled = true;
    const { error } = await sb.from("registrations").update({ status: "cancelled" }).eq("id", r.id);
    if (error) { b.disabled = false; return fail(error); }
    toast("Your registration has been cancelled.");
    renderSessions();
  });
  $$("[data-rereg]", el).forEach(b => b.onclick = async () => {
    b.disabled = true;
    const { data, error } = await sb.rpc("register_for_session", { p_session: s.id, p_reg_type: r.reg_type || "live" });
    if (error) { b.disabled = false; return fail(error); }
    toast(data.status === "waitlist" ? "You are on the waitlist" : "Registered again. See the payment instructions below.");
    sendMail("registration_received", { registration_id: data.id });
    renderSessions();
  });
  if (paid && released && r.status === "registered") renderAnswers(r, s);
  renderResults(r, s);
  renderTickets(r, s);
}

async function renderAnswers(r, s) {
  const box = $("#an-" + r.id);
  const [{ data: cases }, { data: ans }] = await Promise.all([
    sb.from("session_cases").select("*").eq("session_id", s.id).order("slide_no"),
    sb.from("answers").select("*").eq("registration_id", r.id)
  ]);
  if (!cases?.length) { box.innerHTML = ""; return; }
  const a = Object.fromEntries((ans || []).map(x => [x.slide_no, x]));
  const closedByDate = s.answers_deadline && new Date(s.answers_deadline) < new Date();
  const locked = !!r.submitted_at || closedByDate;
  box.innerHTML = `<h3>Your EQA answers</h3>
    <p class="muted">${r.submitted_at ? "Submitted on " + fmt(r.submitted_at) + ". Answers are locked." : closedByDate ? "The deadline has passed." : "Deadline: " + (s.answers_deadline ? fmt(s.answers_deadline) : "not set") + ". Your work saves automatically. Submit when you are done, after which answers cannot be changed."}</p>
    ${cases.map(c => `<div class="card case"><b>Slide ${c.slide_no}</b> <span class="muted">${esc(c.age)} ${esc(c.gender)} · ${esc(c.history)}</span>
      <label>Description</label><textarea data-s="${c.slide_no}" data-f="description" ${locked ? "disabled" : ""}>${esc(a[c.slide_no]?.description)}</textarea>
      <label>Diagnosis</label><input data-s="${c.slide_no}" data-f="diagnosis" value="${esc(a[c.slide_no]?.diagnosis)}" ${locked ? "disabled" : ""}></div>`).join("")}
    ${locked ? "" : `<div class="row"><span id="sv-${r.id}" class="muted">All changes saved</span><button id="sub-${r.id}" style="margin-left:auto">Submit final answers</button></div>`}`;
  if (locked) return;
  const save = async slide => {
    const row = { registration_id: r.id, slide_no: slide, updated_at: new Date().toISOString() };
    $$(`[data-s="${slide}"]`, box).forEach(i => row[i.dataset.f] = i.value);
    $("#sv-" + r.id).textContent = "Saving...";
    const { error } = await sb.from("answers").upsert(row);
    $("#sv-" + r.id).textContent = error ? "Not saved: " + error.message : "All changes saved";
  };
  const deb = {};
  $$("[data-s]", box).forEach(i => i.addEventListener("input", () => { const k = i.dataset.s; deb[k] ||= debounce(save, 800); deb[k](Number(k)); }));
  $("#sub-" + r.id).onclick = async () => {
    const filled = new Set($$("[data-f=diagnosis]", box).filter(i => i.value.trim()).map(i => i.dataset.s)).size;
    if (!confirm(`You have entered a diagnosis for ${filled} of ${cases.length} slides. Submit now? You cannot change answers afterwards.`)) return;
    for (const c of cases) await save(c.slide_no);
    const { error } = await sb.rpc("submit_answers", { p_registration: r.id });
    if (error) return fail(error);
    toast("Answers submitted"); const { data } = await sb.from("registrations").select("*").eq("id", r.id).single(); renderReg(data, s);
  };
}

async function renderResults(r, s) {
  const box = $("#rs-" + r.id);
  const { data: certs } = await sb.from("certificates").select("*").eq("registration_id", r.id);
  let html = "";
  if (s.results_released && r.eqa_participant) {
    const { data: sc } = await sb.from("scores").select("*").eq("registration_id", r.id).order("slide_no");
    if (sc?.length) {
      const tot = sc.reduce((a, x) => a + Number(x.score), 0), max = sc.reduce((a, x) => a + Number(x.max_score), 0);
      html += `<h3>Your assessment</h3><p><b>${tot} of ${max}</b></p><div class="tablewrap"><table><tr><th>Slide</th><th>Score</th><th>Comment</th></tr>${sc.map(x => `<tr><td>${x.slide_no}</td><td>${x.score} / ${x.max_score}</td><td>${esc(x.comment)}</td></tr>`).join("")}</table></div>`;
    }
  }
  if (certs?.length) {
    html += `<h3>Certificates and reports</h3>` + certs.map(c => `<p><button class="small" data-cert="${esc(c.storage_path)}">${c.kind === "eqa_report" ? "Download EQA report" : "Download participation certificate"}</button> <span class="muted">${esc(c.cert_id)}</span></p>`).join("");
  } else if (r.payment_status !== "pending") {
    html += `<p class="muted">Your certificate will appear here after the session.</p>`;
  }
  box.innerHTML = html;
  $$("[data-cert]", box).forEach(b => b.onclick = async () => {
    const { data, error } = await sb.storage.from("certificates").createSignedUrl(b.dataset.cert, 300);
    error ? fail(error) : window.open(data.signedUrl, "_blank");
  });
}

async function renderTickets(r, s) {
  const box = $("#tk-" + r.id);
  const { data: tickets } = await sb.from("tickets").select("*, ticket_messages(*)").eq("session_id", s.id).eq("user_id", ME.id).order("created_at", { ascending: false });
  box.innerHTML = `<h3>Support</h3>
    ${(tickets || []).map(t => `<div class="card"><div class="row"><b>${esc(t.subject)}</b> <span class="pill ${t.status === "closed" ? "" : "warn"}">${esc(t.status)}</span></div>
      ${t.ticket_messages.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(m => `<p style="margin:6px 0"><span class="muted">${m.sender === "admin" ? "Organiser" : "You"}, ${fmt(m.created_at)}</span><br>${esc(m.body).replace(/\n/g, "<br>")}</p>`).join("")}
      ${t.status !== "closed" ? `<div class="row"><input data-reply="${t.id}" placeholder="Reply"><button class="small" data-send="${t.id}">Send</button></div>` : ""}</div>`).join("")}
    <details><summary>Ask a question or report a problem</summary>
      <label>Subject</label><input id="ts-${r.id}"><label>Message</label><textarea id="tb-${r.id}"></textarea>
      <div class="row" style="margin-top:8px"><button class="small" id="tn-${r.id}">Send to organiser</button></div></details>`;
  $("#tn-" + r.id).onclick = async () => {
    const subject = $("#ts-" + r.id).value.trim(), body = $("#tb-" + r.id).value.trim();
    if (!subject || !body) return toast("Add a subject and a message", true);
    const { data: t, error } = await sb.from("tickets").insert({ session_id: s.id, user_id: ME.id, subject }).select().single();
    if (error) return fail(error);
    const m = await sb.from("ticket_messages").insert({ ticket_id: t.id, sender: "delegate", body });
    if (m.error) return fail(m.error);
    sendMail("ticket_opened", { ticket_id: t.id });
    toast("Sent. We will reply by email and here."); renderTickets(r, s);
  };
  $$("[data-send]", box).forEach(b => b.onclick = async () => {
    const body = $(`[data-reply="${b.dataset.send}"]`).value.trim(); if (!body) return;
    const { error } = await sb.from("ticket_messages").insert({ ticket_id: b.dataset.send, sender: "delegate", body });
    if (error) return fail(error);
    await sb.from("tickets").update({ status: "open", updated_at: new Date().toISOString() }).eq("id", b.dataset.send);
    sendMail("ticket_opened", { ticket_id: b.dataset.send }); renderTickets(r, s);
  });
}
