import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { computeFiscalTotals, computeVatBreakdown, creditOriginError, documentFiscalError, documentLineErrors, documentVatNotes, roundMoney, validIsoDate, vatCategoryForLine } from '../src/lib/fiscal';
import type { BusinessDocument, DocumentLine } from '../src/types';

const line = (values: Partial<DocumentLine> = {}): DocumentLine => ({
  id: 'line-1',
  description: 'Prestation',
  quantity: 1,
  unitPrice: 100,
  vatRate: 20,
  ...values,
});

const invoice = () => JSON.parse(JSON.stringify(demoData.documents[0])) as BusinessDocument;
const credit = () => ({
  ...invoice(),
  id: 'doc-credit',
  kind: 'credit' as const,
  number: 'AV-2027-0001',
  status: 'Avoir' as const,
  issueDate: '2027-01-15',
  dueDate: '2027-02-14',
  originDocumentId: 'doc-1',
});

describe('catégories de TVA et motifs juridiques', () => {
  it('conserve la catégorie S implicite des anciennes lignes à TVA positive', () => {
    const legacy = line({ vatCategory: undefined });
    expect(vatCategoryForLine(legacy)).toBe('S');
    expect(documentLineErrors(legacy, 0)).toEqual([]);
  });

  it('refuse une catégorie d’exonération ou un motif sur un taux positif', () => {
    expect(documentLineErrors(line({ vatCategory: 'E' }), 0).join(' ')).toContain('catégorie S est requise');
    expect(documentLineErrors(line({ vatExemptionReason: 'Motif interdit' }), 0).join(' ')).toContain('réservé aux catégories E ou AE');
  });

  it.each(['E', 'AE'] as const)('accepte la catégorie %s à 0 % uniquement avec un motif de 255 caractères maximum', (vatCategory) => {
    expect(documentLineErrors(line({ vatRate: 0, vatCategory, vatExemptionReason: '' }), 0).join(' ')).toContain('motif juridique est requis');
    expect(documentLineErrors(line({ vatRate: 0, vatCategory, vatExemptionReason: 'x'.repeat(255) }), 0)).toEqual([]);
    expect(documentLineErrors(line({ vatRate: 0, vatCategory, vatExemptionReason: 'x'.repeat(256) }), 0).join(' ')).toContain('255 caractères');
  });

  it('ne déduit jamais une catégorie à 0 % à partir du seul taux', () => {
    const errors = documentLineErrors(line({ vatRate: 0, vatCategory: undefined }), 0).join(' ');
    expect(errors).toContain('choisis explicitement la catégorie E ou AE');
    expect(vatCategoryForLine(line({ vatRate: 0 }))).toBe('');
  });

  it('regroupe les bases par catégorie et taux en conservant les motifs distincts', () => {
    const taxes = computeVatBreakdown([
      line({ id: 's20', unitPrice: 100, vatRate: 20 }),
      line({ id: 's10', unitPrice: 50, vatRate: 10 }),
      line({ id: 'e1', unitPrice: 25, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Motif E1' }),
      line({ id: 'e2', unitPrice: 25, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Motif E2' }),
      line({ id: 'e1-bis', unitPrice: 5, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Motif E1' }),
      line({ id: 'ae', unitPrice: 10, vatRate: 0, vatCategory: 'AE', vatExemptionReason: 'Autoliquidation' }),
    ]);
    expect(taxes).toEqual([
      { category: 'AE', rate: 0, basis: 10, amount: 0, exemptionReason: 'Autoliquidation' },
      { category: 'E', rate: 0, basis: 55, amount: 0, exemptionReason: 'Motif E1 ; Motif E2' },
      { category: 'S', rate: 10, basis: 50, amount: 5, exemptionReason: '' },
      { category: 'S', rate: 20, basis: 100, amount: 20, exemptionReason: '' },
    ]);
  });

  it('calcule les totaux fiscaux arrondis et le solde', () => {
    const document = {
      ...invoice(),
      lines: [
        line({ id: 's20', unitPrice: 100, vatRate: 20 }),
        line({ id: 's10', unitPrice: 50, vatRate: 10 }),
        line({ id: 'e', unitPrice: 25, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Exonération' }),
      ],
      payments: [{ id: 'payment-1', amount: 50, date: '2027-01-01', method: 'Virement', reference: '', createdAt: '2027-01-01T00:00:00Z' }],
    };
    expect(computeFiscalTotals(document)).toMatchObject({ subtotal: 175, vat: 25, total: 200, paid: 50, due: 150, lineAmounts: [100, 50, 25] });
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(-0.001)).toBe(0);
  });

  it('reprend seulement les motifs saisis sans ajouter automatiquement l’article 293 B', () => {
    expect(documentVatNotes({ ...invoice(), lines: [line({ vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Motif personnalisé' })] })).toBe('TVA E : Motif personnalisé');
    expect(documentVatNotes({ ...invoice(), lines: [line({ vatRate: 0 })] })).toBe('TVA à 0 % : catégorie et motif à compléter.');
    expect(documentVatNotes(invoice())).toBe('');
  });
});

describe('référence obligatoire des avoirs', () => {
  it('accepte une facture émise, du même client et antérieure à l’avoir', () => {
    expect(creditOriginError(credit(), invoice())).toBe('');
    expect(documentFiscalError(credit(), invoice())).toBe('');
  });

  it('exige une référence et une facture d’origine résolue', () => {
    expect(creditOriginError({ ...credit(), originDocumentId: undefined })).toContain('requise');
    expect(creditOriginError(credit())).toContain('introuvable');
  });

  it('refuse l’auto-référence, un brouillon, un devis et un client différent', () => {
    expect(creditOriginError({ ...credit(), id: 'doc-1' }, invoice())).toContain('propre document');
    expect(creditOriginError(credit(), { ...invoice(), status: 'Brouillon' })).toContain('facture émise');
    expect(creditOriginError(credit(), { ...invoice(), kind: 'quote' })).toContain('facture émise');
    expect(creditOriginError(credit(), { ...invoice(), partyId: 'party-2' })).toContain('même client');
    expect(creditOriginError({ ...credit(), partyId: '' }, { ...invoice(), partyId: '' })).toBe('');
    expect(creditOriginError({ ...credit(), partyId: '', partyName: 'Autre client' }, { ...invoice(), partyId: '' })).toContain('même client');
  });

  it('contrôle les dates et réserve la référence aux avoirs', () => {
    expect(creditOriginError({ ...credit(), issueDate: '2026-01-01' }, invoice())).toContain('postérieure');
    expect(creditOriginError({ ...credit(), issueDate: '2027-02-30' }, invoice())).toContain('dates');
    expect(creditOriginError({ ...invoice(), originDocumentId: 'doc-1' }, invoice())).toContain('réservée aux avoirs');
    expect(validIsoDate('2028-02-29')).toBe(true);
    expect(validIsoDate('2027-02-29')).toBe(false);
  });
});
