// Plain, warm wording. Edit here to change what delegates receive. Placeholders come from the data passed in.
const SITE = Deno.env.get("SITE_URL") ?? "https://ktip.pathonotes.in";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const fmt = (d?: string | null) => d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "";

export const wrap = (title: string, body: string) => `<div style="font-family:Georgia,serif;max-width:600px;margin:auto;color:#1c2433;line-height:1.6">
<div style="background:#1f2e4a;color:#fff;padding:18px 24px;text-align:center"><div style="letter-spacing:.25em;font-size:12px;color:#c9d1de">KRISHNA'S TUTORIALS IN PATHOLOGY</div><div style="font-size:20px;margin-top:6px">${esc(title)}</div></div>
<div style="padding:22px 24px;border:1px solid #d9dee8;border-top:0">${body}
<p>With warm regards,<br>Dr. Vishnu Karayil Thekkut Rajath<br>KTIP, powered by PathoNotes</p></div></div>`;
const btn = (href: string, label: string) => `<p style="text-align:center;margin:24px 0"><a href="${href}" style="background:#1f2e4a;color:#fff;padding:12px 26px;text-decoration:none">${esc(label)}</a></p>`;
const HELP = Deno.env.get("CONTACT_EMAIL") ?? "vishnu@pathonotes.in";
const note = (t: string) => `<p style="font-size:13px;color:#5a6478">${t}</p>`;
const cancelNote = note(`Changed your mind? If you have not paid yet, you can cancel from your dashboard at any time.`);
const refundNote = note(`Need to cancel or ask for a refund? Please write to <a href="mailto:${HELP}">${HELP}</a> from your registered email address and include your payment reference.`);
const hi = (n: string) => `<p>Dear ${esc(n)},</p>`;

type D = Record<string, any>;
export const templates: Record<string, (d: D) => { subject: string; html: string }> = {
  registration_received: (d) => ({
    subject: `We received your registration for ${d.session.title}`,
    html: wrap("Registration received", hi(d.name) + `<p>Thank you for registering for <b>${esc(d.session.title)}</b>.${d.waitlist ? " The session is currently full, so you are on the waiting list. We will write to you if a place opens." : ` The amount due is <b>₹${Number(d.amount_due).toLocaleString("en-IN")}</b>${d.discount_label ? ` (${esc(d.discount_label)})` : ""}.`}</p>` +
      (d.waitlist ? "" : `<p>Payment details are on your dashboard. Please pay and enter your payment reference there. We update payment status every three days, and you will get a confirmation email as soon as it is done.</p>`) + btn(`${SITE}/dashboard.html`, "Open my dashboard") + (d.waitlist ? "" : cancelNote)),
  }),
  payment_confirmed: (d) => ({
    subject: `Payment confirmed for ${d.session.title}`,
    html: wrap("Payment confirmed", hi(d.name) + `<p>We have confirmed your payment for <b>${esc(d.session.title)}</b>. Thank you.</p><p>You will get an email when the digital slides are released. They will appear on your dashboard, where you can also type your diagnoses.</p>` + btn(`${SITE}/dashboard.html`, "Open my dashboard") + refundNote),
  }),
  slides_released: (d) => ({
    subject: `The slides for ${d.session.title} are out`,
    html: wrap("The slides are out", hi(d.name) + `<p>The digital slides for <b>${esc(d.session.title)}</b> are now available on your dashboard.</p>` + (d.session.answers_deadline ? `<p>Please submit your diagnoses by <b>${fmt(d.session.answers_deadline)}</b>. Answers are locked once you submit, so take your time.</p>` : "") + btn(`${SITE}/dashboard.html`, "View the slides")),
  }),
  deadline_reminder: (d) => ({
    subject: `Reminder: answers for ${d.session.title} close soon`,
    html: wrap("A gentle reminder", hi(d.name) + `<p>Answers for <b>${esc(d.session.title)}</b> close on <b>${fmt(d.session.answers_deadline)}</b>. You have not submitted yours yet.</p>` + btn(`${SITE}/dashboard.html`, "Submit my answers")),
  }),
  payment_reminder: (d) => ({
    subject: `A reminder about your ${d.session.code} registration`,
    html: wrap("Payment pending", hi(d.name) + `<p>Your registration for <b>${esc(d.session.title)}</b> is still awaiting payment of <b>₹${Number(d.amount_due).toLocaleString("en-IN")}</b>. If you have already paid, please enter your payment reference on your dashboard so we can match it quickly.</p>` + btn(`${SITE}/dashboard.html`, "Open my dashboard") + cancelNote),
  }),
  results_released: (d) => ({
    subject: `Your results for ${d.session.title}`,
    html: wrap("Results are ready", hi(d.name) + `<p>Results for <b>${esc(d.session.title)}</b> have been released. You can see your scores and the answer key on your dashboard.</p>` + btn(`${SITE}/dashboard.html`, "See my results")),
  }),
  certificate_ready: (d) => ({
    subject: `Your certificate for ${d.session.title}`,
    html: wrap("Your certificate is ready", hi(d.name) + `<p>Your certificate for <b>${esc(d.session.title)}</b> is ready${d.eqa ? ", along with your personal EQA report" : ""}. You can download ${d.eqa ? "them" : "it"} from your dashboard. Each certificate carries an ID that anyone can verify on our website.</p>` + btn(`${SITE}/dashboard.html`, "Download")),
  }),
  ticket_opened: (d) => ({
    subject: `We received your message: ${d.subject}`,
    html: wrap("We received your message", hi(d.name) + `<p>Thank you for writing to us about "<i>${esc(d.subject)}</i>". We will reply here and by email.</p>` + btn(`${SITE}/dashboard.html`, "Open my dashboard")),
  }),
  ticket_reply: (d) => ({
    subject: `Reply to your message: ${d.subject}`,
    html: wrap("We have replied", hi(d.name) + `<blockquote style="border-left:3px solid #c9d1de;margin:12px 0;padding:4px 14px;white-space:pre-wrap">${esc(d.body)}</blockquote>` + btn(`${SITE}/dashboard.html`, "Open the conversation")),
  }),
  admin_new_ticket: (d) => ({
    subject: `New ticket from ${d.name}: ${d.subject}`,
    html: wrap("New ticket", `<p>${esc(d.name)} (${esc(d.email)}) opened a ticket: <b>${esc(d.subject)}</b></p>` + btn(`${SITE}/admin/`, "Open admin")),
  }),
};
