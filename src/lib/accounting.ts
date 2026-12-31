import type { BusinessDocument, Company } from '../types';

export type AccountingExportFormat = 'Sage' | 'Cegid' | 'EBP';

export interface AccountingEntry {
  groupId: string;
  journalCode: string;
  journalLib: string;
  entryNumber: string;
  entryDate: string;
  accountNumber: string;
  accountLabel: string;
  auxNumber: string;
  auxLabel: string;
  pieceRef: string;
  pieceDate: string;
  label: string;
  debit: number;
  credit: number;
  letter: string;
  letterDate: string;
  validDate: string;
  currencyAmount: number;
  currency: string;
}

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const compactDate = (value: string) => value.slice(0, 10).replaceAll('-', '');
const isValidDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const totals = (document: BusinessDocument) => {
  const subtotal = round(document.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0));
  const vat = round(document.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice * line.vatRate / 100, 0));
  return { subtotal, vat, total: round(subtotal + vat) };
};

export const accountingSettingsError = (company: Company) => {
  for (const account of [company.customerAccount, company.salesAccount, company.vatAccount, company.bankAccount]) {
    if (!/^\d{6,10}$/.test(account)) return 'Les comptes comptables doivent contenir entre 6 et 10 chiffres.';
  }
  for (const journal of [company.salesJournal, company.bankJournal]) {
    if (!/^[A-Z0-9]{2,10}$/.test(journal)) return 'Les journaux doivent contenir de 2 à 10 lettres majuscules ou chiffres.';
  }
  if (company.salesJournal === company.bankJournal) return 'Les journaux de ventes et de banque doivent être différents.';
  return '';
};

export const documentsInPeriod = (documents: BusinessDocument[], period?: string) => documents.filter((document) => !period || document.issueDate.slice(0, 7) === period);

export const documentsInAccountingPeriod = (documents: BusinessDocument[], period?: string) => documents.filter((document) => {
  if (document.kind !== 'invoice' && document.kind !== 'credit') return false;
  if (document.status === 'Brouillon') return false;
  return documentsInPeriod([document], period).length > 0 || (document.payments ?? []).some((payment) => !period || payment.date.slice(0, 7) === period);
});

const entry = (input: Partial<AccountingEntry> & Pick<AccountingEntry, 'groupId' | 'journalCode' | 'journalLib' | 'entryDate' | 'accountNumber' | 'accountLabel' | 'pieceRef' | 'pieceDate' | 'label' | 'debit' | 'credit'>): AccountingEntry => ({
  entryNumber: '',
  auxNumber: '',
  auxLabel: '',
  letter: '',
  letterDate: '',
  validDate: input.entryDate,
  currencyAmount: round(Math.max(input.debit, input.credit)),
  currency: 'EUR',
  ...input,
  debit: round(input.debit),
  credit: round(input.credit),
});

export const buildAccountingEntries = (documents: BusinessDocument[], company: Company, period?: string) => {
  const entries: AccountingEntry[] = [];
  const warnings: string[] = [];
  const ordered = [...documents].sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number));
  ordered.forEach((document) => {
    if (document.kind !== 'invoice' && document.kind !== 'credit') return;
    if (document.status === 'Brouillon') return;
    const inPeriod = documentsInPeriod([document], period).length > 0;
    const payments = document.payments ?? [];
    if (inPeriod && document.status === 'Payée' && payments.length === 0) warnings.push(`Historique de règlement absent pour ${document.number} : lettrage à vérifier.`);
    if (inPeriod) {
      const amounts = totals(document);
      const creditNote = document.kind === 'credit';
      const label = `${creditNote ? 'Avoir' : 'Facture'} ${document.number} · ${document.partyName}`;
      const common = {
        groupId: `document:${document.id}`,
        journalCode: company.salesJournal,
        journalLib: 'Ventes',
        entryDate: document.issueDate,
        pieceRef: document.number,
        pieceDate: document.issueDate,
        label,
      };
      entries.push(entry({ ...common, accountNumber: company.customerAccount, accountLabel: 'Clients', auxNumber: document.partyId, auxLabel: document.partyName, debit: creditNote ? 0 : amounts.total, credit: creditNote ? amounts.total : 0 }));
      entries.push(entry({ ...common, accountNumber: company.salesAccount, accountLabel: 'Ventes de prestations', debit: creditNote ? amounts.subtotal : 0, credit: creditNote ? 0 : amounts.subtotal }));
      if (amounts.vat > 0) entries.push(entry({ ...common, accountNumber: company.vatAccount, accountLabel: 'TVA collectée', debit: creditNote ? amounts.vat : 0, credit: creditNote ? 0 : amounts.vat }));
    }
    if (document.kind === 'invoice') {
      payments.forEach((payment) => {
        if (period && payment.date.slice(0, 7) !== period) return;
        const common = {
          groupId: `payment:${payment.id}`,
          journalCode: company.bankJournal,
          journalLib: 'Banque',
          entryDate: payment.date,
          pieceRef: document.number,
          pieceDate: payment.date,
          label: `Règlement ${document.number} · ${document.partyName}`,
        };
        entries.push(entry({ ...common, accountNumber: company.bankAccount, accountLabel: 'Banque', debit: payment.amount, credit: 0 }));
        entries.push(entry({ ...common, accountNumber: company.customerAccount, accountLabel: 'Clients', auxNumber: document.partyId, auxLabel: document.partyName, letter: `A${document.number}`, letterDate: payment.date, debit: 0, credit: payment.amount }));
      });
    }
  });

  entries.sort((a, b) => a.entryDate.localeCompare(b.entryDate) || a.journalCode.localeCompare(b.journalCode) || a.groupId.localeCompare(b.groupId) || a.accountNumber.localeCompare(b.accountNumber));
  const counters = new Map<string, number>();
  const groupNumbers = new Map<string, string>();
  entries.forEach((item) => {
    const key = `${item.journalCode}:${item.groupId}`;
    if (!groupNumbers.has(key)) {
      const next = (counters.get(item.journalCode) ?? 0) + 1;
      counters.set(item.journalCode, next);
      groupNumbers.set(key, `${item.journalCode}${String(next).padStart(4, '0')}`);
    }
    item.entryNumber = groupNumbers.get(key)!;
  });
  return { entries, warnings };
};

export const validateAccountingEntries = (entries: AccountingEntry[]) => {
  const groups = new Map<string, { debit: number; credit: number; journalCode: string; entryDate: string; pieceRef: string }>();
  const errors: string[] = [];
  entries.forEach((item) => {
    const reference = item.pieceRef || item.entryNumber || 'sans référence';
    if (!item.entryNumber.trim() || !item.journalCode.trim() || !item.journalLib.trim() || !item.accountLabel.trim() || !item.pieceRef.trim() || !item.label.trim()) errors.push(`Ligne comptable incomplète pour ${reference}.`);
    if (!/^\d{6,10}$/.test(item.accountNumber)) errors.push(`Compte comptable invalide pour ${reference}.`);
    if (!isValidDate(item.entryDate) || !isValidDate(item.pieceDate) || !isValidDate(item.validDate)) errors.push(`Date comptable invalide pour ${reference}.`);
    if (!Number.isFinite(item.debit) || !Number.isFinite(item.credit) || item.debit < 0 || item.credit < 0 || (item.debit > 0) === (item.credit > 0)) errors.push(`Débit ou crédit invalide pour ${reference}.`);
    if (Boolean(item.auxNumber) !== Boolean(item.auxLabel)) errors.push(`Compte auxiliaire incomplet pour ${reference}.`);
    if (item.letter && !isValidDate(item.letterDate)) errors.push(`Date de lettrage invalide pour ${reference}.`);
    const current = groups.get(item.entryNumber) ?? { debit: 0, credit: 0, journalCode: item.journalCode, entryDate: item.entryDate, pieceRef: item.pieceRef };
    if (current.journalCode !== item.journalCode || current.entryDate !== item.entryDate || current.pieceRef !== item.pieceRef) errors.push(`Écriture ${item.entryNumber || reference} incohérente.`);
    current.debit = round(current.debit + (Number.isFinite(item.debit) ? item.debit : 0));
    current.credit = round(current.credit + (Number.isFinite(item.credit) ? item.credit : 0));
    groups.set(item.entryNumber, current);
  });
  const unbalanced = [...groups.entries()].filter(([, amounts]) => Math.abs(amounts.debit - amounts.credit) > 0.001).map(([entryNumber]) => entryNumber);
  const totalDebit = round(entries.reduce((sum, item) => sum + (Number.isFinite(item.debit) ? item.debit : 0), 0));
  const totalCredit = round(entries.reduce((sum, item) => sum + (Number.isFinite(item.credit) ? item.credit : 0), 0));
  return { balanced: unbalanced.length === 0 && Math.abs(totalDebit - totalCredit) <= 0.001, totalDebit, totalCredit, unbalanced, errors: [...new Set(errors)] };
};

export const accountingExportError = (documents: BusinessDocument[], company: Company, period?: string) => {
  const settingsError = accountingSettingsError(company);
  if (settingsError) return settingsError;
  if (period && !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return 'La période comptable est invalide.';
  const relevant = documentsInAccountingPeriod(documents, period);
  const numbers = new Set<string>();
  const paymentIds = new Set<string>();
  for (const document of relevant) {
    if (!document.number.trim() || !document.partyId.trim() || !document.partyName.trim() || !isValidDate(document.issueDate)) return `Références incomplètes pour le document ${document.id}.`;
    if (numbers.has(document.number)) return `Numéro de pièce dupliqué : ${document.number}.`;
    numbers.add(document.number);
    if (document.lines.length === 0) return `Aucune ligne sur le document ${document.number}.`;
    if (document.lines.some((line) => !Number.isFinite(line.quantity) || !Number.isFinite(line.unitPrice) || !Number.isFinite(line.vatRate) || line.vatRate < 0)) return `Montants invalides sur le document ${document.number}.`;
    const amounts = totals(document);
    if (amounts.subtotal < 0 || amounts.vat < 0 || amounts.total <= 0) return `Total invalide sur le document ${document.number}.`;
    if (document.kind === 'invoice') {
      const payments = document.payments ?? [];
      let paymentTotal = 0;
      for (const payment of payments) {
        if (!payment.id?.trim() || paymentIds.has(payment.id)) return `Identifiant de règlement invalide ou dupliqué sur ${document.number}.`;
        paymentIds.add(payment.id);
        if (!isValidDate(payment.date) || !Number.isFinite(payment.amount) || payment.amount <= 0) return `Règlement invalide sur ${document.number}.`;
        paymentTotal = round(paymentTotal + payment.amount);
      }
      if (paymentTotal > amounts.total + 0.001) return `Règlements supérieurs au total de ${document.number}.`;
      if (document.status === 'Payée' && payments.length > 0 && Math.abs(paymentTotal - amounts.total) > 0.001) return `Le total des règlements ne correspond pas à la facture payée ${document.number}.`;
    }
  }
  const { entries } = buildAccountingEntries(documents, company, period);
  if (entries.length === 0) return 'Aucune écriture comptable sur cette période.';
  const validation = validateAccountingEntries(entries);
  if (validation.errors.length > 0) return validation.errors[0];
  if (!validation.balanced) return `Écritures déséquilibrées : ${validation.unbalanced.join(', ')}.`;
  return '';
};

const csvCell = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
const serialize = (rows: unknown[][], separator: string) => `\uFEFF${rows.map((row) => row.map(csvCell).join(separator)).join('\r\n')}`;
const assertExportable = (documents: BusinessDocument[], company: Company, period?: string) => {
  const error = accountingExportError(documents, company, period);
  if (error) throw new Error(error);
};

export const documentsToFec = (documents: BusinessDocument[], company: Company, period?: string) => {
  assertExportable(documents, company, period);
  const { entries } = buildAccountingEntries(documents, company, period);
  const header = ['JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib', 'CompAuxNum', 'CompAuxLib', 'PieceRef', 'PieceDate', 'EcritureLib', 'Debit', 'Credit', 'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise'];
  const rows = entries.map((item) => [item.journalCode, item.journalLib, item.entryNumber, compactDate(item.entryDate), item.accountNumber, item.accountLabel, item.auxNumber, item.auxLabel, item.pieceRef, compactDate(item.pieceDate), item.label, item.debit.toFixed(2), item.credit.toFixed(2), item.letter, item.letterDate ? compactDate(item.letterDate) : '', compactDate(item.validDate), item.currencyAmount.toFixed(2), item.currency]);
  return serialize([header, ...rows], '\t');
};

export const documentsToAccountingCsv = (documents: BusinessDocument[], company: Company, format: AccountingExportFormat, period?: string) => {
  assertExportable(documents, company, period);
  const { entries } = buildAccountingEntries(documents, company, period);
  const headers = {
    Sage: ['Journal', 'Date', 'Compte', 'Auxiliaire', 'EcritureNum', 'Piece', 'Libelle', 'Debit', 'Credit'],
    Cegid: ['JournalCode', 'EcritureDate', 'CompteNum', 'CompAuxNum', 'EcritureNum', 'PieceRef', 'EcritureLib', 'Debit', 'Credit'],
    EBP: ['Journal', 'Date', 'Compte', 'EcritureNum', 'Piece', 'Libelle', 'Debit', 'Credit'],
  };
  const rows = entries.map((item) => {
    const values = [item.journalCode, compactDate(item.entryDate), item.accountNumber, item.auxNumber, item.entryNumber, item.pieceRef, item.label, item.debit.toFixed(2), item.credit.toFixed(2)];
    return format === 'EBP' ? [values[0], values[1], values[2], values[4], values[5], values[6], values[7], values[8]] : values;
  });
  return serialize([headers[format], ...rows], ';');
};
