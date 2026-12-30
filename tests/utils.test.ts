import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { documentToUbl, documentsToCsv, documentsToFec, documentTotals } from '../src/lib/utils';

describe('calculs de facturation', () => {
  it('calcule le HT, la TVA et le TTC ligne par ligne', () => {
    const document = demoData.documents.find((item) => item.id === 'doc-1')!;
    expect(documentTotals(document)).toEqual({ subtotal: 2500, vat: 500, total: 3000 });
  });

  it('gère les lignes à TVA zéro sans arrondir le total', () => {
    const document = demoData.documents.find((item) => item.id === 'doc-4')!;
    expect(documentTotals(document)).toEqual({ subtotal: 1600, vat: 0, total: 1600 });
  });
});

describe('exports comptables', () => {
  it('produit un CSV UTF-8 avec les références et les montants', () => {
    const csv = documentsToCsv([demoData.documents[0]]);
    expect(csv.charCodeAt(0)).toBe(0xFEFF);
    expect(csv).toContain('FAC-2026-0048');
    expect(csv).toContain('"3000.00"');
    expect(csv).toContain('\r\n');
  });

  it('équilibre les débits et crédits de chaque écriture FEC', () => {
    const fec = documentsToFec(demoData.documents);
    const lines = fec.slice(1).trim().split('\r\n').map((line) => line.split('\t').map((cell) => cell.replaceAll('"', '')));
    const header = lines.shift()!;
    const debitIndex = header.indexOf('Debit');
    const creditIndex = header.indexOf('Credit');
    const entryIndex = header.indexOf('EcritureNum');
    const entries = new Map<string, { debit: number; credit: number }>();
    lines.forEach((line) => {
      const current = entries.get(line[entryIndex]) ?? { debit: 0, credit: 0 };
      current.debit += Number(line[debitIndex]);
      current.credit += Number(line[creditIndex]);
      entries.set(line[entryIndex], current);
    });
    expect(entries.size).toBeGreaterThan(0);
    entries.forEach((entry) => expect(entry.debit).toBeCloseTo(entry.credit, 2));
  });

  it('génère un XML UBL avec les totaux de la facture', () => {
    const xml = documentToUbl(demoData.documents[0], demoData.company, demoData.parties[0]);
    expect(xml).toContain('<cbc:ID>FAC-2026-0048</cbc:ID>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">3000.00</cbc:PayableAmount>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">500.00</cbc:TaxAmount>');
  });

  it('échappe les données métier dans le XML', () => {
    const document = { ...demoData.documents[0], partyName: 'Client <Test> & Co', lines: [{ ...demoData.documents[0].lines[0], description: 'Prestation <VIP> & "sur mesure"' }] };
    const xml = documentToUbl(document, demoData.company, { ...demoData.parties[0], name: document.partyName });
    expect(xml).toContain('Client &lt;Test&gt; &amp; Co');
    expect(xml).toContain('Prestation &lt;VIP&gt; &amp; &quot;sur mesure&quot;');
    expect(xml).not.toContain('Prestation <VIP>');
  });
});
