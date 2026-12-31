import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { accountingExportError, accountingSettingsError, buildAccountingEntries, documentsToAccountingCsv, documentsToFec, validateAccountingEntries } from '../src/lib/accounting';
import type { BusinessDocument, Company } from '../src/types';

const company: Company = { ...demoData.company };
const invoice: BusinessDocument = {
  ...demoData.documents[0],
  id: 'invoice-1',
  number: 'FAC-2026-0001',
  partyId: 'party-1',
  partyName: 'Maison Lambert',
  issueDate: '2026-01-15',
  dueDate: '2026-02-14',
  status: 'Envoyée',
  lines: [{ id: 'line-1', description: 'Prestation', quantity: 1, unitPrice: 100, vatRate: 20 }],
  payments: [],
};
const paidInvoice: BusinessDocument = {
  ...invoice,
  payments: [{ id: 'payment-1', amount: 50, date: '2026-02-01', method: 'Virement', reference: 'TR-1', createdAt: '2026-02-01T10:00:00Z' }],
};
const cells = (line: string, separator: string) => line.split(separator).map((cell) => cell.slice(1, -1).replaceAll('""', '"'));

describe('moteur des écritures comptables', () => {
  it('équilibre une facture avec les comptes et le journal configurés', () => {
    const configured = { ...company, customerAccount: '411001', salesAccount: '707001', vatAccount: '445711', bankAccount: '512001', salesJournal: 'VE', bankJournal: 'BA' };
    const { entries, warnings } = buildAccountingEntries([invoice], configured, '2026-01');
    const validation = validateAccountingEntries(entries);
    expect(warnings).toEqual([]);
    expect(entries).toHaveLength(3);
    expect(new Set(entries.map((entry) => entry.entryNumber))).toEqual(new Set(['VE0001']));
    expect(entries.find((entry) => entry.accountNumber === '411001')).toMatchObject({ debit: 120, credit: 0, auxNumber: 'party-1' });
    expect(entries.find((entry) => entry.accountNumber === '707001')).toMatchObject({ debit: 0, credit: 100 });
    expect(entries.find((entry) => entry.accountNumber === '445711')).toMatchObject({ debit: 0, credit: 20 });
    expect(validation).toMatchObject({ balanced: true, totalDebit: 120, totalCredit: 120, unbalanced: [], errors: [] });
  });

  it('comptabilise un règlement partiel dans le journal de banque à sa propre date', () => {
    const { entries } = buildAccountingEntries([paidInvoice], company, '2026-02');
    expect(entries).toHaveLength(2);
    expect(entries.every((entry) => entry.journalCode === 'BQ' && entry.entryNumber === 'BQ0001' && entry.entryDate === '2026-02-01')).toBe(true);
    expect(entries.find((entry) => entry.accountNumber === company.bankAccount)).toMatchObject({ debit: 50, credit: 0 });
    expect(entries.find((entry) => entry.accountNumber === company.customerAccount)).toMatchObject({ debit: 0, credit: 50, letter: 'AFAC-2026-0001', letterDate: '2026-02-01' });
    expect(validateAccountingEntries(entries).balanced).toBe(true);
  });

  it('filtre séparément les dates de facture et les dates de règlement', () => {
    const january = buildAccountingEntries([paidInvoice], company, '2026-01').entries;
    const february = buildAccountingEntries([paidInvoice], company, '2026-02').entries;
    expect(january).toHaveLength(3);
    expect(january.every((entry) => entry.journalCode === 'VT')).toBe(true);
    expect(february).toHaveLength(2);
    expect(february.every((entry) => entry.journalCode === 'BQ')).toBe(true);
  });

  it('inverse le débit et le crédit pour un avoir', () => {
    const creditNote: BusinessDocument = { ...invoice, id: 'credit-1', kind: 'credit', number: 'AV-2026-0001', status: 'Avoir' };
    const { entries } = buildAccountingEntries([creditNote], company, '2026-01');
    expect(entries.find((entry) => entry.accountNumber === company.customerAccount)).toMatchObject({ debit: 0, credit: 120 });
    expect(entries.find((entry) => entry.accountNumber === company.salesAccount)).toMatchObject({ debit: 100, credit: 0 });
    expect(entries.find((entry) => entry.accountNumber === company.vatAccount)).toMatchObject({ debit: 20, credit: 0 });
    expect(validateAccountingEntries(entries).balanced).toBe(true);
  });

  it('signale une ancienne facture payée sans inventer son règlement', () => {
    const paidWithoutHistory: BusinessDocument = { ...invoice, status: 'Payée', payments: [] };
    const { entries, warnings } = buildAccountingEntries([paidWithoutHistory], company, '2026-01');
    expect(entries.every((entry) => entry.journalCode === 'VT')).toBe(true);
    expect(warnings).toEqual(['Historique de règlement absent pour FAC-2026-0001 : lettrage à vérifier.']);
    expect(accountingExportError([paidWithoutHistory], company, '2026-01')).toBe('');
  });

  it('numérote séquentiellement chaque journal et partage le numéro entre ses lignes', () => {
    const second = { ...invoice, id: 'invoice-2', number: 'FAC-2026-0002', issueDate: '2026-01-16' };
    const { entries } = buildAccountingEntries([second, paidInvoice], company, '2026-01');
    const groups = new Map<string, Set<string>>();
    entries.forEach((entry) => groups.set(entry.groupId, new Set([...(groups.get(entry.groupId) ?? []), entry.entryNumber])));
    expect(groups.get('document:invoice-1')).toEqual(new Set(['VT0001']));
    expect(groups.get('document:invoice-2')).toEqual(new Set(['VT0002']));
  });

  it('détecte une écriture manuellement déséquilibrée', () => {
    const { entries } = buildAccountingEntries([invoice], company, '2026-01');
    const altered = entries.map((entry) => entry.accountNumber === company.salesAccount ? { ...entry, credit: 99 } : entry);
    const validation = validateAccountingEntries(altered);
    expect(validation.balanced).toBe(false);
    expect(validation.unbalanced).toEqual(['VT0001']);
  });
});

describe('formats et contrôles des exports', () => {
  it('produit un FEC UTF-8 de 18 colonnes avec CRLF et lettrage daté', () => {
    const fec = documentsToFec([paidInvoice], company);
    const lines = fec.slice(1).split('\r\n');
    const header = cells(lines[0], '\t');
    expect(header).toHaveLength(18);
    expect(header.slice(0, 5)).toEqual(['JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum']);
    expect(lines.every((line) => cells(line, '\t').length === 18)).toBe(true);
    expect(fec.replaceAll('\r\n', '')).not.toContain('\n');
    const paymentLine = lines.map((line) => cells(line, '\t')).find((line) => line[0] === 'BQ' && line[4] === company.customerAccount)!;
    expect(paymentLine[13]).toBe('AFAC-2026-0001');
    expect(paymentLine[14]).toBe('20260201');
  });

  it.each([
    ['Sage', ['Journal', 'Date', 'Compte', 'Auxiliaire', 'EcritureNum', 'Piece', 'Libelle', 'Debit', 'Credit']],
    ['Cegid', ['JournalCode', 'EcritureDate', 'CompteNum', 'CompAuxNum', 'EcritureNum', 'PieceRef', 'EcritureLib', 'Debit', 'Credit']],
    ['EBP', ['Journal', 'Date', 'Compte', 'EcritureNum', 'Piece', 'Libelle', 'Debit', 'Credit']],
  ] as const)('produit la trame %s avec les numéros d’écriture', (format, expectedHeader) => {
    const csv = documentsToAccountingCsv([paidInvoice], company, format);
    const lines = csv.slice(1).split('\r\n');
    expect(cells(lines[0], ';')).toEqual(expectedHeader);
    expect(csv).toContain('"VT0001"');
    expect(csv).toContain('"BQ0001"');
    expect(lines.every((line) => cells(line, ';').length === expectedHeader.length)).toBe(true);
  });

  it('valide les comptes, les journaux et leur distinction', () => {
    expect(accountingSettingsError({ ...company, customerAccount: '411' })).toBe('Les comptes comptables doivent contenir entre 6 et 10 chiffres.');
    expect(accountingSettingsError({ ...company, salesJournal: 'vt' })).toBe('Les journaux doivent contenir de 2 à 10 lettres majuscules ou chiffres.');
    expect(accountingSettingsError({ ...company, bankJournal: company.salesJournal })).toBe('Les journaux de ventes et de banque doivent être différents.');
  });

  it('bloque les périodes, numéros, références et règlements invalides', () => {
    expect(accountingExportError([invoice], company, '2026-13')).toBe('La période comptable est invalide.');
    expect(accountingExportError([invoice, { ...invoice, id: 'invoice-2' }], company, '2026-01')).toBe('Numéro de pièce dupliqué : FAC-2026-0001.');
    expect(accountingExportError([{ ...invoice, partyId: '' }], company, '2026-01')).toBe('Références incomplètes pour le document invoice-1.');
    expect(accountingExportError([{ ...invoice, payments: [{ ...paidInvoice.payments![0], amount: 0 }] }], company, '2026-01')).toBe('Règlement invalide sur FAC-2026-0001.');
    expect(accountingExportError([{ ...invoice, payments: [{ ...paidInvoice.payments![0], amount: 121 }] }], company, '2026-01')).toBe('Règlements supérieurs au total de FAC-2026-0001.');
    expect(accountingExportError([{ ...paidInvoice, status: 'Payée' }], company, '2026-01')).toBe('Le total des règlements ne correspond pas à la facture payée FAC-2026-0001.');
    expect(accountingExportError([], company, '2026-01')).toBe('Aucune écriture comptable sur cette période.');
    expect(() => documentsToFec([invoice], { ...company, salesAccount: 'invalid' }, '2026-01')).toThrow('Les comptes comptables');
  });
});
