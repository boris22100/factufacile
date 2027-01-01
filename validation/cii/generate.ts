import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { demoData } from '../../src/data';
import { documentToCii } from '../../src/lib/einvoicing';
import type { BusinessDocument, Company, Party } from '../../src/types';

const output = process.argv[2];
if (!output) throw new Error('Usage : node --import tsx validation/cii/generate.ts <dossier-vide>');

const invoice = () => JSON.parse(JSON.stringify(demoData.documents[0])) as BusinessDocument;
const seller = () => JSON.parse(JSON.stringify(demoData.company)) as Company;
const customer = () => JSON.parse(JSON.stringify(demoData.parties[0])) as Party;

await mkdir(resolve(output), { recursive: true });

const generate = async (name: string, document: BusinessDocument, originDocument?: BusinessDocument, company = seller(), buyer = customer()) => {
  const xml = documentToCii(document, company, buyer, originDocument);
  await writeFile(resolve(output, `${name}.xml`), `${xml}\n`, 'utf8');
};

const standard = invoice();
await generate('invoice-standard', standard);

const mixedVat = invoice();
mixedVat.number = 'FAC-VALIDATION-MIXED';
mixedVat.lines.push({ id: 'line-vat-10', description: 'Prestation réduite', quantity: 1, unitPrice: 100, vatRate: 10, vatCategory: 'S' });
mixedVat.payments = [{ id: 'payment-1', amount: 500, date: '2027-01-02', method: 'Virement', reference: 'TR-1', createdAt: '2027-01-02T10:00:00Z' }];
await generate('invoice-mixed-vat-partial-payment', mixedVat);

const exempt = invoice();
exempt.number = 'FAC-VALIDATION-E';
exempt.lines = [{ ...exempt.lines[0], vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Exonération <contrôlée> & documentée' }];
await generate('invoice-exempt-e', exempt);

const reverseCharge = invoice();
reverseCharge.number = 'FAC-VALIDATION-AE';
reverseCharge.lines = [{ ...reverseCharge.lines[0], vatRate: 0, vatCategory: 'AE', vatExemptionReason: 'Autoliquidation de la TVA par le preneur' }];
await generate('invoice-reverse-change-ae', reverseCharge);

const multipleReasons = invoice();
multipleReasons.number = 'FAC-VALIDATION-E-MULTIPLE';
multipleReasons.lines = [
  { ...multipleReasons.lines[0], id: 'line-e-1', unitPrice: 100, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Premier motif juridique' },
  { ...multipleReasons.lines[0], id: 'line-e-2', unitPrice: 50, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Second motif juridique' },
];
await generate('invoice-multiple-exemption-reasons', multipleReasons);

const mixedCategories = invoice();
mixedCategories.number = 'FAC-VALIDATION-CATEGORIES';
mixedCategories.lines = [
  { ...mixedCategories.lines[0], id: 'line-s', unitPrice: 100, vatRate: 20, vatCategory: 'S' },
  { ...mixedCategories.lines[0], id: 'line-e', unitPrice: 50, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'Exonération documentée' },
  { ...mixedCategories.lines[0], id: 'line-ae', unitPrice: 25, vatRate: 0, vatCategory: 'AE', vatExemptionReason: 'Autoliquidation documentée' },
];
await generate('invoice-mixed-categories', mixedCategories);

const origin = invoice();
const credit = {
  ...invoice(),
  id: 'doc-credit-validation',
  kind: 'credit' as const,
  number: 'AV-VALIDATION-1',
  status: 'Avoir' as const,
  issueDate: '2027-01-15',
  dueDate: '2027-02-14',
  originDocumentId: origin.id,
};
await generate('credit-origin', credit, origin);

const withoutEmail = invoice();
withoutEmail.number = 'FAC-VALIDATION-NO-EMAIL';
await generate('invoice-without-email', withoutEmail, undefined, { ...seller(), email: '' }, { ...customer(), email: '' });
