// Outgoing email: only magic links, only to the owner (S4 §3.6, D16). SMTP to Amazon SES.
import nodemailer from "nodemailer";
import type { Env } from "./env.ts";

export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** An SMTP mailer when every SMTP setting is present, otherwise null (magic links stay off). */
export function createSmtpMailer(env: Env): Mailer | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD || !MAIL_FROM) return null;
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_PORT === 465,
    requireTLS: SMTP_PORT !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
  return {
    async send(mail) {
      await transport.sendMail({ from: MAIL_FROM, ...mail });
    },
  };
}

/** The magic-link email, in Portuguese and English (the app's two languages). */
export function magicLinkMail(to: string, url: string): Mail {
  return {
    to,
    subject: "Padel Coach Mgmt: entrar / sign in",
    text: [
      "Use esta ligação para entrar na Padel Coach Mgmt. É válida durante 10 minutos e só pode ser usada uma vez.",
      "",
      url,
      "",
      "Use this link to sign in to Padel Coach Mgmt. It works once, within 10 minutes.",
      "",
      "Se não pediu esta ligação, ignore este email. / If you didn't ask for it, ignore this email.",
    ].join("\n"),
  };
}
