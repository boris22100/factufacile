import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { createDocumentPdf } from '../src/lib/pdf';

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

describe('génération PDF des documents', () => {
  it('produit un PDF A4 avec une table xref et des offsets cohérents', () => {
    const bytes = createDocumentPdf({ document: demoData.documents[0], company: demoData.company, customer: demoData.parties[0] });
    const pdf = latin1(bytes);
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf).toContain('/MediaBox [0 0 595 842]');
    expect(pdf).toContain('/Type /Catalog');
    expect(pdf).toContain('(FAC-2026-0048) Tj');
    expect(pdf).toContain('(Total TTC) Tj');
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    const xrefOffset = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(xrefOffset, xrefOffset + 4)).toBe('xref');
    const firstObjectOffset = Number(/xref\n0 \d+\n0000000000 65535 f \n(\d{10}) 00000 n/.exec(pdf)?.[1]);
    expect(pdf.slice(firstObjectOffset, firstObjectOffset + 8)).toBe('1 0 obj\n');
  });

  it('encode les accents et échappe les caractères spéciaux PDF', () => {
    const document = {
      ...demoData.documents[0],
      partyName: 'Client (Test) \\ & Co',
      lines: [{ ...demoData.documents[0].lines[0], description: 'Prestation été · "VIP"' }],
    };
    const pdf = latin1(createDocumentPdf({ document, company: demoData.company, customer: { ...demoData.parties[0], name: document.partyName } }));
    expect(pdf).toContain('Prestation été · "VIP"');
    expect(pdf).toContain('Client \\(Test\\) \\\\ & Co');
  });

  it('ajoute le réglé et le solde lorsque le résumé de paiement est fourni', () => {
    const pdf = latin1(createDocumentPdf({
      document: demoData.documents[0],
      company: demoData.company,
      customer: demoData.parties[0],
      paymentSummary: { paid: 1000, balance: 2000 },
    }));
    expect(pdf).toContain('(Déjà réglé) Tj');
    expect(pdf).toContain('(Reste à payer) Tj');
  });

  it('réserve les pénalités de retard et les soldes aux factures', () => {
    const quote = demoData.documents.find((document) => document.kind === 'quote')!;
    const pdf = latin1(createDocumentPdf({ document: quote, company: demoData.company, customer: demoData.parties[0] }));
    expect(pdf).not.toContain('Indemnité forfaitaire');
    expect(pdf).not.toContain('Reste à payer');
  });

  it('n’ajoute pas automatiquement la mention de franchise en base', () => {
    const invoice = latin1(createDocumentPdf({ document: demoData.documents[0], company: demoData.company, customer: demoData.parties[0] }));
    expect(invoice).not.toContain('article 293 B');
    const source = demoData.documents.find((item) => item.id === 'doc-4')!;
    const document = { ...source, notes: '', lines: [{ ...source.lines[0], vatExemptionReason: 'Motif E' }] };
    const pdf = latin1(createDocumentPdf({ document, company: demoData.company }));
    expect(pdf).toContain('TVA E : Motif E');
    expect(pdf).not.toContain('article 293 B');
  });

  it('imprime la référence de la facture d’origine d’un avoir', () => {
    const origin = demoData.documents[0];
    const credit = { ...origin, id: 'doc-credit', kind: 'credit' as const, number: 'AV-2027-0001', status: 'Avoir' as const, issueDate: '2027-01-15', originDocumentId: origin.id };
    const pdf = latin1(createDocumentPdf({ document: credit, company: demoData.company, customer: demoData.parties[0], originDocument: origin }));
    expect(pdf).toContain('(AV-2027-0001) Tj');
    expect(pdf).toContain('FAC-2026-0048');
  });

  it('pagine les documents avec de nombreuses lignes', () => {
    const document = {
      ...demoData.documents[0],
      lines: Array.from({ length: 80 }, (_, index) => ({
        ...demoData.documents[0].lines[0],
        id: `line-${index}`,
        description: `Prestation numéro ${index} avec une description détaillée`,
      })),
    };
    const pdf = latin1(createDocumentPdf({ document, company: demoData.company, customer: demoData.parties[0] }));
    const count = Number(/\/Count (\d+)/.exec(pdf)?.[1]);
    expect(count).toBeGreaterThan(1);
    expect(pdf).toContain(`(Page 1 / ${count}) Tj`);
    expect(pdf).toContain(`(Page ${count} / ${count}) Tj`);
  });
});
