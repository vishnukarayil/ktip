// Admin: Revenue and expenses, Assessment, Certificates.

// ------------------------------------------------------------------ Revenue and expenses
TABS.finance = async el => {
  const [{ data: regs }, { data: exp }, { data: bud }] = await Promise.all([
    sb.from("registrations").select("paid_amount, payment_status").eq("session_id", SES.id),
    sb.from("expenses").select("*").eq("session_id", SES.id).order("spent_on"),
    sb.from("budgets").select("planned").eq("session_id", SES.id).maybeSingle()
  ]);
  const rev = regs.reduce((a, r) => a + Number(r.paid_amount || 0), 0);
  const refunded = regs.filter(r => r.payment_status === "refunded").length;
  const spent = exp.reduce((a, e) => a + Number(e.amount), 0);
  const net = rev - spent, mshare = Math.round(net * SES.mentor_share_pct) / 100;
  const planned = Number(bud?.planned || 0);
  el.innerHTML = `<div class="grid c4">
    ${[["Revenue (paid)", inr(rev)], ["Expenses", inr(spent)], ["Net profit or loss", inr(net)], [`Mentor share ${SES.mentor_share_pct}%`, inr(mshare)], ["Organiser share", inr(net - mshare)], ["Planned budget", inr(planned)], ["Budget remaining", inr(planned - spent)], ["Refunds recorded", refunded]]
      .map(([l, v]) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`).join("")}</div>
    <div class="row noprint" style="margin:12px 0"><button id="stmt">Open financial statement</button><button class="alt" id="setBud">Set planned budget</button><button class="alt" id="expX">Export expenses CSV</button></div>
    <div class="card noprint"><h3>Add expense</h3><div class="grid c4">
      <div><label>Date</label><input type="date" id="e_d" value="${new Date().toISOString().slice(0, 10)}"></div>
      <div><label>Item</label><input id="e_n"></div><div><label>Amount (INR)</label><input id="e_a" type="number" step="0.01"></div>
      <div><label>Category</label><input id="e_c" list="cats" placeholder="Platform, Certificate..."><datalist id="cats">${[...new Set(exp.map(e => e.category).filter(Boolean))].map(c => `<option>${esc(c)}</option>`).join("")}</datalist></div>
      <div><label>Mode</label><select id="e_m"><option>UPI</option><option>Credit Card</option><option>Cash</option><option>Bank</option></select></div>
      <div><label>Spender</label><input id="e_s" value="Vishnu Rajath"></div>
      <div><label>Recurring</label><select id="e_r"><option>Non Recurring</option><option>Recurring</option><option>Subscription Stopped</option></select></div>
      <div><label>Next bill date</label><input type="date" id="e_nb"></div></div>
      <label>Invoice link or upload</label><div class="row"><input id="e_i" placeholder="Link, or leave blank and upload a file" style="max-width:420px"><input type="file" id="e_f" style="width:auto"></div>
      <label>Remarks</label><input id="e_re"><div class="row" style="margin-top:10px"><button id="e_add">Add expense</button></div></div>
    <div class="tablewrap"><table><tr><th>Date</th><th>Item</th><th>Spender</th><th>Amount</th><th>Mode</th><th>Category</th><th>Invoice</th><th>Recurring</th><th>Next bill</th><th>Remarks</th><th></th></tr>
    ${exp.map(e => `<tr><td>${fmtDate(e.spent_on)}</td><td>${esc(e.name)}</td><td>${esc(e.spender)}</td><td>${inr(e.amount)}</td><td>${esc(e.mode)}</td><td>${esc(e.category)}</td>
      <td>${e.invoice_url ? (e.invoice_url.startsWith("receipts/") ? `<a href="#" data-inv="${esc(e.invoice_url)}">file</a>` : `<a href="${esc(e.invoice_url)}" target="_blank" rel="noopener">link</a>`) : ""}</td><td>${esc(e.recurring)}</td><td>${fmtDate(e.next_bill_date)}</td><td>${esc(e.remarks)}</td>
      <td><button class="small danger" data-del="${e.id}">Delete</button></td></tr>`).join("")}
    <tr><td colspan="3"><b>Total</b></td><td><b>${inr(spent)}</b></td><td colspan="7"></td></tr></table></div>`;
  $("#e_add").onclick = async () => {
    const name = $("#e_n").value.trim(), amount = Number($("#e_a").value);
    if (!name || !amount && amount !== 0) return toast("Item and amount are required", true);
    let inv = $("#e_i").value.trim();
    const f = $("#e_f").files[0];
    if (f) { const path = `${SES.code}/${Date.now()}_${f.name.replace(/[^\w.\-]/g, "_")}`; const up = await sb.storage.from("receipts").upload(path, f); if (up.error) return fail(up.error); inv = "receipts/" + path; }
    const { error } = await sb.from("expenses").insert({ session_id: SES.id, spent_on: $("#e_d").value, name, amount, category: $("#e_c").value || null, mode: $("#e_m").value, spender: $("#e_s").value, recurring: $("#e_r").value, next_bill_date: $("#e_nb").value || null, invoice_url: inv || null, remarks: $("#e_re").value || null, status: "Paid" });
    error ? fail(error) : TABS.finance(el);
  };
  $$("[data-del]").forEach(b => b.onclick = async () => { if (!confirm("Delete this expense?")) return; const { error } = await sb.from("expenses").delete().eq("id", b.dataset.del); error ? fail(error) : TABS.finance(el); });
  $$("[data-inv]").forEach(a => a.onclick = async e => { e.preventDefault(); const { data, error } = await sb.storage.from("receipts").createSignedUrl(a.dataset.inv.replace("receipts/", ""), 300); error ? fail(error) : window.open(data.signedUrl, "_blank"); });
  $("#setBud").onclick = async () => { const v = prompt("Planned budget (INR)", planned); if (v === null) return; const { error } = await sb.from("budgets").upsert({ session_id: SES.id, planned: Number(v) }); error ? fail(error) : TABS.finance(el); };
  $("#expX").onclick = () => download(`expenses_${SES.code}.csv`, toCSV(exp, ["spent_on", "name", "spender", "amount", "mode", "category", "invoice_url", "recurring", "next_bill_date", "remarks"]));
  $("#stmt").onclick = () => openStatement(rev, spent, exp, mshare);
};

function openStatement(rev, spent, exp, mshare) {
  const net = rev - spent, i = n => Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const w = window.open("", "_blank");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Financial Statement ${esc(SES.code)}</title>
  <style>body{font-family:Georgia,serif;max-width:760px;margin:30px auto;color:#111;line-height:1.5}table{width:100%;border-collapse:collapse;margin:8px 0 18px}td,th{border:1px solid #999;padding:6px 8px;text-align:left}th{background:#eee}td.r{text-align:right}h1,h2{margin:.6em 0 .3em}@media print{button{display:none}}</style></head><body>
  <button onclick="print()">Print or save as PDF</button>
  <h1>${esc(K.SITE_NAME)}</h1><p><b>${esc(SES.title)}</b><br><b>Financial Statement</b></p>
  <p>To: ${esc(SES.mentor_name)}<br>From: ${esc(SES.evaluator_name)}<br>Date: ${new Date().toLocaleDateString("en-IN", { dateStyle: "long" })}</p>
  <p>This statement sets out the consolidated income and expenditure for the session, and the resulting proposal for settlement of the ${SES.mentor_share_pct}% share of the net profit or loss.</p>
  <h2>1. Budget Summary</h2><table><tr><td>Total Revenue (Delegate Registrations)</td><td class="r">₹${i(rev)}</td></tr><tr><td>Total Expenditure</td><td class="r">₹${i(spent)}</td></tr><tr><td><b>Net Profit or Loss</b></td><td class="r"><b>₹${i(net)}</b></td></tr></table>
  <h2>2. Expenditure Breakdown</h2><table><tr><th>Date</th><th>Item</th><th>Category</th><th>Amount (₹)</th></tr>${exp.map(e => `<tr><td>${fmtDate(e.spent_on)}</td><td>${esc(e.name)}</td><td>${esc(e.category)}</td><td class="r">${i(e.amount)}</td></tr>`).join("")}<tr><td colspan="3"><b>Total Expenditure</b></td><td class="r"><b>${i(spent)}</b></td></tr></table>
  <h2>3. Proposed Revenue Settlement</h2><table><tr><td>Net P/L</td><td class="r">₹${i(net)}</td></tr><tr><td>${esc(SES.mentor_name)} (${SES.mentor_share_pct}%)</td><td class="r">₹${i(mshare)}</td></tr><tr><td>Remaining share (${100 - SES.mentor_share_pct}%)</td><td class="r">₹${i(net - mshare)}</td></tr></table>
  <p>Supporting invoices and payment records for each line item under Section 2 are available on request.</p><p><br>${esc(SES.evaluator_name)}<br>Co organiser, KTIP</p></body></html>`);
  w.document.close();
}

// ------------------------------------------------------------------ Assessment
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
function suggest(ans, key) {
  const a = norm(ans); if (!a) return 0;
  const opts = [key.answer_key, ...(key.accepted_alternatives || "").split(";")].map(norm).filter(Boolean);
  if (opts.includes(a)) return 1;
  if (opts.some(o => a.includes(o) || (a.length > 3 && o.includes(a)))) return 1;
  return 0;
}
let ASSESS = null;
TABS.assessment = async el => {
  const [{ data: cases }, { data: regs }] = await Promise.all([
    sb.from("session_cases").select("*, case_keys(*)").eq("session_id", SES.id).order("slide_no"),
    sb.from("registrations").select("*, profiles(full_name,email)").eq("session_id", SES.id).eq("eqa_participant", true).order("submitted_at")
  ]);
  const ids = regs.map(r => r.id);
  const [{ data: answers }, { data: scores }] = ids.length ? await Promise.all([sb.from("answers").select("*").in("registration_id", ids), sb.from("scores").select("*").in("registration_id", ids)]) : [{ data: [] }, { data: [] }];
  ASSESS = { cases, regs, answers, scores };
  const keyOf = c => Array.isArray(c.case_keys) ? c.case_keys[0] : c.case_keys;
  const scored = new Set(scores.map(s => s.registration_id));
  const paidNot = (await sb.from("registrations").select("id", { count: "exact", head: true }).eq("session_id", SES.id).eq("status", "registered").in("payment_status", ["paid", "waived"]).is("submitted_at", null)).count;

  // per slide analysis and consensus
  const per = cases.map(c => { const k = keyOf(c); const aa = answers.filter(a => a.slide_no === c.slide_no && a.diagnosis?.trim());
    const tally = {}; aa.forEach(a => { const n = norm(a.diagnosis); if (n) tally[n] = (tally[n] || 0) + 1; });
    const top = Object.entries(tally).sort((x, y) => y[1] - x[1]).slice(0, 3);
    const sc = scores.filter(s => s.slide_no === c.slide_no); const right = sc.filter(s => Number(s.score) >= Number(s.max_score)).length;
    return { c, k, n: aa.length, top, pct: sc.length ? Math.round(100 * right / sc.length) : null }; });

  el.innerHTML = `<div class="grid c4"><div class="kpi"><b>${regs.length}</b><span>Submitted answers</span></div><div class="kpi"><b>${scored.size}</b><span>Assessed</span></div><div class="kpi"><b>${regs.length - scored.size}</b><span>Left to assess</span></div><div class="kpi"><b>${paidNot || 0}</b><span>Paid, not submitted</span></div></div>
    ${cases.some(c => !keyOf(c)) ? '<div class="hint" style="margin:10px 0">Some cases have no answer key yet. Add them under Session and cases.</div>' : ""}
    <div class="row noprint" style="margin:12px 0"><select id="who" style="max-width:340px">${regs.map(r => `<option value="${r.id}">${scored.has(r.id) ? "✓ " : ""}${esc(r.profiles.full_name)}</option>`).join("")}</select>
      <button class="small alt" id="nextU">Next not assessed</button><button class="small" id="autoAll">Auto suggest scores for everyone</button><button class="small alt" id="consensus">Write consensus into case keys</button>
      <button class="small alt" id="expSc">Export scores CSV</button></div>
    <div id="one"></div>
    <div class="card"><h3>Session analysis</h3><div class="tablewrap"><table><tr><th>Slide</th><th>Key</th><th>Answered</th><th>Concordance</th><th>Most common answers</th></tr>
    ${per.map(p => `<tr><td>${p.c.slide_no}</td><td>${esc(p.k?.answer_key)}</td><td>${p.n}</td><td>${p.pct == null ? "" : p.pct + "%"}</td><td>${p.top.map(([d, n]) => esc(d) + " (" + n + ")").join("<br>")}</td></tr>`).join("")}</table></div></div>`;
  const show = id => showDelegate(id, el, keyOf);
  $("#who").onchange = () => show($("#who").value);
  $("#nextU").onclick = () => { const n = regs.find(r => !scored.has(r.id)); if (n) { $("#who").value = n.id; show(n.id); } else toast("Everyone is assessed"); };
  $("#autoAll").onclick = async () => {
    if (!confirm("Create suggested scores for delegates who have none yet? You can still edit each one.")) return;
    const rows = []; regs.filter(r => !scored.has(r.id)).forEach(r => cases.forEach(c => { const k = keyOf(c); if (!k) return; const a = answers.find(x => x.registration_id === r.id && x.slide_no === c.slide_no); rows.push({ registration_id: r.id, slide_no: c.slide_no, score: suggest(a?.diagnosis, k), max_score: 1 }); }));
    if (rows.length) { const { error } = await sb.from("scores").upsert(rows); if (error) return fail(error); }
    toast("Suggested scores saved. Review each delegate."); TABS.assessment(el);
  };
  $("#consensus").onclick = async () => {
    const up = per.filter(p => p.k && p.top[0]).map(p => ({ session_id: SES.id, slide_no: p.c.slide_no, answer_key: p.k.answer_key, consensus: p.top[0][0] }));
    const { error } = await sb.from("case_keys").upsert(up); error ? fail(error) : toast("Consensus saved");
  };
  $("#expSc").onclick = () => download(`scores_${SES.code}.csv`, toCSV(regs.map(r => { const mine = scores.filter(s => s.registration_id === r.id); const o = { name: r.profiles.full_name, email: r.profiles.email, total: mine.reduce((a, s) => a + Number(s.score), 0), max: mine.reduce((a, s) => a + Number(s.max_score), 0) }; cases.forEach(c => o["slide_" + c.slide_no] = mine.find(s => s.slide_no === c.slide_no)?.score ?? ""); return o; }), ["name", "email", "total", "max", ...cases.map(c => "slide_" + c.slide_no)]));
  if (regs.length) show(regs[0].id); else $("#one").innerHTML = '<p class="muted">No submitted answers yet.</p>';
};
function showDelegate(id, el, keyOf) {
  const { cases, regs, answers, scores } = ASSESS; const r = regs.find(x => x.id === id);
  $("#one").innerHTML = `<div class="card"><h3>${esc(r.profiles.full_name)} <span class="muted">submitted ${fmt(r.submitted_at)}</span></h3>
    <div class="tablewrap"><table><tr><th>Slide</th><th>History</th><th>Their description</th><th>Their diagnosis</th><th>Key</th><th>Score</th><th>Comment</th></tr>
    ${cases.map(c => { const k = keyOf(c), a = answers.find(x => x.registration_id === id && x.slide_no === c.slide_no), s = scores.find(x => x.registration_id === id && x.slide_no === c.slide_no);
      const sv = s ? s.score : (k ? suggest(a?.diagnosis, k) : 0);
      return `<tr data-slide="${c.slide_no}"><td>${c.slide_no}</td><td>${esc(c.age)} ${esc(c.gender)}<br>${esc(c.history)}</td><td style="min-width:240px">${esc(a?.description)}</td><td><b>${esc(a?.diagnosis)}</b></td><td>${esc(k?.answer_key)}<br><span class="muted">${esc(k?.accepted_alternatives)}</span></td>
      <td><input type="number" step="0.25" min="0" max="1" data-f="score" value="${sv}" style="width:70px">${s ? "" : '<br><span class="muted">suggested</span>'}</td><td><input data-f="comment" value="${esc(s?.comment)}" style="min-width:180px"></td></tr>`; }).join("")}</table></div>
    <div class="row" style="margin-top:10px"><button id="saveSc">Save scores for this delegate</button></div></div>`;
  $("#saveSc").onclick = async () => {
    const rows = $$("#one tr[data-slide]").map(tr => ({ registration_id: id, slide_no: Number(tr.dataset.slide), score: Number(tr.querySelector("[data-f=score]").value || 0), max_score: 1, comment: tr.querySelector("[data-f=comment]").value || null }));
    const { error } = await sb.from("scores").upsert(rows); if (error) return fail(error);
    toast("Scores saved"); TABS.assessment(el);
  };
}

// ------------------------------------------------------------------ Certificates
TABS.certificates = async el => {
  const { data: regs } = await sb.from("registrations").select("*, profiles(full_name,email,address,pin,certificate_name), certificates(*)").eq("session_id", SES.id).eq("status", "registered").in("payment_status", ["paid", "waived"]).order("created_at");
  const { data: scores } = await sb.from("scores").select("registration_id").in("registration_id", regs.map(r => r.id).concat(["00000000-0000-0000-0000-000000000000"]));
  const scored = new Set((scores || []).map(s => s.registration_id));
  const get = (r, k) => r.certificates.find(c => c.kind === k);
  const nPart = regs.filter(r => get(r, "participation")).length, nEqa = regs.filter(r => get(r, "eqa_report")).length;
  el.innerHTML = `<div class="hint"><b>Rule in force:</b> every paid delegate gets a participation certificate. Delegates who submitted answers and have scores also get an EQA report.
    <br>Click <b>Generate certificates</b>: the PDFs are created here in your browser and saved to private storage, and appear on each delegate's dashboard straight away. Then use <b>Email delegates</b> to tell them. Use <b>Preview</b> first to check the design without saving anything.</div>
    <div class="row noprint" style="margin-top:12px"><button id="genC">Generate certificates</button><button class="alt" id="genF">Regenerate all (same IDs)</button><button class="alt" id="pvC">Preview certificate</button><button class="alt" id="pvE">Preview EQA report</button><span class="muted" id="genStatus"></span></div>
    <div class="grid c4" style="margin:12px 0"><div class="kpi"><b>${regs.length}</b><span>Eligible for participation certificate</span></div><div class="kpi"><b>${nPart}</b><span>Participation certificates issued</span></div><div class="kpi"><b>${regs.filter(r => r.eqa_participant && scored.has(r.id)).length}</b><span>Eligible for EQA report</span></div><div class="kpi"><b>${nEqa}</b><span>EQA reports issued</span></div></div>
    <div class="row noprint"><button id="mailC">Email delegates whose certificates are ready</button><button class="alt" id="expE">Export eligible list CSV</button><button class="alt" id="expA">Export address list CSV</button></div>
    <div class="tablewrap" style="margin-top:12px"><table><tr><th>Name on certificate</th><th>Email</th><th>Participation</th><th>EQA report</th><th>Emailed</th><th></th></tr>
    ${regs.map(r => { const p = get(r, "participation"), e = get(r, "eqa_report"); return `<tr><td>${esc(r.profiles.certificate_name || r.profiles.full_name)}</td><td>${esc(r.profiles.email)}</td>
      <td>${p ? `${esc(p.cert_id)} ${p.revoked ? '<span class="pill bad">revoked</span>' : ""}` : '<span class="muted">pending</span>'}</td><td>${e ? esc(e.cert_id) : r.eqa_participant && scored.has(r.id) ? '<span class="muted">pending</span>' : '<span class="muted">n/a</span>'}</td>
      <td>${p?.emailed_at ? fmtDate(p.emailed_at) : ""}</td><td>${[p, e].filter(Boolean).map(c => `<button class="small alt" data-rev="${c.id}:${!c.revoked}">${c.revoked ? "Restore" : "Revoke"} ${c.kind === "eqa_report" ? "report" : "cert"}</button>`).join(" ")}</td></tr>`; }).join("")}</table></div>`;
  $("#genC").onclick = () => generateCertificates(el, false);
  $("#genF").onclick = () => { if (confirm("Recreate every certificate and report with the same IDs? Use this after fixing a name, a score or the design.")) generateCertificates(el, true); };
  $("#pvC").onclick = () => previewCertificate("participation"); $("#pvE").onclick = () => previewCertificate("eqa");
  $("#mailC").onclick = async () => {
    const ids = regs.filter(r => get(r, "participation") && !get(r, "participation").emailed_at).map(r => r.id);
    if (!ids.length) return toast("No new certificates to announce");
    if (!confirm("Email " + ids.length + " delegates that their certificate is ready?")) return;
    const res = await sendMail("certificate_ready", { registration_ids: ids });
    if (res) { await sb.from("certificates").update({ emailed_at: new Date().toISOString() }).in("registration_id", ids); TABS.certificates(el); }
  };
  $("#expE").onclick = () => download(`eligible_${SES.code}.csv`, toCSV(regs.map(r => ({ certificate_name: r.profiles.certificate_name || r.profiles.full_name, email: r.profiles.email, eqa: r.eqa_participant && scored.has(r.id) ? "yes" : "no" })), ["certificate_name", "email", "eqa"]));
  $("#expA").onclick = () => download(`addresses_${SES.code}.csv`, toCSV(regs.map(r => ({ name: r.profiles.certificate_name || r.profiles.full_name, address: r.profiles.address, pin: r.profiles.pin, email: r.profiles.email })), ["name", "address", "pin", "email"]));
  $$("[data-rev]").forEach(b => b.onclick = async () => { const [id, v] = b.dataset.rev.split(":"); const { error } = await sb.from("certificates").update({ revoked: v === "true" }).eq("id", id); error ? fail(error) : TABS.certificates(el); });
};
