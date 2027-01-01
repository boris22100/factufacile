import type { BusinessDocument, Company, Party } from '../types';
import { documentVatNotes } from './fiscal';
import { documentTotals, formatCurrency, formatDate } from './utils';

type Bytes = number[];

export interface DocumentPdfInput {
  document: BusinessDocument;
  company: Company;
  customer?: Party;
  originDocument?: BusinessDocument;
  paymentSummary?: { paid: number; balance: number };
}

const cp1252: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87,
  'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91,
  '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98,
  '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F,
};

const ascii = (value: string): Bytes => Array.from(value, (character) => character.charCodeAt(0));

const concat = (chunks: Bytes[]): Bytes => {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  chunks.forEach((chunk) => {
    result.set(chunk, offset);
    offset += chunk.length;
  });
  return Array.from(result);
};

const encodeText = (value: string): Bytes => {
  const bytes: Bytes = [];
  const normalized = value.normalize('NFC').replaceAll('\u202F', ' ').replaceAll('\u2009', ' ');
  for (const character of normalized) {
    const code = character.codePointAt(0) ?? 63;
    const mapped = cp1252[character] ?? (code <= 0xFF ? code : 63);
    bytes.push(mapped === 10 || mapped === 13 ? 32 : mapped);
  }
  return bytes;
};

const escapeText = (value: string): Bytes => {
  const escaped: Bytes = [];
  encodeText(value).forEach((byte) => {
    if (byte === 40 || byte === 41 || byte === 92) escaped.push(92);
    escaped.push(byte);
  });
  return escaped;
};

const textWidth = (value: string, size: number) => Array.from(value).reduce((width, character) => {
  if (/[ iljI.,'’:;!|]/.test(character)) return width + size * 0.28;
  if (/[MWMW@]/.test(character)) return width + size * 0.85;
  return width + size * 0.52;
}, 0);

const wrapText = (value: string, maxWidth: number, size: number) => {
  const limit = Math.max(8, Math.floor(maxWidth / (size * 0.52)));
  const lines: string[] = [];
  value.split(/\s+/).filter(Boolean).forEach((word) => {
    let remaining = word;
    while (remaining.length > limit) {
      lines.push(remaining.slice(0, limit));
      remaining = remaining.slice(limit);
    }
    const current = lines[lines.length - 1] ?? '';
    const candidate = current ? `${current} ${remaining}` : remaining;
    if (candidate.length <= limit) {
      if (current) lines[lines.length - 1] = candidate;
      else lines.push(candidate);
    } else {
      lines.push(remaining);
    }
  });
  return lines.length > 0 ? lines : [''];
};

const addText = (commands: Bytes[], value: string, x: number, y: number, size = 9, bold = false, align: 'left' | 'right' = 'left', color = '0.16 0.18 0.25') => {
  const position = align === 'right' ? x - textWidth(value, size) : x;
  commands.push(ascii(`${color} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${position.toFixed(2)} ${y.toFixed(2)} Tm (`));
  commands.push(escapeText(value));
  commands.push(ascii(') Tj ET\n'));
};

const addLine = (commands: Bytes[], x1: number, y1: number, x2: number, y2: number, color = '0.82 0.84 0.89') => {
  commands.push(ascii(`${color} RG 0.6 w ${x1} ${y1} m ${x2} ${y2} l S\n`));
};

const addRect = (commands: Bytes[], x: number, y: number, width: number, height: number, color: string) => {
  commands.push(ascii(`${color} rg ${x} ${y} ${width} ${height} re f\n`));
};

const kindLabel = (document: BusinessDocument) => document.kind === 'invoice' ? 'FACTURE' : document.kind === 'quote' ? 'DEVIS' : 'AVOIR';

const buildPdf = (pages: Bytes[][]): Uint8Array => {
  const chunks: Bytes[] = [];
  const offsets = new Map<number, number>();
  let length = 0;
  const push = (bytes: Bytes) => { chunks.push(bytes); length += bytes.length; };
  const addObject = (id: number, body: Bytes[]) => {
    offsets.set(id, length);
    push(ascii(`${id} 0 obj\n`));
    body.forEach((chunk) => push(chunk));
    push(ascii('\nendobj\n'));
  };

  push(ascii('%PDF-1.4\n'));
  const pageIds = pages.map((_, index) => 3 + index * 2);
  const contentIds = pages.map((_, index) => 4 + index * 2);
  const regularFontId = 3 + pages.length * 2;
  const boldFontId = regularFontId + 1;
  addObject(1, [ascii('<< /Type /Catalog /Pages 2 0 R >>')]);
  addObject(2, [ascii(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`)]);
  pages.forEach((commands, index) => {
    const content = concat(commands);
    addObject(pageIds[index], [ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentIds[index]} 0 R >>`)]);
    addObject(contentIds[index], [ascii(`<< /Length ${content.length} >>\nstream\n`), content, ascii('endstream')]);
  });
  addObject(regularFontId, [ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')]);
  addObject(boldFontId, [ascii('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')]);

  const xrefOffset = length;
  push(ascii(`xref\n0 ${boldFontId + 1}\n0000000000 65535 f \n`));
  for (let id = 1; id <= boldFontId; id += 1) push(ascii(`${String(offsets.get(id) ?? 0).padStart(10, '0')} 00000 n \n`));
  push(ascii(`trailer\n<< /Size ${boldFontId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`));
  return Uint8Array.from(concat(chunks));
};

export const createDocumentPdf = ({ document, company, customer, originDocument, paymentSummary }: DocumentPdfInput): Uint8Array => {
  const pages: Bytes[][] = [];
  let commands: Bytes[] = [];
  const totals = documentTotals(document);
  const customerName = customer?.name ?? document.partyName;
  const customerAddress = customer ? `${customer.address}\n${customer.postalCode} ${customer.city}` : '';
  const legalNotes = [
    document.notes,
    document.kind === 'invoice' ? `Pénalités de retard : ${company.latePenalty || 'Non précisées'}. Indemnité forfaitaire de recouvrement : 40 €.` : '',
    documentVatNotes(document),
    document.kind === 'credit' && originDocument ? `Facture d’origine : ${originDocument.number} du ${formatDate(originDocument.issueDate)}.` : '',
    document.kind === 'invoice' ? 'Escompte pour paiement anticipé : néant.' : '',
  ].filter(Boolean).join(' ');

  const addTableHeader = (y: number) => {
    addRect(commands, 42, y - 17, 511, 24, '0.93 0.92 0.98');
    addText(commands, 'Description', 50, y - 7, 8, true);
    addText(commands, 'Qté', 310, y - 7, 8, true, 'right');
    addText(commands, 'PU HT', 390, y - 7, 8, true, 'right');
    addText(commands, 'TVA', 440, y - 7, 8, true, 'right');
    addText(commands, 'Total HT', 553, y - 7, 8, true, 'right');
    return y - 34;
  };

  const startContinuation = (withTable: boolean) => {
    pages.push(commands);
    commands = [];
    addText(commands, `${kindLabel(document)} ${document.number} · suite`, 42, 800, 14, true, 'left', '0.35 0.25 0.75');
    addLine(commands, 42, 782, 553, 782);
    return withTable ? addTableHeader(758) : 752;
  };

  addRect(commands, 0, 742, 595, 100, '0.96 0.95 0.99');
  addText(commands, 'FactuFacile', 42, 804, 20, true, 'left', '0.35 0.25 0.75');
  addText(commands, kindLabel(document), 42, 772, 17, true);
  addText(commands, document.number, 553, 804, 12, true, 'right');
  addText(commands, `Émis le ${formatDate(document.issueDate)}`, 553, 784, 9, false, 'right', '0.38 0.40 0.48');

  addText(commands, 'ÉMETTEUR', 42, 718, 8, true, 'left', '0.38 0.40 0.48');
  addText(commands, company.legalName, 42, 698, 11, true);
  wrapText(`${company.address} · ${company.postalCode} ${company.city}`, 220, 9).forEach((line, index) => addText(commands, line, 42, 680 - index * 12, 9));
  addText(commands, company.email, 42, 642, 9);
  addText(commands, `SIRET ${company.siret} · ${company.vatNumber}`, 42, 628, 8, false, 'left', '0.38 0.40 0.48');

  addText(commands, 'DESTINATAIRE', 310, 718, 8, true, 'left', '0.38 0.40 0.48');
  addText(commands, customerName, 310, 698, 11, true);
  wrapText(customerAddress.replaceAll('\n', ' · '), 243, 9).forEach((line, index) => addText(commands, line, 310, 680 - index * 12, 9));
  addText(commands, customer?.email ?? '', 310, 642, 9);
  if (customer?.vatNumber) addText(commands, customer.vatNumber, 310, 628, 8, false, 'left', '0.38 0.40 0.48');

  addText(commands, `Date d’émission : ${formatDate(document.issueDate)}`, 42, 596, 9);
  addText(commands, `Échéance : ${formatDate(document.dueDate)}`, 250, 596, 9);
  addText(commands, `Statut : ${document.status}`, 410, 596, 9);
  addText(commands, `Règlement : ${document.paymentMethod}`, 42, 578, 9);
  let y = addTableHeader(548);

  document.lines.forEach((line) => {
    const descriptions = wrapText(line.description, 235, 9);
    const rowHeight = Math.max(32, descriptions.length * 12 + 14);
    if (y - rowHeight < 190) y = startContinuation(true);
    descriptions.forEach((description, index) => addText(commands, description, 42, y - index * 12, 9));
    addText(commands, String(line.quantity), 310, y, 9, false, 'right');
    addText(commands, formatCurrency(line.unitPrice, 2), 390, y, 9, false, 'right');
    addText(commands, `${line.vatRate} %`, 440, y, 9, false, 'right');
    addText(commands, formatCurrency(line.quantity * line.unitPrice, 2), 553, y, 9, true, 'right');
    addLine(commands, 42, y - rowHeight + 10, 553, y - rowHeight + 10, '0.90 0.91 0.94');
    y -= rowHeight;
  });

  const totalRows = paymentSummary ? 5 : 3;
  const boxHeight = totalRows * 22 + 18;
  if (y - boxHeight < 110) y = startContinuation(false);
  const boxY = y - 8;
  addRect(commands, 340, boxY - boxHeight, 213, boxHeight, '0.96 0.96 0.98');
  const rows = [
    { label: 'Total HT', value: formatCurrency(totals.subtotal, 2), bold: false },
    { label: 'TVA', value: formatCurrency(totals.vat, 2), bold: false },
    { label: 'Total TTC', value: formatCurrency(totals.total, 2), bold: true },
    ...(paymentSummary ? [
      { label: 'Déjà réglé', value: formatCurrency(paymentSummary.paid, 2), bold: false },
      { label: 'Reste à payer', value: formatCurrency(paymentSummary.balance, 2), bold: true },
    ] : []),
  ];
  rows.forEach((row, index) => {
    const rowY = boxY - 22 - index * 22;
    addText(commands, row.label, 356, rowY, 9, row.bold);
    addText(commands, row.value, 537, rowY, 9, row.bold, 'right');
  });

  y = boxY - boxHeight - 28;
  addText(commands, 'Notes & mentions légales', 42, y, 9, true);
  y -= 16;
  wrapText(legalNotes, 511, 8).forEach((line) => {
    if (y < 48) y = startContinuation(false);
    addText(commands, line, 42, y, 8, false, 'left', '0.38 0.40 0.48');
    y -= 11;
  });
  pages.push(commands);

  pages.forEach((page, index) => {
    addLine(page, 42, 40, 553, 40);
    addText(page, `Page ${index + 1} / ${pages.length}`, 42, 25, 8, false, 'left', '0.38 0.40 0.48');
    addText(page, 'Document généré par FactuFacile · prototype à faire valider', 553, 25, 8, false, 'right', '0.38 0.40 0.48');
  });
  return buildPdf(pages);
};

export const downloadDocumentPdf = (input: DocumentPdfInput) => {
  const bytes = createDocumentPdf(input);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = `${input.document.number.replace(/[^A-Za-z0-9_-]/g, '-')}.pdf`;
  window.document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};
