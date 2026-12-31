import type { BusinessDocument, Company, DocumentPayment, Party } from '../types';
import { documentTotals, formatCurrency, formatDate } from './utils';

const roundAmount = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export const getDocumentPayments = (document: BusinessDocument) => document.payments ?? [];

export const getAmountPaid = (document: BusinessDocument) => {
  const payments = getDocumentPayments(document);
  if (payments.length === 0 && document.status === 'Payée') return documentTotals(document).total;
  return roundAmount(payments.reduce((sum, payment) => sum + payment.amount, 0));
};

export const getOutstandingBalance = (document: BusinessDocument) => roundAmount(Math.max(0, documentTotals(document).total - getAmountPaid(document)));

export const refreshDocumentStatus = (document: BusinessDocument, today = new Date().toISOString().slice(0, 10)): BusinessDocument => {
  if (document.kind !== 'invoice' || document.status === 'Brouillon' || document.status === 'Payée') return document;
  const paid = getAmountPaid(document);
  const balance = getOutstandingBalance(document);
  if (paid > 0 && balance === 0) {
    const latestPayment = [...getDocumentPayments(document)].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
    return { ...document, status: 'Payée', paidAt: document.paidAt ?? latestPayment?.createdAt };
  }
  if (document.status === 'Envoyée' && balance > 0 && document.dueDate < today) return { ...document, status: 'En retard' };
  if (document.status === 'En retard' && document.dueDate >= today) return { ...document, status: 'Envoyée' };
  return document;
};

export const paymentValidationError = (document: BusinessDocument, payment: DocumentPayment) => {
  if (document.kind !== 'invoice') return 'Les paiements sont réservés aux factures.';
  if (document.status === 'Brouillon') return 'Émettez la facture avant d’enregistrer un paiement.';
  if (!payment.id || !payment.date) return 'La date du paiement est requise.';
  if (!Number.isFinite(payment.amount) || payment.amount <= 0) return 'Le montant doit être supérieur à zéro.';
  if (roundAmount(payment.amount) > getOutstandingBalance(document) + 0.001) return 'Le montant dépasse le solde restant de la facture.';
  return '';
};

export const addDocumentPayment = (document: BusinessDocument, payment: DocumentPayment): BusinessDocument => {
  const validationError = paymentValidationError(document, payment);
  if (validationError) throw new Error(validationError);
  const payments = [...getDocumentPayments(document), payment];
  const paid = roundAmount(getAmountPaid(document) + payment.amount);
  const total = documentTotals(document).total;
  const isPaid = paid >= total - 0.001;
  return {
    ...document,
    payments,
    status: isPaid ? 'Payée' : document.status,
    paidAt: isPaid ? payment.createdAt : document.paidAt,
  };
};

export const buildPaymentReminder = (document: BusinessDocument, company: Company, customer?: Party) => {
  const balance = getOutstandingBalance(document);
  const subject = `Relance facture ${document.number} – ${company.name}`;
  const body = [
    `Bonjour ${customer?.contact || document.partyName},`,
    '',
    `Sauf erreur de notre part, la facture ${document.number} présente un solde de ${formatCurrency(balance, 2)}.`,
    `Sa date d’échéance était le ${formatDate(document.dueDate)}.`,
    '',
    'Merci de nous indiquer si le règlement a déjà été effectué ou de nous préciser la date prévue.',
    '',
    'Cordialement,',
    company.ownerName,
    company.name,
    company.email,
  ].join('\n');
  const email = customer?.email ?? '';
  return {
    subject,
    body,
    mailto: `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
};
