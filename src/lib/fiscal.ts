import type { BusinessDocument, DocumentLine, VatCategory } from '../types';

export interface VatBreakdown {
  category: VatCategory | '';
  rate: number;
  basis: number;
  amount: number;
  exemptionReason: string;
}

export const roundMoney = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Math.abs(rounded) < 0.001 ? 0 : rounded;
};

export const validIsoDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const centPrecision = (value: number) => Number.isFinite(value) && Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;

export const vatCategoryForLine = (line: DocumentLine): VatCategory | '' => line.vatCategory ?? (line.vatRate > 0 ? 'S' : '');

export const documentLineErrors = (line: DocumentLine, index: number) => {
  const errors: string[] = [];
  const label = `Ligne ${index + 1}`;
  if (!line.description.trim()) errors.push(`${label} : désignation requise.`);
  if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !centPrecision(line.quantity)) errors.push(`${label} : quantité positive avec au maximum deux décimales requise.`);
  if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0 || !centPrecision(line.unitPrice)) errors.push(`${label} : prix unitaire positif ou nul avec au maximum deux décimales requis.`);
  if (![0, 2.1, 5.5, 10, 20].includes(line.vatRate)) errors.push(`${label} : taux de TVA non pris en charge.`);
  const reason = line.vatExemptionReason?.trim() ?? '';
  if (reason.length > 255) errors.push(`${label} : le motif de TVA ne peut pas dépasser 255 caractères.`);
  if (line.vatRate > 0) {
    if (line.vatCategory && line.vatCategory !== 'S') errors.push(`${label} : la catégorie S est requise avec un taux de TVA positif.`);
    if (reason) errors.push(`${label} : le motif d’exonération est réservé aux catégories E ou AE à 0 %.`);
  }
  if (line.vatRate === 0) {
    if (line.vatCategory !== 'E' && line.vatCategory !== 'AE') errors.push(`${label} : choisis explicitement la catégorie E ou AE pour le taux de 0 %.`);
    if ((line.vatCategory === 'E' || line.vatCategory === 'AE') && !reason) errors.push(`${label} : le motif juridique est requis pour la catégorie ${line.vatCategory}.`);
  }
  return errors;
};

export const creditOriginError = (document: BusinessDocument, originDocument?: BusinessDocument) => {
  if (document.kind !== 'credit') return document.originDocumentId ? 'La référence à une facture d’origine est réservée aux avoirs.' : '';
  if (!document.originDocumentId) return 'La facture d’origine est requise pour un avoir.';
  if (!originDocument) return 'La facture d’origine est introuvable.';
  if (originDocument.id === document.id) return 'Un avoir ne peut pas référencer son propre document.';
  if (originDocument.kind !== 'invoice' || originDocument.status === 'Brouillon') return 'La référence d’un avoir doit cibler une facture émise.';
  if (!originDocument.number.trim()) return 'Le numéro de la facture d’origine est requis.';
  if (originDocument.partyId || document.partyId) {
    if (originDocument.partyId !== document.partyId) return 'L’avoir doit concerner le même client que la facture d’origine.';
  } else if (originDocument.partyName.trim() !== document.partyName.trim()) return 'L’avoir doit concerner le même client que la facture d’origine.';
  if (!validIsoDate(originDocument.issueDate) || !validIsoDate(document.issueDate)) return 'Les dates de la facture d’origine et de l’avoir doivent être valides.';
  if (originDocument.issueDate > document.issueDate) return 'La facture d’origine ne peut pas être postérieure à l’avoir.';
  return '';
};

export const documentFiscalError = (document: BusinessDocument, originDocument?: BusinessDocument) => {
  const lineErrors = document.lines.length === 0 ? ['Au moins une ligne de facturation est requise.'] : document.lines.flatMap(documentLineErrors);
  const originError = creditOriginError(document, originDocument);
  return [...lineErrors, ...(originError ? [originError] : [])].join(' ');
};

export const documentVatNotes = (document: BusinessDocument) => document.lines.filter((line) => line.vatRate === 0).map((line) => {
  const reason = line.vatExemptionReason?.trim() ?? '';
  return reason ? `TVA ${line.vatCategory} : ${reason}` : 'TVA à 0 % : catégorie et motif à compléter.';
}).join(' ');

export interface FiscalTotals {
  subtotal: number;
  vat: number;
  total: number;
  paid: number;
  due: number;
  lineAmounts: number[];
  taxes: VatBreakdown[];
}

export const computeVatBreakdown = (lines: DocumentLine[], lineAmounts = lines.map((line) => roundMoney(line.quantity * line.unitPrice))): VatBreakdown[] => {
  const groups = new Map<string, { category: VatCategory | ''; rate: number; basis: number; reasons: Set<string> }>();
  lines.forEach((line, index) => {
    const category = vatCategoryForLine(line);
    const key = `${category}|${line.vatRate}`;
    const current = groups.get(key) ?? { category, rate: line.vatRate, basis: 0, reasons: new Set<string>() };
    current.basis = roundMoney(current.basis + lineAmounts[index]);
    const reason = line.vatExemptionReason?.trim() ?? '';
    if (reason) current.reasons.add(reason);
    groups.set(key, current);
  });
  return [...groups.values()].sort((left, right) => left.category.localeCompare(right.category) || left.rate - right.rate).map((group) => ({
    category: group.category,
    rate: group.rate,
    basis: group.basis,
    amount: roundMoney(group.basis * group.rate / 100),
    exemptionReason: [...group.reasons].join(' ; '),
  }));
};

export const computeFiscalTotals = (document: BusinessDocument): FiscalTotals => {
  const lineAmounts = document.lines.map((line) => roundMoney(line.quantity * line.unitPrice));
  const subtotal = roundMoney(lineAmounts.reduce((sum, amount) => sum + amount, 0));
  const taxes = computeVatBreakdown(document.lines, lineAmounts);
  const vat = roundMoney(taxes.reduce((sum, tax) => sum + tax.amount, 0));
  const total = roundMoney(subtotal + vat);
  const paid = roundMoney((document.payments ?? []).reduce((sum, payment) => sum + (Number.isFinite(payment.amount) ? payment.amount : 0), 0));
  return { subtotal, vat, total, paid, due: roundMoney(Math.max(0, total - paid)), lineAmounts, taxes };
};
