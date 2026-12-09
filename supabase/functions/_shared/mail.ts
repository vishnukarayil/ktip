// Sends mail through Gmail SMTP (Google Workspace). Secret: GMAIL_APP_PASSWORD (required). Optional: GMAIL_USER, MAIL_FROM_NAME
import nodemailer from "npm:nodemailer@6.9.14";

const tx = nodemailer.createTransport({
  host: "smtp.gmail.com", port: 465, secure: true,
  auth: { user: Deno.env.get("GMAIL_USER") ?? "vishnu@pathonotes.in", pass: Deno.env.get("GMAIL_APP_PASSWORD") },
});

export async function sendMail(to: string, subject: string, html: string, replyTo?: string) {
  const user = Deno.env.get("GMAIL_USER") ?? "vishnu@pathonotes.in";
  await tx.sendMail({
    from: `"${Deno.env.get("MAIL_FROM_NAME") ?? "KTIP"}" <${user}>`,
    to, subject, html, replyTo: replyTo ?? user,
    text: html.replace(/<br\s*\/?>/g, "\n").replace(/<[^>]+>/g, ""),
  });
}
