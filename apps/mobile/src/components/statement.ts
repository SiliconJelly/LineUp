import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { dayLabel, type Period, type summarize } from '@/data/statements';

const tk = (n: number) => `৳${n.toLocaleString('en-IN')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** A one-page statement an owner can hand to an accountant. Plain on purpose: it gets printed. */
export function statementHtml(turfName: string, p: Period, s: ReturnType<typeof summarize>) {
  const rows = s.byTeam
    .map((t) => `<tr><td>${esc(t.label)}</td><td class="n">${t.matches}</td><td class="n">${tk(t.paid)}</td><td class="n">${t.owed ? tk(t.owed) : '–'}</td></tr>`)
    .join('');
  const days = s.days
    .filter((d) => d.matches)
    .map((d) => `<tr><td>${dayLabel(d.date)}</td><td class="n">${d.matches}</td><td class="n">${tk(d.income)}</td></tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(turfName)} statement, ${esc(p.label)}</title>
<style>
body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#0E1A13;margin:40px;font-size:12px}
h1{font-size:20px;margin:0}h2{font-size:14px;margin:24px 0 8px}
.muted{color:#4D5A51}table{width:100%;border-collapse:collapse}td,th{padding:6px 4px;border-bottom:1px solid #E1E4DC;text-align:left}
.n{text-align:right;font-variant-numeric:tabular-nums}.total td{font-weight:700;border-top:2px solid #0E1A13}
</style></head><body>
<h1>${esc(turfName)}</h1><div class="muted">Statement for ${esc(p.label)} (${p.from} to ${p.to}). Made with LineUp.</div>
<h2>Summary</h2><table>
<tr><td>Bookings paid</td><td class="n">${tk(s.bookingIncome)}</td></tr>
<tr><td>Memberships</td><td class="n">${tk(s.memberIncome)}</td></tr>
<tr><td>Referee fees</td><td class="n">−${tk(s.refFees)}</td></tr>
<tr class="total"><td>Net</td><td class="n">${tk(s.net)}</td></tr>
<tr><td>Still unpaid</td><td class="n">${tk(s.owed)}</td></tr>
<tr><td>Matches played</td><td class="n">${s.matches}</td></tr>
</table>
<h2>By team</h2><table><tr><th>Team</th><th class="n">Matches</th><th class="n">Paid</th><th class="n">Owed</th></tr>${rows}</table>
<h2>By night</h2><table><tr><th>Night</th><th class="n">Matches</th><th class="n">Paid</th></tr>${days}</table>
</body></html>`;
}

/** Saves the statement as a PDF and opens the share sheet. On the web it opens the browser's print dialog. */
export async function shareStatement(html: string) {
  if (Platform.OS === 'web') {
    const w = window.open('', '_blank');
    if (!w) throw new Error('Allow pop-ups to print the statement');
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device');
  await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf', dialogTitle: 'Share statement' });
}
