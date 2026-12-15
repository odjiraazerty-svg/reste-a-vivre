import { Platform, Share } from 'react-native';
import { ExpenseRecord } from '@rav/engine';

export interface BudgeoReportPayload {
  userName: string;
  currency: string;
  periodLabel: string;
  cycleBudget: number;
  totalSpent: number;
  totalGains: number;
  fixedChargesCovered: number;
  fixedChargesTarget: number;
  savingsCovered: number;
  savingsTarget: number;
  expenses: ExpenseRecord[];
}

function fmtMoney(val: number, currency: string): string {
  const rounded = currency === 'FCFA'
    ? Math.round(val).toLocaleString('fr-FR')
    : val.toFixed(2);
  return `${rounded} ${currency}`;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReportHtml(data: BudgeoReportPayload): string {
  const generatedDate = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });

  const rowsHtml = data.expenses.slice(0, 100).map(e => `
    <tr>
      <td>${escapeHtml(e.date)}</td>
      <td>${escapeHtml(e.label || 'Dépense')}</td>
      <td style="text-align:right;font-weight:700;color:#072152;">-${escapeHtml(fmtMoney(e.amount, data.currency))}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Bilan Budgéo — ${escapeHtml(data.periodLabel)}</title>
  <style>
    body { font-family: Calibri, Arial, sans-serif; color: #1E293B; margin: 28px; }
    .banner { background: #072152; color: #FFFFFF; padding: 18px 22px; border-radius: 10px; border-bottom: 4px solid #C5A14D; }
    .banner h1 { margin: 0; font-size: 22px; }
    .banner p { margin: 4px 0 0; color: #C5A14D; font-size: 13px; }
    .grid { width: 100%; border-collapse: separate; border-spacing: 10px; margin: 16px -10px; }
    .kpi { background: #F4F7FC; border: 1px solid #D1DEF2; border-radius: 8px; padding: 12px; width: 25%; }
    .kpi-label { font-size: 11px; color: #64748B; text-transform: uppercase; font-weight: 700; }
    .kpi-val { font-size: 17px; color: #072152; font-weight: 800; margin-top: 4px; }
    h2 { color: #072152; font-size: 15px; border-bottom: 2px solid #D1DEF2; padding-bottom: 4px; margin-top: 22px; }
    table.list { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
    table.list th { background: #25509F; color: #FFFFFF; padding: 8px 10px; text-align: left; }
    table.list td { padding: 7px 10px; border-bottom: 1px solid #E2E8F0; }
    .footer { margin-top: 24px; font-size: 11px; color: #64748B; text-align: center; }
  </style>
</head>
<body>
  <div class="banner">
    <h1>Budgéo — Bilan Budgétaire (${escapeHtml(data.periodLabel)})</h1>
    <p>Profil : ${escapeHtml(data.userName || 'Utilisateur')} • Généré le ${escapeHtml(generatedDate)} • Pass Budgéo Pro</p>
  </div>

  <table class="grid">
    <tr>
      <td class="kpi">
        <div class="kpi-label">Budget du cycle</div>
        <div class="kpi-val">${escapeHtml(fmtMoney(data.cycleBudget, data.currency))}</div>
      </td>
      <td class="kpi">
        <div class="kpi-label">Total dépensé</div>
        <div class="kpi-val">${escapeHtml(fmtMoney(data.totalSpent, data.currency))}</div>
      </td>
      <td class="kpi">
        <div class="kpi-label">Part Loyer &amp; Factures</div>
        <div class="kpi-val">${escapeHtml(fmtMoney(data.fixedChargesCovered, data.currency))} / ${escapeHtml(fmtMoney(data.fixedChargesTarget, data.currency))}</div>
      </td>
      <td class="kpi">
        <div class="kpi-label">Part Épargne</div>
        <div class="kpi-val">${escapeHtml(fmtMoney(data.savingsCovered, data.currency))} / ${escapeHtml(fmtMoney(data.savingsTarget, data.currency))}</div>
      </td>
    </tr>
  </table>

  <h2>Détail des dépenses (${data.expenses.length})</h2>
  <table class="list">
    <thead>
      <tr>
        <th>Date</th>
        <th>Libellé</th>
        <th style="text-align:right;">Montant</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="3" style="text-align:center;color:#64748B;">Aucune dépense sur cette période</td></tr>'}
    </tbody>
  </table>

  <div class="footer">Budgéo — Le gestionnaire de votre portefeuille</div>
</body>
</html>`;
}

function buildPlainTextSummary(data: BudgeoReportPayload): string {
  const lines = [
    `📊 BILAN BUDGÉO (${data.periodLabel})`,
    `Profil : ${data.userName || 'Utilisateur'}`,
    `Date : ${new Date().toLocaleDateString('fr-FR')}`,
    '',
    `• Budget du cycle : ${fmtMoney(data.cycleBudget, data.currency)}`,
    `• Total dépensé : ${fmtMoney(data.totalSpent, data.currency)}`,
    ...(data.totalGains > 0 ? [`• Gains encaissés : ${fmtMoney(data.totalGains, data.currency)}`] : []),
    `• Part Loyer & Factures : ${fmtMoney(data.fixedChargesCovered, data.currency)} / ${fmtMoney(data.fixedChargesTarget, data.currency)}`,
    `• Part Épargne : ${fmtMoney(data.savingsCovered, data.currency)} / ${fmtMoney(data.savingsTarget, data.currency)}`,
    '',
    `Détail des opérations (${data.expenses.length}) :`,
    ...data.expenses.slice(0, 40).map(e => `- ${e.date} | ${e.label || 'Dépense'} : -${fmtMoney(e.amount, data.currency)}`),
    '',
    'Généré avec Budgéo Pro'
  ];
  return lines.join('\n');
}

export async function exportReportAsWord(data: BudgeoReportPayload): Promise<string> {
  const html = buildReportHtml(data);
  const stamp = new Date().toISOString().split('T')[0];

  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Bilan_Budgeo_${stamp}.doc`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return '📄 Bilan Word téléchargé (Bilan_Budgeo.doc)';
  }

  await Share.share({
    title: `Bilan Budgéo Word (${data.periodLabel})`,
    message: buildPlainTextSummary(data)
  });
  return '📄 Bilan prêt à partager / enregistrer dans Word';
}

export async function exportReportAsPdf(data: BudgeoReportPayload): Promise<string> {
  const html = buildReportHtml(data);

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const win = window.open('', '_blank', 'width=860,height=720');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      setTimeout(() => {
        win.focus();
        win.print();
      }, 250);
      return '🖨️ Aperçu PDF ouvert (Enregistrer en PDF)';
    }
  }

  await Share.share({
    title: `Bilan Budgéo PDF (${data.periodLabel})`,
    message: buildPlainTextSummary(data)
  });
  return '📑 Bilan prêt à partager / imprimer en PDF';
}
