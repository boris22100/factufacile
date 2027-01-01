import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import { computeCiiTotals, createEInvoicePreparationReport, documentToCii, externalEInvoiceValidations, validateEInvoice } from '../src/lib/einvoicing';
import type { BusinessDocument } from '../src/types';

const invoice = () => JSON.parse(JSON.stringify(demoData.documents[0])) as BusinessDocument;
const seller = () => ({ ...demoData.company });
const customer = () => ({ ...demoData.parties[0] });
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

describe('préparation CII et contrôles EN 16931 locaux', () => {
  it('génère une facture CII D16B avec parties, lignes, TVA et totaux', () => {
    const document = invoice();
    const validation = validateEInvoice(document, seller(), customer());
    expect(validation.canGenerate).toBe(true);
    expect(validation.errors).toEqual([]);
    const xml = documentToCii(document, seller(), customer());
    expect(xml).toContain('<rsm:CrossIndustryInvoice');
    expect(xml).toContain('<ram:ID>urn:cen.eu:en16931:2017</ram:ID>');
    expect(xml).toContain('<ram:ID>FAC-2026-0048</ram:ID>');
    expect(xml).toContain('<ram:TypeCode>380</ram:TypeCode>');
    expect(xml).toContain('<udt:DateTimeString format="102">20261228</udt:DateTimeString>');
    expect(xml).toContain('<ram:ID schemeID="0002">91245678900021</ram:ID>');
    expect(xml).toContain('<ram:ID schemeID="0002">83422109000018</ram:ID>');
    expect(xml).toContain('<ram:LineTotalAmount>2500.00</ram:LineTotalAmount>');
    expect(xml).toContain('<ram:TaxTotalAmount currencyID="EUR">500.00</ram:TaxTotalAmount>');
    expect(xml).toContain('<ram:GrandTotalAmount>3000.00</ram:GrandTotalAmount>');
    expect(xml).toContain('<ram:DuePayableAmount>3000.00</ram:DuePayableAmount>');
    expect(xml).toContain('<ram:CategoryCode>S</ram:CategoryCode>');
  });

  it('respecte le profil CII pour la livraison, les montants, l’e-mail et le paiement', () => {
    const document = invoice();
    const validation = validateEInvoice(document, seller(), customer());
    const xml = documentToCii(document, seller(), customer());
    expect(xml).toContain('<ram:ApplicableHeaderTradeDelivery/>');
    expect(xml).toContain('<ram:URIID schemeID="EM">');
    expect(xml).not.toContain('schemeID="SMTP"');
    expect(xml).not.toContain('<ram:SpecifiedTradeSettlementPaymentMeans>');
    expect(xml).not.toMatch(/<(?:ChargeAmount|CalculatedAmount|BasisAmount|LineTotalAmount|TaxBasisTotalAmount|GrandTotalAmount|DuePayableAmount|TotalPrepaidAmount) currencyID=/);
    expect(validation.warnings.join(' ')).toContain('aucun bloc SpecifiedTradeSettlementPaymentMeans incomplet n’est émis');
  });

  it('échappe les données métier sans injecter de balises', () => {
    const document = invoice();
    document.number = 'FAC-<2027>&1';
    document.lines[0].description = 'Prestation <VIP> & "sur mesure"';
    const buyer = { ...customer(), name: 'Client <Test> & Co' };
    const xml = documentToCii(document, { ...seller(), legalName: 'Vendeur & Fils' }, buyer);
    expect(xml).toContain('FAC-&lt;2027&gt;&amp;1');
    expect(xml).toContain('Prestation &lt;VIP&gt; &amp; &quot;sur mesure&quot;');
    expect(xml).toContain('Client &lt;Test&gt; &amp; Co');
    expect(xml).toContain('Vendeur &amp; Fils');
    expect(xml).not.toContain('Prestation <VIP>');
  });

  it('référence la facture émise d’un avoir dans le règlement CII', () => {
    const origin = invoice();
    const document = credit();
    expect(validateEInvoice(document, seller(), customer(), origin).canGenerate).toBe(true);
    const xml = documentToCii(document, seller(), customer(), origin);
    expect(xml).toContain('<ram:TypeCode>381</ram:TypeCode>');
    const settlement = xml.split('<ram:ApplicableHeaderTradeSettlement>')[1];
    expect(settlement).toContain('<ram:InvoiceReferencedDocument>');
    expect(settlement).toContain('<ram:IssuerAssignedID>FAC-2026-0048</ram:IssuerAssignedID>');
    expect(settlement).toContain('<qdt:DateTimeString format="102">20261228</qdt:DateTimeString>');
    expect(settlement.indexOf('<ram:InvoiceReferencedDocument>')).toBeGreaterThan(settlement.indexOf('</ram:SpecifiedTradeSettlementHeaderMonetarySummation>'));
  });

  it('bloque un avoir sans facture d’origine résolue', () => {
    const document = { ...credit(), originDocumentId: undefined };
    const validation = validateEInvoice(document, seller(), customer());
    expect(validation.canGenerate).toBe(false);
    expect(validation.errors.join(' ')).toContain('facture d’origine est requise');
    expect(() => documentToCii(document, seller(), customer())).toThrow(/facture d’origine/);
    expect(validateEInvoice(credit(), seller(), customer(), { ...invoice(), status: 'Brouillon' }).errors.join(' ')).toContain('facture émise');
  });

  it('regroupe la TVA par catégorie et taux et déduit les paiements partiels', () => {
    const document = invoice();
    document.lines.push({ id: 'line-vat-10', description: 'Prestation réduite', quantity: 1, unitPrice: 100, vatRate: 10 });
    document.payments = [{ id: 'payment-1', amount: 500, date: '2027-01-02', method: 'Virement', reference: 'TR-1', createdAt: '2027-01-02T10:00:00Z' }];
    const totals = computeCiiTotals(document);
    expect(totals).toMatchObject({ subtotal: 2600, vat: 510, total: 3110, paid: 500, due: 2610 });
    expect(totals.taxes).toEqual([
      { category: 'S', rate: 10, basis: 100, amount: 10, exemptionReason: '' },
      { category: 'S', rate: 20, basis: 2500, amount: 500, exemptionReason: '' },
    ]);
    const xml = documentToCii(document, seller(), customer());
    const settlement = xml.split('<ram:ApplicableHeaderTradeSettlement>')[1];
    expect(settlement.match(/<ram:ApplicableTradeTax>/g)).toHaveLength(2);
    expect(xml).toContain('<ram:TotalPrepaidAmount>500.00</ram:TotalPrepaidAmount>');
    expect(xml).not.toContain('<ram:PaidAmount');
    expect(xml).toContain('<ram:DuePayableAmount>2610.00</ram:DuePayableAmount>');
  });

  it('exige une catégorie et un motif explicite pour chaque ligne à 0 %', () => {
    const line = { ...invoice().lines[0], vatRate: 0, vatCategory: undefined, vatExemptionReason: '' };
    const missingCategory = { ...invoice(), lines: [line] };
    expect(validateEInvoice(missingCategory, seller(), customer()).errors.join(' ')).toContain('choisis explicitement la catégorie E ou AE');
    const missingReason = { ...invoice(), lines: [{ ...line, vatCategory: 'E' as const }] };
    expect(validateEInvoice(missingReason, seller(), customer()).errors.join(' ')).toContain('motif juridique est requis');
    expect(() => documentToCii(missingCategory, seller(), customer())).toThrow(/catégorie E ou AE/);
  });

  it.each(['E', 'AE'] as const)('génère une ligne à 0 % de catégorie %s avec son motif juridique', (vatCategory) => {
    const reason = vatCategory === 'E' ? 'Exonération selon l’article 261 du CGI' : 'Autoliquidation par le preneur';
    const document = { ...invoice(), lines: [{ ...invoice().lines[0], vatRate: 0, vatCategory, vatExemptionReason: reason }] };
    expect(validateEInvoice(document, seller(), customer()).canGenerate).toBe(true);
    const xml = documentToCii(document, seller(), customer());
    expect(xml).toContain(`<ram:CategoryCode>${vatCategory}</ram:CategoryCode>`);
    expect(xml).toContain(`<ram:ExemptionReason>${reason}</ram:ExemptionReason>`);
    expect(xml).toContain('<ram:CalculatedAmount>0.00</ram:CalculatedAmount>');
    expect(xml).toContain('<ram:RateApplicablePercent>0</ram:RateApplicablePercent>');
  });

  it('exige le numéro de TVA du vendeur pour les catégories E et AE', () => {
    const document = { ...invoice(), lines: [{ ...invoice().lines[0], vatRate: 0, vatCategory: 'E' as const, vatExemptionReason: 'Exonération documentée' }] };
    expect(validateEInvoice(document, { ...seller(), vatNumber: '' }, customer()).errors.join(' ')).toContain('numéro de TVA intracommunautaire du vendeur est requis');
  });

  it('bloque les devis, brouillons, clients absents et identifiants incohérents', () => {
    expect(validateEInvoice({ ...invoice(), kind: 'quote' }, seller(), customer()).errors.join(' ')).toContain('devis');
    expect(validateEInvoice({ ...invoice(), status: 'Brouillon' }, seller(), customer()).errors.join(' ')).toContain('brouillon');
    expect(validateEInvoice(invoice(), seller(), undefined).errors.join(' ')).toContain('fiche client');
    expect(validateEInvoice(invoice(), { ...seller(), siret: '123' }, customer()).errors.join(' ')).toContain('vendeur');
    expect(validateEInvoice(invoice(), seller(), { ...customer(), siret: '', siren: '' }).errors.join(' ')).toContain('client');
    expect(validateEInvoice(invoice(), seller(), { ...customer(), country: '' }).errors.join(' ')).toContain('pays');
  });

  it('bloque les dates, lignes et arrondis incohérents', () => {
    expect(validateEInvoice({ ...invoice(), issueDate: '2026-02-31' }, seller(), customer()).errors.join(' ')).toContain('dates ISO');
    expect(validateEInvoice({ ...invoice(), dueDate: '2026-01-01' }, seller(), customer()).errors.join(' ')).toContain('précéder');
    expect(validateEInvoice({ ...invoice(), lines: [{ ...invoice().lines[0], quantity: -1 }] }, seller(), customer()).errors.join(' ')).toContain('quantité positive');
    const rounding = { ...invoice(), lines: [
      { id: 'round-1', description: 'Arrondi 1', quantity: 0.5, unitPrice: 0.01, vatRate: 20 },
      { id: 'round-2', description: 'Arrondi 2', quantity: 0.5, unitPrice: 0.01, vatRate: 20 },
    ] };
    expect(validateEInvoice(rounding, seller(), customer()).errors.join(' ')).toContain('Arrondis');
  });

  it('produit un rapport explicite sur les validations externes et les limites', () => {
    const document = invoice();
    const report = createEInvoicePreparationReport(document, seller(), customer(), undefined, new Date('2027-01-02T03:04:05Z'));
    expect(report).toMatchObject({ format: 'factufacile-einvoice-preparation', generatedAt: '2027-01-02T03:04:05.000Z', canGenerateCii: true });
    expect(report.externalValidationsRequired).toEqual(externalEInvoiceValidations);
    expect(report.externalValidationsRequired.join(' ')).toContain('Schematron');
    expect(report.limitations.join(' ')).toContain('ne certifie ni la conformité EN 16931');
    expect(report.limitations.join(' ')).toContain('pas un PDF/A-3');
    expect(report.pdp).toMatchObject({ automatedConnection: false, lifecycle: 'Déclarations manuelles uniquement' });
  });
});
