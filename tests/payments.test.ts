import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { addDocumentPayment, buildPaymentReminder, getAmountPaid, getOutstandingBalance, paymentValidationError, refreshDocumentStatus } from '../src/lib/payments';
import { documentTotals, formatCurrency } from '../src/lib/utils';
import type { DocumentPayment } from '../src/types';

const payment = (amount: number, id = 'payment-1'): DocumentPayment => ({
  id,
  amount,
  date: '2026-12-31',
  method: 'Virement bancaire',
  reference: 'TEST-001',
  createdAt: '2026-12-31T10:00:00.000Z',
});

describe('suivi des paiements', () => {
  it('considère les anciennes factures payées comme soldées sans historique', () => {
    const document = demoData.documents.find((item) => item.id === 'doc-2')!;
    expect(getAmountPaid(document)).toBe(documentTotals(document).total);
    expect(getOutstandingBalance(document)).toBe(0);
  });

  it('enregistre un paiement partiel puis le solde final', () => {
    const document = demoData.documents[0];
    const partial = addDocumentPayment(document, payment(500));
    expect(partial.status).toBe('Envoyée');
    expect(getAmountPaid(partial)).toBe(500);
    expect(getOutstandingBalance(partial)).toBe(2500);
    expect(partial.paidAt).toBeUndefined();
    const completed = addDocumentPayment(partial, payment(2500, 'payment-2'));
    expect(completed.status).toBe('Payée');
    expect(getAmountPaid(completed)).toBe(3000);
    expect(getOutstandingBalance(completed)).toBe(0);
    expect(completed.paidAt).toBe('2026-12-31T10:00:00.000Z');
    expect(completed.payments).toHaveLength(2);
  });

  it('refuse les montants invalides et les trop-perçus', () => {
    const document = demoData.documents[0];
    expect(paymentValidationError(document, payment(0))).toContain('supérieur à zéro');
    expect(paymentValidationError(document, payment(3001))).toContain('dépasse le solde');
    expect(() => addDocumentPayment(document, payment(3001))).toThrow('dépasse le solde');
  });

  it('calcule le retard à partir de la date d’échéance et du solde', () => {
    const document = demoData.documents[0];
    expect(refreshDocumentStatus(document, '2027-01-27').status).toBe('Envoyée');
    expect(refreshDocumentStatus(document, '2027-01-28').status).toBe('En retard');
    const partial = addDocumentPayment(document, payment(500));
    expect(refreshDocumentStatus(partial, '2027-01-28').status).toBe('En retard');
    expect(getOutstandingBalance(refreshDocumentStatus(partial, '2027-01-28'))).toBe(2500);
  });

  it('prépare une relance avec le solde et les coordonnées', () => {
    const document = demoData.documents.find((item) => item.id === 'doc-3')!;
    const customer = demoData.parties.find((party) => party.id === document.partyId);
    const reminder = buildPaymentReminder(document, demoData.company, customer);
    expect(reminder.subject).toContain(document.number);
    expect(reminder.body).toContain(formatCurrency(getOutstandingBalance(document), 2));
    expect(reminder.mailto.startsWith(`mailto:${customer?.email}?subject=`)).toBe(true);
    expect(decodeURIComponent(reminder.mailto)).toContain(demoData.company.ownerName);
  });
});
