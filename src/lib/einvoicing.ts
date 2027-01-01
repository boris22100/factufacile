import type { BusinessDocument, Company, Party } from '../types';
import { documentTotals, xmlEscape } from './utils';

export type EInvoiceCheckStatus = 'passed' | 'warning' | 'error';

export interface EInvoiceCheck {
  id: string;
  label: string;
  detail: string;
  status: EInvoiceCheckStatus;
}

export interface CiiTotals {
  subtotal: number;
  vat: number;
  total: number;
  paid: number;
  due: number;
  lineAmounts: number[];
  taxes: { rate: number; basis: number; amount: number }[];
}

export interface EInvoiceValidationReport {
  canGenerate: boolean;
  checks: EInvoiceCheck[];
  errors: string[];
  warnings: string[];
  totals: CiiTotals;
}

export const externalEInvoiceValidations = [
  'Validation XSD du XML CII D16B avec les schémas de la version retenue par la PDP.',
  'Validation Schematron EN 16931 et des règles spécifiques à la PDP choisie.',
  'Validation fonctionnelle du routage, des accusés et des rejets avec la PDP.',
  'Revue comptable et juridique des mentions, des catégories de TVA et des cas particuliers.',
  'Construction et validation PDF/A-3, XMP, fontes et pièce jointe avant toute appellation Factur-X.',
];

const roundMoney = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Math.abs(rounded) < 0.001 ? 0 : rounded;
};

const money = (value: number) => roundMoney(value).toFixed(2);
const digits = (value: string) => String(value ?? '').replace(/\D/g, '');
const normalizeVat = (value: string) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const validDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const validEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
const centPrecision = (value: number) => Number.isFinite(value) && Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;
const partyIdentifier = (party: Pick<Party, 'siren' | 'siret'> | Pick<Company, 'siren' | 'siret'>) => party.siret.trim() ? digits(party.siret) : digits(party.siren);
const validPartyIdentifier = (party: Pick<Party, 'siren' | 'siret'> | Pick<Company, 'siren' | 'siret'>) => [9, 14].includes(partyIdentifier(party).length);
const validVat = (value: string) => /^FR\d{11}$/.test(normalizeVat(value));
const countryCode = (value: string) => {
  const normalized = value.trim().toUpperCase();
  if (!normalized) return '';
  if (normalized === 'FR' || normalized === 'FRANCE') return 'FR';
  return /^[A-Z]{2}$/.test(normalized) ? normalized : '';
};
const normalizedPaymentMethod = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const paymentCode = (value: string) => {
  const method = normalizedPaymentMethod(value);
  if (method.includes('virement')) return '30';
  if (method.includes('carte')) return '48';
  if (method.includes('prelevement')) return '59';
  if (method.includes('especes')) return '10';
  return '';
};

export const computeCiiTotals = (document: BusinessDocument): CiiTotals => {
  const lineAmounts = document.lines.map((line) => roundMoney(line.quantity * line.unitPrice));
  const subtotal = roundMoney(lineAmounts.reduce((sum, amount) => sum + amount, 0));
  const groups = new Map<number, number>();
  document.lines.forEach((line, index) => groups.set(line.vatRate, roundMoney((groups.get(line.vatRate) ?? 0) + lineAmounts[index])));
  const taxes = [...groups.entries()].sort(([left], [right]) => left - right).map(([rate, basis]) => ({ rate, basis, amount: roundMoney(basis * rate / 100) }));
  const vat = roundMoney(taxes.reduce((sum, tax) => sum + tax.amount, 0));
  const total = roundMoney(subtotal + vat);
  const paid = roundMoney((document.payments ?? []).reduce((sum, payment) => sum + (Number.isFinite(payment.amount) ? payment.amount : 0), 0));
  return { subtotal, vat, total, paid, due: roundMoney(Math.max(0, total - paid)), lineAmounts, taxes };
};

export const validateEInvoice = (document: BusinessDocument, seller: Company, customer?: Party): EInvoiceValidationReport => {
  const checks: EInvoiceCheck[] = [];
  const check = (id: string, label: string, status: EInvoiceCheckStatus, detail: string) => checks.push({ id, label, status, detail });
  const totals = computeCiiTotals(document);
  const expected = documentTotals(document);

  if (!['invoice', 'credit'].includes(document.kind)) check('document-kind', 'Type de document EN 16931', 'error', document.kind === 'quote' ? 'Les devis ne peuvent pas être exportés en facture CII.' : 'Ce type de document n’est pas pris en charge par le CII local.');
  else if (document.status === 'Brouillon') check('document-status', 'Statut du document', 'error', 'Le brouillon doit être émis avant de préparer son XML CII.');
  else {
    check('document-status', 'Type et statut du document', 'passed', `${document.kind === 'credit' ? 'Avoir 381' : 'Facture 380'} émis, hors brouillon.`);
    if (document.kind === 'credit') check('credit-reference', 'Référence de l’avoir', 'warning', 'La facture d’origine n’est pas modélisée ; ajouter sa référence avant toute transmission de l’avoir.');
  }

  if (!document.number.trim()) check('document-number', 'Numéro de facture EN 16931', 'error', 'Le numéro séquentiel de la facture est requis.');
  else if (!validDate(document.issueDate) || !validDate(document.dueDate)) check('document-dates', 'Dates de facture EN 16931', 'error', 'Les dates d’émission et d’échéance doivent être des dates ISO valides.');
  else if (document.dueDate < document.issueDate) check('document-dates', 'Dates de facture EN 16931', 'error', 'La date d’échéance ne peut pas précéder la date d’émission.');
  else check('document-dates', 'Numéro et dates EN 16931', 'passed', `${document.number} · émission ${document.issueDate} · échéance ${document.dueDate}.`);

  const sellerIdentityMissing = !seller.legalName.trim() && !seller.name.trim() || !seller.address.trim() || !seller.postalCode.trim() || !seller.city.trim();
  if (sellerIdentityMissing) check('seller-identity', 'Identité et adresse du vendeur', 'error', 'Renseignez la raison sociale, l’adresse, le code postal et la ville du vendeur.');
  else if (!validPartyIdentifier(seller)) check('seller-identifier', 'Identifiant légal du vendeur', 'error', 'Renseignez un SIREN de 9 chiffres ou un SIRET de 14 chiffres pour le vendeur.');
  else check('seller-identity', 'Identité et identifiant du vendeur', 'passed', `${seller.legalName || seller.name} · identifiant ${partyIdentifier(seller)}.`);

  const hasVat = document.lines.some((line) => line.vatRate > 0);
  if (hasVat && !seller.vatNumber.trim()) check('seller-vat', 'TVA du vendeur', 'error', 'Le numéro de TVA intracommunautaire du vendeur est requis avec des lignes de TVA positive.');
  else if (seller.vatNumber.trim() && !validVat(seller.vatNumber)) check('seller-vat', 'TVA du vendeur', 'error', 'Le numéro de TVA du vendeur doit être un numéro français FR à 13 caractères, sans contrôle de clé ici.');
  else check('seller-vat', 'TVA du vendeur', 'passed', seller.vatNumber.trim() ? `Numéro normalisé ${normalizeVat(seller.vatNumber)} ; la clé de TVA reste à valider métier.` : 'Aucune TVA positive sur le document.');
  if (!validEmail(seller.email)) check('seller-contact', 'Adresse électronique du vendeur', 'warning', 'Renseignez une adresse e-mail valide pour l’adresse électronique du vendeur.');

  if (!customer) check('buyer-identity', 'Destinataire de la facture', 'error', 'La facture doit être reliée à une fiche client existante.');
  else {
    const buyerIdentityMissing = !customer.name.trim() || !customer.address.trim() || !customer.postalCode.trim() || !customer.city.trim() || !countryCode(customer.country);
    if (buyerIdentityMissing) check('buyer-identity', 'Identité et adresse de l’acheteur', 'error', 'Renseignez le nom, l’adresse, le code postal, la ville et le pays du client.');
    else if (!validPartyIdentifier(customer)) check('buyer-identifier', 'Identifiant légal de l’acheteur', 'error', 'Le routage B2B préparé exige un SIREN de 9 chiffres ou un SIRET de 14 chiffres pour le client.');
    else check('buyer-identity', 'Identité et identifiant de l’acheteur', 'passed', `${customer.name} · identifiant ${partyIdentifier(customer)} · pays ${countryCode(customer.country)}.`);
    if (customer.vatNumber.trim() && !validVat(customer.vatNumber)) check('buyer-vat', 'TVA de l’acheteur', 'error', 'Le numéro de TVA du client est invalide ; corrigez-le ou laissez-le vide.');
    if (!validEmail(customer.email)) check('buyer-contact', 'Contact de l’acheteur', 'warning', 'Aucune adresse e-mail valide n’est disponible pour le contact de l’acheteur.');
  }

  const lineErrors = document.lines.length === 0 ? ['Au moins une ligne de facturation est requise.'] : document.lines.flatMap((line, index) => {
    const errors: string[] = [];
    if (!line.description.trim()) errors.push(`Ligne ${index + 1} : désignation requise.`);
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !centPrecision(line.quantity)) errors.push(`Ligne ${index + 1} : quantité positive avec au maximum deux décimales requise.`);
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0 || !centPrecision(line.unitPrice)) errors.push(`Ligne ${index + 1} : prix unitaire positif ou nul avec au maximum deux décimales requis.`);
    if (![0, 2.1, 5.5, 10, 20].includes(line.vatRate)) errors.push(`Ligne ${index + 1} : taux de TVA non pris en charge.`);
    if (line.vatRate === 0) errors.push(`Ligne ${index + 1} : la catégorie de TVA et le motif d’exonération à 0 % ne sont pas modélisés ; ne pas inventer la mention.`);
    return errors;
  });
  if (lineErrors.length) check('invoice-lines', 'Lignes et TVA EN 16931', 'error', lineErrors.join(' '));
  else check('invoice-lines', 'Lignes et TVA EN 16931', 'passed', `${document.lines.length} ligne(s), quantités, prix et taux supportés.`);

  const roundingMismatch = Math.abs(totals.subtotal - roundMoney(expected.subtotal)) > 0.001 || Math.abs(totals.vat - roundMoney(expected.vat)) > 0.001 || Math.abs(totals.total - roundMoney(expected.total)) > 0.001;
  if (roundingMismatch) check('invoice-totals', 'Cohérence des arrondis', 'error', `Arrondis incohérents : les totaux CII (${money(totals.subtotal)} HT, ${money(totals.vat)} TVA, ${money(totals.total)} TTC) ne réconcilient pas les totaux du document (${money(expected.subtotal)}, ${money(expected.vat)}, ${money(expected.total)}).`);
  else check('invoice-totals', 'Totaux et arrondis EN 16931', 'passed', `${money(totals.subtotal)} HT · ${money(totals.vat)} TVA · ${money(totals.total)} TTC · solde ${money(totals.due)}.`);

  const invalidPayment = (document.payments ?? []).some((payment) => !Number.isFinite(payment.amount) || payment.amount < 0);
  if (invalidPayment || totals.paid > totals.total + 0.001) check('invoice-payments', 'Paiements et solde', 'error', 'Les paiements doivent être positifs ou nuls et ne peuvent pas dépasser le total TTC.');
  else check('invoice-payments', 'Paiements et solde', 'passed', totals.paid > 0 ? `${money(totals.paid)} déjà payés · ${money(totals.due)} à payer.` : 'Aucun paiement déduit du montant à payer.');

  if (!paymentCode(document.paymentMethod)) check('payment-means', 'Moyen de paiement', 'warning', 'Le moyen de paiement n’a pas de code CII associé dans ce socle ; mapping à valider avant transmission.');
  check('payment-details', 'Coordonnées de règlement', 'warning', 'IBAN, BIC et référence de paiement ne sont pas déduits du compte comptable ; les compléter selon les besoins de la PDP.');
  check('delivery-reference', 'Références métier complémentaires', 'warning', 'Référence acheteur, période de prestation et unité autre que C62 ne sont pas modélisées ; vérifier leur caractère requis.');
  check('external-validation', 'Validation externe obligatoire', 'warning', 'Aucun contrôle XSD, Schematron, PDF/A-3 ou test PDP n’est exécuté par ce générateur local.');

  const errors = checks.filter((item) => item.status === 'error').map((item) => item.detail);
  const warnings = checks.filter((item) => item.status === 'warning').map((item) => item.detail);
  return { canGenerate: errors.length === 0, checks, errors, warnings, totals };
};

interface CiiParty {
  name: string;
  legalName: string;
  identifier: string;
  vatNumber: string;
  email: string;
  contact: string;
  phone: string;
  address: string;
  postalCode: string;
  city: string;
  country: string;
}

const sellerParty = (seller: Company): CiiParty => ({
  name: seller.legalName || seller.name,
  legalName: seller.legalName || seller.name,
  identifier: partyIdentifier(seller),
  vatNumber: normalizeVat(seller.vatNumber),
  email: seller.email,
  contact: seller.ownerName,
  phone: seller.phone,
  address: seller.address,
  postalCode: seller.postalCode,
  city: seller.city,
  country: 'FR',
});

const buyerParty = (buyer: Party): CiiParty => ({
  name: buyer.name,
  legalName: buyer.name,
  identifier: partyIdentifier(buyer),
  vatNumber: normalizeVat(buyer.vatNumber),
  email: buyer.email,
  contact: buyer.contact,
  phone: buyer.phone,
  address: buyer.address,
  postalCode: buyer.postalCode,
  city: buyer.city,
  country: countryCode(buyer.country),
});

const partyXml = (tag: 'SellerTradeParty' | 'BuyerTradeParty', party: CiiParty, seller: boolean) => `          <ram:${tag}>
            <ram:ID schemeID="0002">${xmlEscape(party.identifier)}</ram:ID>
${seller ? `            <ram:GlobalID schemeID="0002">${xmlEscape(party.identifier)}</ram:GlobalID>\n` : ''}            <ram:Name>${xmlEscape(party.name)}</ram:Name>
            <ram:SpecifiedLegalOrganization>
              <ram:ID schemeID="0002">${xmlEscape(party.identifier)}</ram:ID>
              <ram:TradingBusinessName>${xmlEscape(party.legalName)}</ram:TradingBusinessName>
            </ram:SpecifiedLegalOrganization>
${party.contact || party.phone || validEmail(party.email) ? `            <ram:DefinedTradeContact>
${party.contact ? `              <ram:PersonName>${xmlEscape(party.contact)}</ram:PersonName>\n` : ''}${party.phone ? `              <ram:TelephoneUniversalCommunication><ram:CompleteNumber>${xmlEscape(party.phone)}</ram:CompleteNumber></ram:TelephoneUniversalCommunication>\n` : ''}${validEmail(party.email) ? `              <ram:EmailURIUniversalCommunication><ram:URIID>${xmlEscape(party.email.trim())}</ram:URIID></ram:EmailURIUniversalCommunication>\n` : ''}            </ram:DefinedTradeContact>\n` : ''}            <ram:PostalTradeAddress>
              <ram:PostcodeCode>${xmlEscape(party.postalCode)}</ram:PostcodeCode>
              <ram:LineOne>${xmlEscape(party.address)}</ram:LineOne>
              <ram:CityName>${xmlEscape(party.city)}</ram:CityName>
              <ram:CountryID>${xmlEscape(party.country)}</ram:CountryID>
            </ram:PostalTradeAddress>
${validEmail(party.email) ? `            <ram:URIUniversalCommunication><ram:URIID schemeID="SMTP">${xmlEscape(party.email.trim())}</ram:URIID></ram:URIUniversalCommunication>\n` : ''}${party.vatNumber ? `            <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${xmlEscape(party.vatNumber)}</ram:ID></ram:SpecifiedTaxRegistration>\n` : ''}          </ram:${tag}>`;

export const documentToCii = (document: BusinessDocument, seller: Company, customer?: Party) => {
  const validation = validateEInvoice(document, seller, customer);
  if (!validation.canGenerate) throw new Error(validation.errors[0] ?? 'La facture ne passe pas les contrôles CII locaux.');
  if (!customer) throw new Error('La fiche client est requise.');
  const totals = validation.totals;
  const sellerData = sellerParty(seller);
  const buyerData = buyerParty(customer);
  const notes = [document.notes, seller.latePenalty ? `Pénalités de retard : ${seller.latePenalty}` : ''].filter((note) => note.trim());
  const lines = document.lines.map((line, index) => `        <ram:IncludedSupplyChainTradeLineItem>
          <ram:AssociatedDocumentLineDocument><ram:LineID>${index + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>
          <ram:SpecifiedTradeProduct><ram:Name>${xmlEscape(line.description)}</ram:Name></ram:SpecifiedTradeProduct>
          <ram:SpecifiedLineTradeAgreement>
            <ram:NetPriceProductTradePrice><ram:ChargeAmount currencyID="EUR">${money(line.unitPrice)}</ram:ChargeAmount></ram:NetPriceProductTradePrice>
          </ram:SpecifiedLineTradeAgreement>
          <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${xmlEscape(line.quantity)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
          <ram:SpecifiedLineTradeSettlement>
            <ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${xmlEscape(line.vatRate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>
            <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount currencyID="EUR">${money(totals.lineAmounts[index])}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
          </ram:SpecifiedLineTradeSettlement>
        </ram:IncludedSupplyChainTradeLineItem>`).join('\n');
  const taxes = totals.taxes.map((tax) => `        <ram:ApplicableTradeTax>
          <ram:CalculatedAmount currencyID="EUR">${money(tax.amount)}</ram:CalculatedAmount>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:BasisAmount currencyID="EUR">${money(tax.basis)}</ram:BasisAmount>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>${xmlEscape(tax.rate)}</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>`).join('\n');
  const means = paymentCode(document.paymentMethod);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>${xmlEscape(document.number)}</ram:ID>
    <ram:TypeCode>${document.kind === 'credit' ? '381' : '380'}</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">${xmlEscape(document.issueDate.replaceAll('-', ''))}</udt:DateTimeString></ram:IssueDateTime>
${notes.map((note) => `    <ram:IncludedNote><ram:Content>${xmlEscape(note)}</ram:Content></ram:IncludedNote>`).join('\n')}
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
${lines}
    <ram:ApplicableHeaderTradeAgreement>
${partyXml('SellerTradeParty', sellerData, true)}
${partyXml('BuyerTradeParty', buyerData, false)}
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
${means ? `      <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>${means}</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>\n` : ''}${taxes}
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">${xmlEscape(document.dueDate.replaceAll('-', ''))}</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount currencyID="EUR">${money(totals.subtotal)}</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount currencyID="EUR">${money(totals.subtotal)}</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">${money(totals.vat)}</ram:TaxTotalAmount>
        <ram:GrandTotalAmount currencyID="EUR">${money(totals.total)}</ram:GrandTotalAmount>
${totals.paid > 0 ? `        <ram:PaidAmount currencyID="EUR">${money(totals.paid)}</ram:PaidAmount>\n` : ''}        <ram:DuePayableAmount currencyID="EUR">${money(totals.due)}</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;
};

export const createEInvoicePreparationReport = (document: BusinessDocument, seller: Company, customer: Party | undefined, now = new Date()) => {
  const validation = validateEInvoice(document, seller, customer);
  return {
    format: 'factufacile-einvoice-preparation',
    version: 1,
    generatedAt: now.toISOString(),
    scope: 'Contrôles locaux ciblés EN 16931 et XML CII D16B de travail',
    guideline: 'urn:cen.eu:en16931:2017',
    document: { id: document.id, number: document.number, kind: document.kind, issueDate: document.issueDate, dueDate: document.dueDate, customer: customer?.name ?? document.partyName },
    canGenerateCii: validation.canGenerate,
    totals: validation.totals,
    checks: validation.checks,
    externalValidationsRequired: externalEInvoiceValidations,
    limitations: [
      'Ce rapport ne certifie ni la conformité EN 16931, ni la conformité Factur-X, ni l’acceptation par une PDP.',
      'Le PDF FactuFacile actuel n’est pas un PDF/A-3 et ne contient pas de pièce jointe CII : il ne doit pas être présenté comme Factur-X.',
      'Aucun envoi PDP, accusé automatique ou statut officiel n’est produit par ce fichier.',
    ],
    pdp: { name: seller.pdp, automatedConnection: false, lifecycle: 'Déclarations manuelles uniquement' },
  };
};
