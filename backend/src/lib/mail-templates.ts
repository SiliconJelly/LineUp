/**
 * HTML email templates for auth flows. Each function returns { subject, html, text }.
 * Uses LineUp's Floodlit palette inline — no external CSS or images.
 */

const BG = '#0B0D0C';
const SURFACE = '#161A18';
const INK = '#F4F7F2';
const INK_DIM = '#BAC3B8';
const ACCENT = '#C6F432';
const ON_ACCENT = '#0B0D0C';

function wrap(title: string, body: string) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head>
<body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG}">
<tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" style="max-width:480px;background:${SURFACE};border-radius:12px;padding:32px">
<tr><td>
  <div style="font-size:22px;font-weight:700;color:${ACCENT};margin-bottom:24px">LineUp</div>
  ${body}
  <div style="margin-top:32px;font-size:12px;color:${INK_DIM}">
    LineUp — Football at Dhaka's turfs
  </div>
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function btn(label: string, url: string) {
  return `<a href="${url}" style="display:inline-block;padding:12px 28px;background:${ACCENT};color:${ON_ACCENT};font-weight:700;font-size:15px;border-radius:8px;text-decoration:none">${label}</a>`;
}

export function confirmEmail(url: string) {
  const subject = 'Confirm your email — LineUp';
  const html = wrap(subject, `
    <div style="color:${INK};font-size:16px;line-height:1.5;margin-bottom:24px">
      Tap the button below to confirm your email address and finish signing up.
    </div>
    <div style="text-align:center;margin:24px 0">${btn('Confirm email', url)}</div>
    <div style="color:${INK_DIM};font-size:13px">If you didn't sign up for LineUp, ignore this email.</div>
  `);
  const text = `Confirm your email for LineUp:\n\n${url}\n\nIf you didn't sign up, ignore this.`;
  return { subject, html, text };
}

export function emailOtp(code: string) {
  const subject = `${code} — Your LineUp code`;
  const html = wrap(subject, `
    <div style="color:${INK};font-size:16px;line-height:1.5;margin-bottom:24px">
      Use this code to sign in to LineUp:
    </div>
    <div style="text-align:center;margin:24px 0;font-size:36px;font-weight:700;letter-spacing:8px;color:${ACCENT}">${code}</div>
    <div style="color:${INK_DIM};font-size:13px">This code expires in 10 minutes. If you didn't request it, ignore this email.</div>
  `);
  const text = `Your LineUp code: ${code}\n\nExpires in 10 minutes. If you didn't request it, ignore this.`;
  return { subject, html, text };
}

export function passwordReset(url: string) {
  const subject = 'Reset your password — LineUp';
  const html = wrap(subject, `
    <div style="color:${INK};font-size:16px;line-height:1.5;margin-bottom:24px">
      Someone requested a password reset for your LineUp account. Tap the button below to choose a new password.
    </div>
    <div style="text-align:center;margin:24px 0">${btn('Reset password', url)}</div>
    <div style="color:${INK_DIM};font-size:13px">If you didn't ask for this, ignore this email. Your password won't change.</div>
  `);
  const text = `Reset your LineUp password:\n\n${url}\n\nIf you didn't ask for this, ignore this email.`;
  return { subject, html, text };
}

export function magicLink(url: string) {
  const subject = 'Sign in to LineUp';
  const html = wrap(subject, `
    <div style="color:${INK};font-size:16px;line-height:1.5;margin-bottom:24px">
      Tap below to sign in to LineUp. This link expires in 10 minutes.
    </div>
    <div style="text-align:center;margin:24px 0">${btn('Sign in', url)}</div>
    <div style="color:${INK_DIM};font-size:13px">If you didn't request this, ignore this email.</div>
  `);
  const text = `Sign in to LineUp:\n\n${url}\n\nExpires in 10 minutes.`;
  return { subject, html, text };
}

export function emailChange(url: string) {
  const subject = 'Confirm your new email — LineUp';
  const html = wrap(subject, `
    <div style="color:${INK};font-size:16px;line-height:1.5;margin-bottom:24px">
      You asked to add this email to your LineUp account. Tap below to confirm it.
    </div>
    <div style="text-align:center;margin:24px 0">${btn('Confirm email', url)}</div>
    <div style="color:${INK_DIM};font-size:13px">If you didn't make this change, ignore this email.</div>
  `);
  const text = `Confirm your new email for LineUp:\n\n${url}\n\nIf you didn't make this change, ignore this.`;
  return { subject, html, text };
}

export function welcome(name: string) {
  const subject = 'Welcome to LineUp';
  const html = wrap(subject, `
    <div style="color:${INK};font-size:16px;line-height:1.5;margin-bottom:24px">
      Hey ${name}, welcome to LineUp! You're all set to find games, book turfs
      and play under the lights at Dhaka's turfs.
    </div>
    <div style="color:${INK_DIM};font-size:13px">See you on the turf.</div>
  `);
  const text = `Hey ${name}, welcome to LineUp! You're all set to find games, book turfs and play at Dhaka's turfs.`;
  return { subject, html, text };
}
