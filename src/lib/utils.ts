import type { BusinessDocument, DocumentLine } from '../types';
import { computeFiscalTotals, documentFiscalError, vatCategoryForLine } from './fiscal';

export { pageLabels } from './workspace';

export const formatCurrency = (value: number, maximumFractionDigits = 0) => new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits,
  minimumFractionDigits: maximumFractionDigits,
}).format(value);

export const formatDate = (value: string, options?: Intl.DateTimeFormatOptions) => {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('fr-FR', options ?? { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
};

export const formatDateTime = (value: string) => formatDate(value, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export const getInitials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

export const createId = (prefix: string) => `${prefix}-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;

export const lineTotal = (line: DocumentLine) => line.quantity * line.unitPrice;

export const documentTotals = (document: Pick<BusinessDocument, 'lines'>) => {
  const subtotal = document.lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const vat = document.lines.reduce((sum, line) => sum + lineTotal(line) * line.vatRate / 100, 0);
  return { subtotal, vat, total: subtotal + vat };
};

export const documentKindLabel = (kind: BusinessDocument['kind']) => ({ invoice: 'Facture', quote: 'Devis', credit: 'Avoir' })[kind];

export const statusTone = (status: string) => {
  const tones: Record<string, string> = {
    'Payée': 'success', 'Accepté': 'success', 'Actif': 'success', 'Confirmé': 'success', 'Terminé': 'success', 'Généré': 'success', 'Envoyé': 'success',
    'Envoyée': 'info', 'Planifié': 'info', 'Prospect': 'warning', 'Brouillon': 'neutral',
    'En retard': 'danger', 'Refusé': 'danger', 'Annulé': 'danger', 'Erreur': 'danger', 'Archivé': 'neutral', 'Avoir': 'warning',
  };
  return tones[status] ?? 'neutral';
};

export const downloadFile = (name: string, content: string, type = 'text/plain;charset=utf-8') => {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  window.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

export const csvCell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;

export const documentsToCsv = (documents: BusinessDocument[]) => {
  const header = ['Numero', 'Type', 'Date', 'Echeance', 'Destinataire', 'Statut', 'Regime', 'Total HT', 'TVA', 'Total TTC'];
  const rows = documents.map((document) => {
    const totals = documentTotals(document);
    return [document.number, document.kind, document.issueDate, document.dueDate, document.partyName, document.status, document.regime, totals.subtotal.toFixed(2), totals.vat.toFixed(2), totals.total.toFixed(2)];
  });
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
};

type UblParty = { name: string; email: string; vatNumber: string; address: string; postalCode: string; city: string };

export const xmlEscape = (value: string | number) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');

export const documentToUbl = (document: BusinessDocument, seller: UblParty, customer?: UblParty, originDocument?: BusinessDocument) => {
  const fiscalError = documentFiscalError(document, originDocument);
  if (fiscalError) throw new Error(fiscalError);
  const totals = computeFiscalTotals(document);
  const taxBreakdown = totals.taxes;
  const buyer = customer ?? { name: document.partyName, email: '', vatNumber: '', address: '', postalCode: '', city: '' };
  const lines = document.lines.map((line, index) => {
    const category = vatCategoryForLine(line);
    const reason = line.vatExemptionReason?.trim() ?? '';
    return `    <cac:InvoiceLine>
      <cbc:ID>${index + 1}</cbc:ID>
      <cbc:InvoicedQuantity unitCode="C62">${xmlEscape(line.quantity)}</cbc:InvoicedQuantity>
      <cbc:LineExtensionAmount currencyID="EUR">${lineTotal(line).toFixed(2)}</cbc:LineExtensionAmount>
      <cac:Item><cbc:Description>${xmlEscape(line.description)}</cbc:Description><cac:ClassifiedTaxCategory><cbc:ID>${category}</cbc:ID><cbc:Percent>${xmlEscape(line.vatRate)}</cbc:Percent>${reason ? `<cbc:TaxExemptionReason>${xmlEscape(reason)}</cbc:TaxExemptionReason>` : ''}</cac:ClassifiedTaxCategory></cac:Item>
      <cac:Price><cbc:PriceAmount currencyID="EUR">${line.unitPrice.toFixed(2)}</cbc:PriceAmount></cac:Price>
    </cac:InvoiceLine>`;
  }).join('\n');
  const taxSubtotals = taxBreakdown.map((tax) => `    <cac:TaxSubtotal><cbc:TaxableAmount currencyID="EUR">${tax.basis.toFixed(2)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">${tax.amount.toFixed(2)}</cbc:TaxAmount><cac:TaxCategory><cbc:ID>${tax.category}</cbc:ID><cbc:Percent>${xmlEscape(tax.rate)}</cbc:Percent>${tax.exemptionReason ? `<cbc:TaxExemptionReason>${xmlEscape(tax.exemptionReason)}</cbc:TaxExemptionReason>` : ''}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>${xmlEscape(document.number)}</cbc:ID><cbc:IssueDate>${xmlEscape(document.issueDate)}</cbc:IssueDate><cbc:DueDate>${xmlEscape(document.dueDate)}</cbc:DueDate><cbc:InvoiceTypeCode>${document.kind === 'credit' ? '381' : '380'}</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cbc:Note>${xmlEscape(document.notes)}</cbc:Note>
${document.kind === 'credit' && originDocument ? `  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${xmlEscape(originDocument.number)}</cbc:ID><cbc:IssueDate>${xmlEscape(originDocument.issueDate)}</cbc:IssueDate></cac:InvoiceDocumentReference></cac:BillingReference>\n` : ''}  <cac:AccountingSupplierParty><cac:Party><cbc:EndpointID schemeID="0225">${xmlEscape(seller.vatNumber)}</cbc:EndpointID><cac:PartyName><cbc:Name>${xmlEscape(seller.name)}</cbc:Name></cac:PartyName><cac:PostalAddress><cbc:StreetName>${xmlEscape(seller.address)}</cbc:StreetName><cbc:PostalZone>${xmlEscape(seller.postalCode)}</cbc:PostalZone><cbc:CityName>${xmlEscape(seller.city)}</cbc:CityName><cac:Country><cbc:IdentificationCode>FR</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>${xmlEscape(seller.vatNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:Contact><cbc:ElectronicMail>${xmlEscape(seller.email)}</cbc:ElectronicMail></cac:Contact></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cbc:EndpointID schemeID="0225">${xmlEscape(buyer.vatNumber)}</cbc:EndpointID><cac:PartyName><cbc:Name>${xmlEscape(buyer.name)}</cbc:Name></cac:PartyName><cac:PostalAddress><cbc:StreetName>${xmlEscape(buyer.address)}</cbc:StreetName><cbc:PostalZone>${xmlEscape(buyer.postalCode)}</cbc:PostalZone><cbc:CityName>${xmlEscape(buyer.city)}</cbc:CityName><cac:Country><cbc:IdentificationCode>FR</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>${xmlEscape(buyer.vatNumber)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:Contact><cbc:ElectronicMail>${xmlEscape(buyer.email)}</cbc:ElectronicMail></cac:Contact></cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">${totals.vat.toFixed(2)}</cbc:TaxAmount>\n${taxSubtotals}\n  </cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">${totals.subtotal.toFixed(2)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="EUR">${totals.subtotal.toFixed(2)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">${totals.total.toFixed(2)}</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="EUR">${totals.total.toFixed(2)}</cbc:PayableAmount></cac:LegalMonetaryTotal>
${lines}
</Invoice>`;
};
