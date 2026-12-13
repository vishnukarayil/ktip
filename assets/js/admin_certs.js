// Certificate and EQA report PDFs, generated in the browser with jsPDF and uploaded to private storage.
// Optional design files (any missing file falls back to a plain serif font or no signature):
//   assets/certificates/fonts/Cinzel-Regular.ttf, Cinzel-Bold.ttf, EBGaramond-Regular.ttf, EBGaramond-Italic.ttf
//   assets/certificates/signatures/mentor.png (or krishna.png), organizer.png (or vishnu.png)   (transparent PNG)
// Fonts must be static (not variable) TTF files.

const NAVY = [31, 46, 74], SILVER = [142, 154, 176], INK = [28, 36, 51], SOFT = [238, 241, 246];
const FONT_FILES = { head: "Cinzel-Regular.ttf", headb: "Cinzel-Bold.ttf", body: "EBGaramond-Regular.ttf", ital: "EBGaramond-Italic.ttf" };
const FONT_FALLBACK = { head: ["times", "normal"], headb: ["times", "bold"], body: ["times", "normal"], ital: ["times", "italic"] };
let CERT_ASSETS = null;

function b64(buf) { const u = new Uint8Array(buf); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function blobToDataUrl(b) { return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); }); }
async function loadCertAssets() {
  if (CERT_ASSETS) return CERT_ASSETS;
  const root = "../assets/certificates/", out = { fonts: {}, sigs: {} };
  for (const [k, file] of Object.entries(FONT_FILES)) {
    try { const r = await fetch(root + "fonts/" + file); if (r.ok && /font|octet/i.test(r.headers.get("content-type") || "octet")) out.fonts[k] = b64(await r.arrayBuffer()); } catch (e) { /* use fallback */ }
  }
  const SIGS = { mentor: ["mentor.png", "krishna.png"], organizer: ["organizer.png", "vishnu.png"] };
  for (const [k, names] of Object.entries(SIGS)) for (const n of names) {
    if (out.sigs[k]) break;
    try { const r = await fetch(root + "signatures/" + n); if (r.ok && (r.headers.get("content-type") || "").includes("image")) out.sigs[k] = await blobToDataUrl(await r.blob()); } catch (e) { /* none */ }
  }
  return CERT_ASSETS = out;
}
function newDoc(A, orientation) {
  const doc = new window.jspdf.jsPDF({ orientation, unit: "pt", format: "a4" });
  doc._A = A;
  for (const [k, b] of Object.entries(A.fonts)) { doc.addFileToVFS(FONT_FILES[k], b); doc.addFont(FONT_FILES[k], "KT" + k, "normal"); }
  return doc;
}
function setF(doc, k, size, color) {
  const [fam, style] = doc._A.fonts[k] ? ["KT" + k, "normal"] : FONT_FALLBACK[k];
  doc.setFont(fam, style); doc.setFontSize(size); if (color) doc.setTextColor(...color);
}
function fitSize(doc, k, text, size, maxw) { setF(doc, k, size); while (doc.getTextWidth(text) > maxw && size > 12) { size--; doc.setFontSize(size); } return size; }
const clip = (t, n) => { t = String(t || ""); return t.length > n ? t.slice(0, n - 1) + "..." : t; };
const issuedDate = () => new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
const verifyHost = () => K.SITE_URL.replace(/^https?:\/\//, "");

function participationPdf(A, s, name, certId) {
  const doc = newDoc(A, "landscape"), w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight(), C = (t, y) => doc.text(t, w / 2, y, { align: "center" });
  doc.setDrawColor(...NAVY); doc.setLineWidth(3); doc.rect(22, 22, w - 44, h - 44);
  doc.setDrawColor(...SILVER); doc.setLineWidth(1); doc.rect(30, 30, w - 60, h - 60);
  doc.setFillColor(...NAVY); [[30, 30], [w - 30, 30], [30, h - 30], [w - 30, h - 30]].forEach(([x, y]) => doc.circle(x, y, 4, "F"));
  setF(doc, "head", 15, SILVER); C("KRISHNA'S TUTORIALS IN PATHOLOGY", 86);
  setF(doc, "headb", 30, NAVY); C("CERTIFICATE OF PARTICIPATION", 128);
  doc.setDrawColor(...SILVER); doc.line(w / 2 - 110, 142, w / 2 + 110, 142);
  setF(doc, "ital", 16, INK); C("This is to certify that", 180);
  const sz = fitSize(doc, "headb", name, 34, w - 160); setF(doc, "headb", sz, NAVY); C(name, 228);
  doc.line(120, 240, w - 120, 240);
  setF(doc, "ital", 16, INK); C("has participated in", 272);
  const sz2 = fitSize(doc, "head", s.title, 22, w - 160); setF(doc, "head", sz2, INK); C(s.title, 306);
  let sub = `${s.case_count} ${s.case_type} cases with expert discussion`; if (s.cpd_points) sub += `     CPD ${s.cpd_points} points`;
  setF(doc, "body", 14, INK); C(sub, 332);
  const sig = (img, x, name, role) => {
    const y = h - 118;
    if (img) { try { const p = doc.getImageProperties(img), sc = Math.min(150 / p.width, 52 / p.height), iw = p.width * sc, ih = p.height * sc; doc.addImage(img, "PNG", x - iw / 2, y - ih - 4, iw, ih); } catch (e) { /* skip */ } }
    doc.setDrawColor(...SILVER); doc.line(x - 90, y, x + 90, y);
    setF(doc, "headb", 11, NAVY); doc.text(name || "", x, y + 16, { align: "center" });
    setF(doc, "ital", 11, INK); doc.text(role || "", x, y + 30, { align: "center" });
  };
  sig(A.sigs.mentor, w * 0.28, s.mentor_name, s.mentor_role); sig(A.sigs.organizer, w * 0.72, s.evaluator_name, s.evaluator_role);
  setF(doc, "body", 10, SILVER); doc.text(`Certificate ID ${certId}`, 48, h - 46); C(`Issued ${issuedDate()}`, h - 46);
  doc.text(`Verify at ${verifyHost()}/verify.html`, w - 48, h - 46, { align: "right" });
  return doc;
}

function eqaPdf(A, s, name, certId, cases, scores, answers, keys, stats) {
  const doc = newDoc(A, "portrait"), w = doc.internal.pageSize.getWidth(), h = doc.internal.pageSize.getHeight();
  const head = () => {
    doc.setFillColor(...NAVY); doc.rect(0, 0, w, 90, "F");
    setF(doc, "head", 11, [255, 255, 255]); doc.text("KRISHNA'S TUTORIALS IN PATHOLOGY", 40, 34);
    setF(doc, "headb", 20, [255, 255, 255]); doc.text("EQA Performance Report", 40, 62);
    setF(doc, "body", 11, [255, 255, 255]); doc.text(s.title, w - 40, 34, { align: "right" }); doc.text(`Report ID ${certId}`, w - 40, 52, { align: "right" });
  };
  head(); let y = 120;
  setF(doc, "headb", 15, INK); doc.text(name, 40, y); y += 18;
  const tot = scores.reduce((a, x) => a + Number(x.score), 0), mx = scores.reduce((a, x) => a + Number(x.max_score), 0) || 1;
  setF(doc, "body", 12, INK); doc.text(`Issued ${issuedDate()}      Score ${+tot.toFixed(2)} of ${+mx.toFixed(2)}      ${Math.round(100 * tot / mx)} percent`, 40, y); y += 14;
  if (stats.n) { doc.text(`Cohort of ${stats.n} delegates: average ${stats.avg.toFixed(1)} percent, your rank ${stats.rank} of ${stats.n}`, 40, y); y += 10; }
  y += 14;
  const cols = [40, 78, 250, 410, 505];
  const rowHead = () => {
    doc.setFillColor(...SOFT); doc.rect(36, y - 13, w - 72, 20, "F"); setF(doc, "headb", 9, NAVY);
    ["SLIDE", "YOUR DIAGNOSIS", "EXPECTED DIAGNOSIS", "SCORE", "COHORT"].forEach((t, i) => doc.text(t, cols[i], y));
    y += 20;
  };
  rowHead();
  for (const cs of cases) {
    const n = cs.slide_no, a = answers.find(x => x.slide_no === n) || {}, sc = scores.find(x => x.slide_no === n), k = keys[n] || {};
    if (y > h - 80) { doc.addPage(); head(); y = 120; rowHead(); }
    setF(doc, "body", 10.5, INK);
    doc.text(String(n), cols[0] + 6, y); doc.text(clip(a.diagnosis || "(no answer)", 38), cols[1], y); doc.text(clip(k.answer_key, 38), cols[2], y);
    if (sc) { const full = Number(sc.score) >= Number(sc.max_score); doc.setTextColor(...(full ? [27, 122, 67] : [163, 58, 44])); doc.text(`${+Number(sc.score).toFixed(2)} / ${+Number(sc.max_score).toFixed(2)}`, cols[3], y); }
    doc.setTextColor(...INK); const pc = stats.slidePct?.[n]; if (pc != null) doc.text(`${pc}% right`, cols[4], y);
    if (sc?.comment) { y += 13; setF(doc, "ital", 9.5, SILVER); doc.text(clip(sc.comment, 100), cols[1], y); }
    y += 17; doc.setDrawColor(...SOFT); doc.line(36, y - 9, w - 36, y - 9);
  }
  setF(doc, "ital", 10, SILVER); doc.text(`Evaluated by ${s.evaluator_name}. Verify at ${verifyHost()}/verify.html`, 40, h - 40);
  return doc;
}

// force=true regenerates files that already exist (same certificate IDs).
async function generateCertificates(el, force) {
  const status = $("#genStatus"); const say = t => status.textContent = t;
  if (!window.jspdf) return toast("The PDF library did not load. Check your internet connection and reload.", true);
  say("Preparing..."); const A = await loadCertAssets();
  const { data: regs, error } = await sb.from("registrations").select("*, profiles(full_name,certificate_name,email), certificates(*)").eq("session_id", SES.id).eq("status", "registered").in("payment_status", ["paid", "waived"]);
  if (error) return fail(error);
  const ids = regs.map(r => r.id);
  const [{ data: allScores }, { data: allAns }, { data: caseRows }, { data: keyRows }] = await Promise.all([
    ids.length ? sb.from("scores").select("*").in("registration_id", ids) : { data: [] },
    ids.length ? sb.from("answers").select("registration_id,slide_no,diagnosis").in("registration_id", ids) : { data: [] },
    sb.from("session_cases").select("slide_no").eq("session_id", SES.id).order("slide_no"),
    sb.from("case_keys").select("*").eq("session_id", SES.id)]);
  const keys = Object.fromEntries((keyRows || []).map(k => [k.slide_no, k]));
  const totals = {}; (allScores || []).forEach(x => { const t = totals[x.registration_id] ||= [0, 0]; t[0] += Number(x.score); t[1] += Number(x.max_score); });
  const pct = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, 100 * v[0] / (v[1] || 1)]));
  const slidePct = {}; [...new Set((allScores || []).map(x => x.slide_no))].forEach(n => { const ss = allScores.filter(x => x.slide_no === n); slidePct[n] = Math.round(100 * ss.filter(x => Number(x.score) >= Number(x.max_score)).length / ss.length); });
  const nums = regs.flatMap(r => r.certificates.map(c => Number((c.cert_id.match(/-(\d+)$/) || [])[1]))).filter(Boolean);
  let next = Math.max(0, ...nums) + 1, made = 0;
  for (const r of regs) {
    const name = (r.profiles.certificate_name || r.profiles.full_name).trim();
    const existing = Object.fromEntries(r.certificates.map(c => [c.kind, c.cert_id]));
    const jobs = ["participation"]; if (r.eqa_participant && totals[r.id]) jobs.push("eqa_report");
    let num = Number(((existing.participation || existing.eqa_report || "").match(/-(\d+)$/) || [])[1]) || null;
    for (const kind of jobs) {
      if (existing[kind] && !force) continue;
      if (!num) num = next++;
      const certId = existing[kind] || `${kind === "participation" ? SES.cert_prefix : "EQA"}-${SES.code}-${String(num).padStart(3, "0")}`;
      say(`Creating ${certId} for ${name}...`);
      let doc;
      if (kind === "participation") doc = participationPdf(A, SES, name, certId);
      else {
        const mine = allScores.filter(x => x.registration_id === r.id), ans = allAns.filter(x => x.registration_id === r.id);
        const rank = 1 + Object.values(pct).filter(v => v > pct[r.id]).length, vals = Object.values(pct);
        doc = eqaPdf(A, SES, name, certId, caseRows || [], mine, ans, keys, { n: vals.length, avg: vals.reduce((a, b) => a + b, 0) / vals.length, rank, slidePct });
      }
      const path = `${r.user_id}/${certId}.pdf`;
      const up = await sb.storage.from("certificates").upload(path, doc.output("blob"), { upsert: true, contentType: "application/pdf" });
      if (up.error) { say(""); return fail(up.error); }
      const { error: e2 } = await sb.from("certificates").upsert({ registration_id: r.id, cert_id: certId, kind, storage_path: path }, { onConflict: "registration_id,kind" });
      if (e2) { say(""); return fail(e2); }
      made++;
    }
  }
  say(""); toast(made ? `${made} files created` : "Nothing to create. Everything already exists."); TABS.certificates(el);
}

// Download a sample without saving or uploading anything, to check the design.
async function previewCertificate(kind) {
  if (!window.jspdf) return toast("The PDF library did not load. Check your internet connection and reload.", true);
  const A = await loadCertAssets();
  if (kind === "participation") return participationPdf(A, SES, "Sample Delegate Name", `${SES.cert_prefix}-${SES.code}-000`).save(`preview_certificate_${SES.code}.pdf`);
  const cases = Array.from({ length: Math.min(SES.case_count || 6, 30) }, (_, i) => ({ slide_no: i + 1 }));
  const sc = cases.map(c => ({ slide_no: c.slide_no, score: c.slide_no % 3 ? 1 : 0, max_score: 1, comment: c.slide_no === 2 ? "Sample comment from the evaluator" : null }));
  const an = cases.map(c => ({ slide_no: c.slide_no, diagnosis: "Sample diagnosis" })), keys = Object.fromEntries(cases.map(c => [c.slide_no, { answer_key: "Expected diagnosis" }]));
  eqaPdf(A, SES, "Sample Delegate Name", `EQA-${SES.code}-000`, cases, sc, an, keys, { n: 40, avg: 61.2, rank: 5, slidePct: { 1: 70 } }).save(`preview_eqa_report_${SES.code}.pdf`);
}
