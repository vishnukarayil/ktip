// Shared helpers. Loaded after config.js and the supabase-js CDN script.
const K = window.KTIP;
const sb = supabase.createClient(K.SUPABASE_URL, K.SUPABASE_ANON_KEY);
const ROOT = location.pathname.includes("/admin/") ? "../" : "";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = n => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const fmt = d => d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";
const fmtDate = d => d ? new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "";
const toLocalInput = d => { if (!d) return ""; const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const fromLocalInput = v => v ? new Date(v).toISOString() : null;
const debounce = (fn, ms = 700) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function toast(msg, bad = false) {
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), bad ? 6000 : 3000);
}
function fail(e) { console.error(e); toast(e?.message || String(e), true); }

async function getUser() {
  const { data } = await sb.auth.getSession();
  return data.session?.user || null;
}
async function requireUser() {
  const u = await getUser();
  if (!u) { location.href = ROOT + "login.html?next=" + encodeURIComponent(location.pathname.split("/").pop() || "dashboard.html"); throw new Error("redirect"); }
  return u;
}
async function isAdmin() {
  const u = await getUser();
  if (!u) return false;
  const { data } = await sb.from("admins").select("user_id").eq("user_id", u.id).maybeSingle();
  return !!data;
}
async function logout() { await sb.auth.signOut(); location.href = ROOT + "index.html"; }

async function renderHeader() {
  const u = await getUser();
  const adm = u ? await isAdmin() : false;
  const h = document.createElement("header");
  h.className = "top";
  h.innerHTML = `<div class="in"><a class="brand" href="${ROOT}index.html">${esc(K.SITE_NAME)}</a>
    <nav>${u ? `<a href="${ROOT}dashboard.html">My dashboard</a>${adm ? `<a href="${ROOT}admin/index.html">Admin</a>` : ""}<a href="#" id="lo">Sign out</a>`
             : `<a href="${ROOT}login.html">Sign in</a>`}
      <a href="${ROOT}verify.html">Verify certificate</a></nav></div>`;
  document.body.prepend(h);
  const nb = document.createElement("div"); nb.className = "notices"; nb.id = "notices"; h.after(nb);
  showNotices();
  $("#lo")?.addEventListener("click", e => { e.preventDefault(); logout(); });
  const f = document.createElement("footer");
  f.innerHTML = `${esc(K.SITE_NAME)}. Powered by PathoNotes. <a href="${ROOT}privacy.html">Privacy</a> · Questions: <a href="mailto:${esc(K.SUPPORT_EMAIL)}">${esc(K.SUPPORT_EMAIL)}</a>`;
  document.body.appendChild(f);
}

// Escapes text and turns http(s) links into clickable links. Also understands [label](https://link).
function linkify(text) {
  const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, out = []; let last = 0, m;
  text = String(text ?? "");
  while ((m = re.exec(text))) {
    out.push(esc(text.slice(last, m.index)));
    out.push(`<a href="${esc(m[2] || m[3])}" target="_blank" rel="noopener">${esc(m[1] || m[3])}</a>`);
    last = re.lastIndex;
  }
  out.push(esc(text.slice(last)));
  return out.join("");
}

// Announcement and maintenance banners, set in Admin, Notices. If the database cannot be reached at all,
// a downtime message is shown instead so delegates know to wait and that their data is safe.
async function showNotices() {
  const box = $("#notices"); if (!box) return;
  const bar = (cls, title, body, id) => `<div class="notice ${cls}" ${id ? `data-nid="${id}"` : ""}><div><b>${esc(title)}</b>${linkify(body || "")}</div>${cls === "info" && id ? '<button aria-label="Dismiss" data-x>×</button>' : ""}</div>`;
  try {
    const q = sb.from("notices").select("*").order("created_at", { ascending: false });
    const { data, error } = await Promise.race([q, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 8000))]);
    if (error) throw error;
    let hidden = []; try { hidden = JSON.parse(sessionStorage.getItem("ktip_hidden_notices") || "[]"); } catch (e) {}
    box.innerHTML = (data || []).filter(n => !hidden.includes(n.id)).map(n => bar(n.kind, n.title + (n.body ? ". " : ""), n.body, n.id)).join("");
    $$("[data-x]", box).forEach(b => b.onclick = () => { const id = b.closest("[data-nid]").dataset.nid; hidden.push(id); try { sessionStorage.setItem("ktip_hidden_notices", JSON.stringify(hidden)); } catch (e) {} b.closest(".notice").remove(); });
  } catch (e) {
    console.warn("notices unavailable", e);
    box.innerHTML = bar("down", "The service is temporarily unavailable. ", `Please try again in a little while. Your registration and answers are safe. If this continues, write to ${K.SUPPORT_EMAIL}.`);
  }
}

// Calls the send-email edge function. Never throws, so a mail problem does not break the screen.
async function sendMail(template, payload = {}) {
  try {
    const { data, error } = await sb.functions.invoke("send-email", { body: { template, ...payload } });
    if (error) throw error;
    return data;
  } catch (e) { console.warn("mail failed", e); toast("Saved, but the email could not be sent: " + (e.message || e), true); return null; }
}

function download(filename, text, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}
function csvCell(v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function toCSV(rows, cols) { return [cols.join(","), ...rows.map(r => cols.map(c => csvCell(r[c])).join(","))].join("\n"); }
function parseCSV(text) {
  const out = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); out.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  const [h, ...rest] = out.filter(r => r.some(x => x.trim() !== ""));
  return rest.map(r => Object.fromEntries(h.map((k, i) => [k.trim(), (r[i] || "").trim()])));
}

function payPill(s) { return `<span class="pill ${s === "paid" || s === "waived" ? "ok" : s === "pending" ? "warn" : "bad"}">${esc(s)}</span>`; }
