import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { documentToUbl, documentsToCsv, documentTotals } from '../src/lib/utils';
import { companySetupError, getBillableParties, getPageLabels, normalizeCompany } from '../src/lib/workspace';
import type { Company } from '../src/types';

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

  it('génère un XML UBL avec les totaux de la facture', () => {
    const xml = documentToUbl(demoData.documents[0], demoData.company, demoData.parties[0]);
    expect(xml).toContain('<cbc:ID>FAC-2026-0048</cbc:ID>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="EUR">3000.00</cbc:PayableAmount>');
    expect(xml).toContain('<cbc:TaxAmount currencyID="EUR">500.00</cbc:TaxAmount>');
  });

  it('propage les catégories, motifs et sous-totaux de TVA dans le XML UBL', () => {
    const source = demoData.documents.find((item) => item.id === 'doc-4')!;
    const document = { ...source, notes: '', lines: [{ ...source.lines[0], vatCategory: 'AE' as const, vatExemptionReason: 'Autoliquidation <preneur>' }] };
    const xml = documentToUbl(document, demoData.company, demoData.parties.find((party) => party.id === document.partyId));
    expect(xml).toContain('<cbc:ID>AE</cbc:ID><cbc:Percent>0</cbc:Percent><cbc:TaxExemptionReason>Autoliquidation &lt;preneur&gt;</cbc:TaxExemptionReason>');
    expect(xml).toContain('<cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">1600.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>');
    expect(xml).not.toContain('article 293 B');
  });

  it('référence la facture d’origine dans l’UBL et refuse un avoir orphelin', () => {
    const origin = demoData.documents[0];
    const credit = { ...origin, id: 'doc-credit', kind: 'credit' as const, number: 'AV-2027-0001', status: 'Avoir' as const, issueDate: '2027-01-15', dueDate: '2027-02-14', originDocumentId: origin.id };
    const xml = documentToUbl(credit, demoData.company, demoData.parties[0], origin);
    expect(xml).toContain('<cbc:InvoiceTypeCode>381</cbc:InvoiceTypeCode>');
    expect(xml).toContain('<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>FAC-2026-0048</cbc:ID><cbc:IssueDate>2026-12-28</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>');
    expect(() => documentToUbl({ ...credit, originDocumentId: undefined }, demoData.company, demoData.parties[0])).toThrow(/facture d’origine/);
  });

  it('refuse une ligne UBL à 0 % sans catégorie ou motif complet', () => {
    const source = demoData.documents.find((item) => item.id === 'doc-4')!;
    expect(() => documentToUbl({ ...source, lines: [{ ...source.lines[0], vatCategory: undefined, vatExemptionReason: '' }] }, demoData.company)).toThrow(/catégorie E ou AE/);
    expect(() => documentToUbl({ ...source, lines: [{ ...source.lines[0], vatExemptionReason: '' }] }, demoData.company)).toThrow(/motif juridique/);
  });

  it('échappe les données métier dans le XML', () => {
    const document = { ...demoData.documents[0], partyName: 'Client <Test> & Co', lines: [{ ...demoData.documents[0].lines[0], description: 'Prestation <VIP> & "sur mesure"' }] };
    const xml = documentToUbl(document, demoData.company, { ...demoData.parties[0], name: document.partyName });
    expect(xml).toContain('Client &lt;Test&gt; &amp; Co');
    expect(xml).toContain('Prestation &lt;VIP&gt; &amp; &quot;sur mesure&quot;');
    expect(xml).not.toContain('Prestation <VIP>');
  });
});

describe('paramétrage de l’espace de travail', () => {
  it('conserve la compatibilité avec les anciennes configurations locales', () => {
    const company = normalizeCompany({ name: 'Ancienne structure' } as Company);
    expect(company.profile).toBe('business');
    expect(company.setupCompleted).toBe(true);
    expect(company.ownerName).toBe('Responsable');
    expect(company.retentionYears).toBe(3);
  });

  it('utilise des libellés distincts pour les patients et les clients payeurs', () => {
    const labels = getPageLabels({ ...demoData.company, profile: 'paramedical' });
    expect(labels.patients).toBe('Patients');
    expect(labels.clients).toBe('Clients & payeurs');
  });

  it('réserve les patients au profil paramédical dans les destinataires', () => {
    const patient = { ...demoData.parties[0], id: 'patient-1', kind: 'patient' as const };
    const data = { ...demoData, parties: [patient, ...demoData.parties] };
    const paramedical = { ...data, company: { ...data.company, profile: 'paramedical' as const } };
    const business = { ...data, company: { ...data.company, profile: 'business' as const } };
    expect(getBillableParties(paramedical).some((party) => party.id === 'patient-1')).toBe(true);
    expect(getBillableParties(business).some((party) => party.id === 'patient-1')).toBe(false);
  });

  it('exige la profession et les informations essentielles au paramétrage', () => {
    const company = { ...demoData.company, profile: 'paramedical' as const, setupCompleted: true, ownerName: 'Alex Martin', profession: '' };
    expect(companySetupError(company)).toContain('profession');
    expect(companySetupError({ ...company, profession: 'Infirmier' })).toBe('');
  });
});
