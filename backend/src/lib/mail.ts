/**
 * Provider-agnostic mail service. Reads SMTP_HOST/USER/PASS/FROM from env;
 * when any of those is missing, `sendMail` throws so callers know mail isn't
 * configured. Swap the transport (Gmail → SES → Resend) by changing env vars.
 */
import { createTransport, type Transporter } from 'nodemailer';
import { env } from '../config/env.js';

let transport: Transporter | null = null;

function getTransport() {
  if (transport) return transport;
  if (!env.smtp.host || !env.smtp.user || !env.smtp.pass)
    throw new Error('Mail is not configured. Set SMTP_HOST, SMTP_USER and SMTP_PASS.');
  transport = createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: { user: env.smtp.user, pass: env.smtp.pass },
  });
  return transport;
}

export type MailPayload = { to: string; subject: string; html: string; text?: string };

export async function sendMail(payload: MailPayload): Promise<void> {
  await getTransport().sendMail({ from: env.smtp.from, ...payload });
}

export const hasMailConfig = () => !!(env.smtp.host && env.smtp.user && env.smtp.pass);
