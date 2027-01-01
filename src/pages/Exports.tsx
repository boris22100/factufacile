import { useMemo, useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Download, FileSpreadsheet, FileText, Info, Landmark, ShieldCheck } from 'lucide-react';
import type { AppData, ExportRecord } from '../types';
import { accountingExportError, accountingSettingsError, buildAccountingEntries, documentsInAccountingPeriod, documentsInPeriod, documentsToAccountingCsv, documentsToFec, validateAccountingEntries, type AccountingExportFormat } from '../lib/accounting';
import { documentFiscalError } from '../lib/fiscal';
import { documentsToCsv, documentToUbl, downloadFile, formatCurrency, formatDateTime } from '../lib/utils';
import { Badge, Button, Card, PageHeader, ProgressBar } from '../components/UI';

interface ExportsProps {
  data: AppData;
  onAddExport: (record: ExportRecord) => void;
  notify: (message: string) => void;
  onNavigateCompliance: () => void;
}

type ExportFormat = 'FEC' | 'Generic' | AccountingExportFormat | 'UBL';
const accountingFormats: ExportFormat[] = ['FEC', 'Sage', 'Cegid', 'EBP'];
const isAccountingFormat = (format: ExportFormat) => accountingFormats.includes(format);

export default function Exports({ data, onAddExport, notify, onNavigateCompliance }: ExportsProps) {
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [format, setFormat] = useState<ExportFormat>('FEC');
  const [ublDocumentId, setUblDocumentId] = useState('');
  const accounting = useMemo(() => buildAccountingEntries(data.documents, data.company, period), [data.documents, data.company, period]);
  const validation = useMemo(() => validateAccountingEntries(accounting.entries), [accounting.entries]);
  const relevantDocuments = useMemo(() => documentsInAccountingPeriod(data.documents, period), [data.documents, period]);
  const periodDocuments = useMemo(() => documentsInPeriod(data.documents, period).filter((document) => document.status !== 'Brouillon'), [data.documents, period]);
  const periodEInvoiceDocuments = useMemo(() => periodDocuments.filter((document) => document.kind !== 'quote'), [periodDocuments]);
  const selectedUblDocument = periodEInvoiceDocuments.find((document) => document.id === ublDocumentId) ?? periodEInvoiceDocuments[0];
  const selectedUblOrigin = selectedUblDocument?.kind === 'credit' ? data.documents.find((document) => document.id === selectedUblDocument.originDocumentId) : undefined;
  const settingsError = accountingSettingsError(data.company);
  const exportError = accountingExportError(data.documents, data.company, period);
  const numbers = relevantDocuments.map((document) => document.number);
  const duplicateNumbers = [...new Set(numbers.filter((number, index) => numbers.indexOf(number) !== index))];
  const missingReferences = relevantDocuments.filter((document) => !document.number.trim() || !document.partyId.trim() || !document.partyName.trim() || !data.parties.some((party) => party.id === document.partyId));
  const entryCount = new Set(accounting.entries.map((entry) => entry.entryNumber)).size;
  const checks = [
    { label: 'Comptes et journaux', detail: settingsError || `${data.company.salesJournal} ventes · ${data.company.bankJournal} banque · comptes à 6–10 chiffres`, done: !settingsError },
    { label: 'Écritures équilibrées', detail: validation.errors[0] || (validation.unbalanced.length ? `Déséquilibre : ${validation.unbalanced.join(', ')}` : `${formatCurrency(validation.totalDebit, 2)} au débit et au crédit`), done: accounting.entries.length > 0 && validation.balanced && validation.errors.length === 0 },
    { label: 'Numérotation unique', detail: duplicateNumbers.length ? `Doublons : ${duplicateNumbers.join(', ')}` : `${relevantDocuments.length} pièces sans doublon`, done: duplicateNumbers.length === 0 },
    { label: 'Références clients', detail: missingReferences.length ? `${missingReferences.length} pièce(s) avec client ou référence manquant` : `${relevantDocuments.length} pièces reliées à une fiche client`, done: relevantDocuments.length > 0 && missingReferences.length === 0 },
    { label: 'Données des pièces et règlements', detail: exportError || `${entryCount} écritures prêtes à exporter`, done: !exportError },
  ];
  const passedChecks = checks.filter((check) => check.done).length;
  const accountingReady = passedChecks === checks.length;
  const generationError = (selectedFormat: ExportFormat) => {
    if (isAccountingFormat(selectedFormat)) {
      if (missingReferences.length) return 'Une pièce est absente ou son client ne correspond à aucune fiche.';
      if (duplicateNumbers.length) return `Numéro de pièce dupliqué : ${duplicateNumbers.join(', ')}.`;
      if (!accountingReady) return exportError || settingsError || 'Corrigez les contrôles comptables avant le téléchargement.';
      return '';
    }
    if (selectedFormat === 'UBL') {
      if (!selectedUblDocument) return 'Aucune facture ou avoir émis sur cette période.';
      return documentFiscalError(selectedUblDocument, selectedUblOrigin);
    }
    if (selectedFormat === 'Generic' && periodDocuments.length === 0) return 'Aucun document sur cette période.';
    return '';
  };
  const canGenerate = (selectedFormat: ExportFormat) => !generationError(selectedFormat);
  const generate = (selectedFormat: ExportFormat) => {
    const error = generationError(selectedFormat);
    if (error) { notify(error); return; }
    try {
      const stamp = new Date().toISOString();
      let filename = '';
      let content = '';
      let type = 'text/csv;charset=utf-8';
      let label = '';
      let name = '';
      if (selectedFormat === 'FEC') {
        filename = `FEC-${period}.txt`;
        content = documentsToFec(data.documents, data.company, period);
        type = 'text/plain;charset=utf-8';
        label = 'FEC · 18 colonnes';
        name = `FEC ${period}`;
      } else if (selectedFormat === 'UBL') {
        const document = selectedUblDocument!;
        filename = `${document.number}-UBL.xml`;
        content = documentToUbl(document, data.company, data.parties.find((party) => party.id === document.partyId), selectedUblOrigin);
        type = 'application/xml;charset=utf-8';
        label = 'XML UBL';
        name = `Facture électronique ${document.number}`;
      } else if (selectedFormat === 'Generic') {
        filename = `documents-${period}.csv`;
        content = documentsToCsv(periodDocuments);
        label = 'CSV générique';
        name = `Documents ${period}`;
      } else {
        filename = `ecritures-${selectedFormat.toLowerCase()}-${period}.csv`;
        content = documentsToAccountingCsv(data.documents, data.company, selectedFormat, period);
        label = `CSV ${selectedFormat} · trame paramétrable`;
        name = `Écritures ${selectedFormat} ${period}`;
      }
      const bytes = new Blob([content]).size;
      const size = bytes < 1024 ? `${bytes} o` : `${(bytes / 1024).toFixed(1).replace('.', ',')} Ko`;
      downloadFile(filename, content, type);
      onAddExport({ id: `export-${Date.now()}`, name, format: label, date: stamp, status: 'Généré', size });
      notify(isAccountingFormat(selectedFormat) ? 'Export téléchargé · faites valider sa correspondance comptable par votre expert-comptable' : 'Export téléchargé avec succès');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Le fichier n’a pas pu être généré.');
    }
  };

  return <div className="page exports-page">
    <PageHeader eyebrow="Comptabilité" title="Exports comptables" description="Contrôlez les écritures puis transmettez-les à votre expert-comptable sans ressaisie." actions={<Button variant="primary" icon={Download} onClick={() => generate(format)} disabled={!canGenerate(format)}>Générer un export</Button>} />
    <div className="export-hero"><div><span className="export-hero-icon"><Landmark size={25} /></span><div><h2>Votre comptabilité, avec des contrôles réels.</h2><p>Les débits, crédits, pièces, clients et règlements sont vérifiés avant chaque export comptable.</p></div></div><Badge tone={accountingReady ? 'success' : 'warning'}>{accountingReady ? <CheckCircle2 size={13} /> : <Info size={13} />}{accountingReady ? 'Contrôles comptables validés' : 'Contrôles à corriger'}</Badge></div>
    <div className="export-config-card card"><div className="export-config-fields"><label className="field"><span className="field-label">Période comptable</span><input className="input" required type="month" value={period} onChange={(event) => setPeriod(event.target.value)} /></label><label className="field"><span className="field-label">Format de destination</span><select className="select-input" value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)}><option value="FEC">FEC · Fichier des écritures comptables</option><option value="Generic">CSV générique · tableur</option><option value="Sage">Sage · trame CSV paramétrable</option><option value="Cegid">Cegid · trame CSV paramétrable</option><option value="EBP">EBP · trame CSV paramétrable</option><option value="UBL">Facture électronique · XML UBL</option></select></label>{format === 'UBL' ? <label className="field"><span className="field-label">Facture ou avoir à exporter</span><select className="select-input" value={selectedUblDocument?.id ?? ''} onChange={(event) => setUblDocumentId(event.target.value)} disabled={periodEInvoiceDocuments.length === 0}>{periodEInvoiceDocuments.length === 0 ? <option value="">Aucune facture ou avoir sur la période</option> : periodEInvoiceDocuments.map((document) => <option key={document.id} value={document.id}>{document.number} · {document.partyName}</option>)}</select></label> : <label className="field"><span className="field-label">{isAccountingFormat(format) ? 'Journaux utilisés' : 'Documents inclus'}</span><input className="input" readOnly value={isAccountingFormat(format) ? `${data.company.salesJournal} · ${data.company.bankJournal}` : `${periodDocuments.length} document(s) hors brouillon`} /></label>}</div><div className="export-config-action"><span><Info size={15} /> Les brouillons sont exclus. Les anciennes factures payées sans historique de règlement sont signalées.</span><Button variant="primary" icon={Download} onClick={() => generate(format)} disabled={!canGenerate(format)}>Télécharger</Button></div>{accounting.warnings.map((warning) => <div className="form-notice" key={warning}><Info size={16} /><span>{warning}</span></div>)}</div>
    <div className="export-formats-grid"><Card className="format-card featured"><div className="format-card-top"><span className="format-icon violet"><FileSpreadsheet size={23} /></span><Badge tone="success">18 colonnes</Badge></div><h3>FEC</h3><p>Fichier tabulé avec journaux, comptes, pièces, lettrages et écritures équilibrées.</p><ul><li><Check size={14} /> BOM UTF-8 et fins de ligne CRLF</li><li><Check size={14} /> Débits / crédits contrôlés</li><li><Check size={14} /> Numéros d’écriture par journal</li></ul><button onClick={() => generate('FEC')} disabled={!canGenerate('FEC')}>Exporter en FEC <ArrowRight size={15} /></button><small>Pré-export à valider avec un professionnel.</small></Card><Card className="format-card"><div className="format-card-top"><span className="format-icon green"><FileSpreadsheet size={23} /></span><Badge tone="neutral">Universel</Badge></div><h3>CSV générique</h3><p>Une vue simple des documents de la période, utilisable dans un tableur.</p><ul><li><Check size={14} /> Clients et références</li><li><Check size={14} /> Montants HT, TVA et TTC</li><li><Check size={14} /> Encodage UTF-8</li></ul><button onClick={() => generate('Generic')} disabled={!canGenerate('Generic')}>Exporter en CSV <ArrowRight size={15} /></button><small>Les brouillons sont exclus.</small></Card><Card className="format-card"><div className="format-card-top"><span className="format-icon orange"><FileText size={23} /></span><Badge tone="warning">Paramétrage requis</Badge></div><h3>Sage, Cegid & EBP</h3><p>Des trames distinctives issues des mêmes écritures contrôlées, avec numéro d’écriture et pièce.</p><ul><li><Check size={14} /> Colonnes propres à chaque destination</li><li><Check size={14} /> Journaux et comptes paramétrables</li><li><Check size={14} /> Export FEC de secours</li></ul><button onClick={() => setFormat('Sage')}>Choisir la destination <ArrowRight size={15} /></button><small>La correspondance des colonnes doit être validée dans chaque logiciel.</small></Card></div>
    <div className="exports-bottom-grid"><Card className="export-history-card"><div className="card-header"><div><h2>Historique des exports</h2><p>Traçabilité des fichiers réellement générés</p></div></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Fichier</th><th>Format</th><th>Date</th><th>Taille</th><th>Statut</th></tr></thead><tbody>{data.exports.length === 0 ? <tr><td colSpan={5}>Aucun export généré.</td></tr> : data.exports.map((record) => <tr key={record.id}><td><span className="document-ref"><span className="doc-icon"><FileSpreadsheet size={15} /></span><strong>{record.name}</strong></span></td><td>{record.format}</td><td className="muted-cell">{formatDateTime(record.date)}</td><td>{record.size}</td><td><Badge tone="success" dot>{record.status}</Badge></td></tr>)}</tbody></table></div></Card><Card className="export-checks-card"><div className="card-header"><div><h2>Contrôles avant envoi</h2><p>{passedChecks} contrôles sur {checks.length} validés</p></div><span className="check-score">{passedChecks}/{checks.length}</span></div><div className="check-list">{checks.map((check) => <div className={check.done ? 'done' : 'pending'} key={check.label}><span>{check.done ? <Check size={13} /> : '!'}</span><p><strong>{check.label}</strong><small>{check.detail}</small></p></div>)}</div><ProgressBar value={passedChecks / checks.length * 100} color={accountingReady ? 'green' : 'violet'} /><button className="text-button" onClick={onNavigateCompliance}><ShieldCheck size={15} /> Ouvrir le centre de conformité <ArrowRight size={14} /></button></Card></div>
  </div>;
}
