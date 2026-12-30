import { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Download, FileSpreadsheet, FileText, Info, Landmark, RefreshCw, ShieldCheck } from 'lucide-react';
import type { AppData, ExportRecord } from '../types';
import { documentsToCsv, documentsToFec, documentToUbl, downloadFile, formatDate, formatDateTime } from '../lib/utils';
import { Badge, Button, Card, PageHeader, ProgressBar } from '../components/UI';

interface ExportsProps {
  data: AppData;
  onAddExport: (record: ExportRecord) => void;
  notify: (message: string) => void;
  onNavigateCompliance: () => void;
}

export default function Exports({ data, onAddExport, notify, onNavigateCompliance }: ExportsProps) {
  const [period, setPeriod] = useState('2026-12');
  const [format, setFormat] = useState('FEC');
  const [generating, setGenerating] = useState(false);
  const invoices = data.documents.filter((document) => document.kind === 'invoice' && document.status !== 'Brouillon');
  const generate = (selectedFormat = format) => {
    setGenerating(true);
    const stamp = new Date().toISOString();
    let filename = '';
    let content = '';
    let type = 'text/csv;charset=utf-8';
    let label = '';
    if (selectedFormat === 'FEC') {
      filename = `FEC-${period}.txt`;
      content = documentsToFec(invoices, data.company.siren);
      type = 'text/plain;charset=utf-8';
      label = 'FEC · CSV';
    } else if (selectedFormat === 'UBL') {
      const document = invoices[0];
      if (!document) { setGenerating(false); notify('Aucune facture émise à exporter'); return; }
      filename = `${document.number}-UBL.xml`;
      content = documentToUbl(document, data.company, data.parties.find((party) => party.id === document.partyId));
      type = 'application/xml;charset=utf-8';
      label = 'XML UBL';
    } else {
      filename = `ventes-${period}.csv`;
      content = documentsToCsv(data.documents);
      label = format === 'Sage' ? 'CSV Sage · générique' : format === 'Cegid' ? 'CSV Cegid · générique' : 'CSV générique';
    }
    downloadFile(filename, content, type);
    onAddExport({ id: `export-${Date.now()}`, name: `${selectedFormat === 'FEC' ? 'FEC' : selectedFormat === 'UBL' ? 'Facture électronique' : 'Ventes'} ${period}`, format: label, date: stamp, status: 'Généré', size: `${Math.max(1, Math.round(content.length / 1024))} Ko` });
    window.setTimeout(() => setGenerating(false), 450);
    notify(selectedFormat === 'FEC' ? 'Pré-export FEC téléchargé · faites-le valider par votre expert-comptable' : 'Export téléchargé avec succès');
  };

  return <div className="page exports-page">
    <PageHeader eyebrow="Comptabilité" title="Exports comptables" description="Transmettez vos données à votre expert-comptable sans ressaisie." actions={<Button variant="primary" icon={Download} onClick={() => generate()} disabled={generating}>{generating ? 'Génération…' : 'Générer un export'}</Button>} />
    <div className="export-hero"><div><span className="export-hero-icon"><Landmark size={25} /></span><div><h2>Votre comptabilité, sans friction.</h2><p>Des formats structurés pour les principaux logiciels du marché, avec un export générique de secours.</p></div></div><Badge tone="success"><CheckCircle2 size={13} /> Dernière synchronisation à l’instant</Badge></div>
    <div className="export-config-card card"><div className="export-config-fields"><label className="field"><span className="field-label">Période comptable</span><input className="input" type="month" value={period} onChange={(event) => setPeriod(event.target.value)} /></label><label className="field"><span className="field-label">Format de destination</span><select className="select-input" value={format} onChange={(event) => setFormat(event.target.value)}><option value="FEC">FEC · Fichier des écritures comptables</option><option value="Generic">CSV générique · tableur</option><option value="Sage">Sage · CSV d’import générique</option><option value="Cegid">Cegid · CSV d’import générique</option><option value="EBP">EBP · CSV d’import générique</option><option value="UBL">Facture électronique · XML UBL</option></select></label><label className="field"><span className="field-label">Journal</span><select className="select-input"><option>Ventes (VT)</option><option>Achats (HA)</option><option>Banque (BQ)</option></select></label></div><div className="export-config-action"><span><Info size={15} /> Les écritures de brouillon sont exclues.</span><Button variant="primary" icon={Download} onClick={() => generate()} disabled={generating}>Télécharger</Button></div></div>
    <div className="export-formats-grid"><Card className="format-card featured"><div className="format-card-top"><span className="format-icon violet"><FileSpreadsheet size={23} /></span><Badge tone="success">Recommandé</Badge></div><h3>FEC</h3><p>Fichier des écritures comptables pour faciliter le contrôle fiscal et la reprise par votre cabinet.</p><ul><li><Check size={14} /> Journaux, comptes et pièces</li><li><Check size={14} /> Débits / crédits équilibrés</li><li><Check size={14} /> Format texte tabulé</li></ul><button onClick={() => { setFormat('FEC'); generate('FEC'); }}>Exporter en FEC <ArrowRight size={15} /></button><small>Pré-export à valider avec un professionnel.</small></Card><Card className="format-card"><div className="format-card-top"><span className="format-icon green"><FileSpreadsheet size={23} /></span><Badge tone="neutral">Universel</Badge></div><h3>CSV générique</h3><p>Une vue simple de vos ventes, utilisable dans Excel, Google Sheets ou tout outil comptable.</p><ul><li><Check size={14} /> Clients et références</li><li><Check size={14} /> Montants HT, TVA et TTC</li><li><Check size={14} /> Encodage UTF-8</li></ul><button onClick={() => { setFormat('Generic'); generate('Generic'); }}>Exporter en CSV <ArrowRight size={15} /></button><small>Compatible avec les imports paramétrables.</small></Card><Card className="format-card"><div className="format-card-top"><span className="format-icon orange"><FileText size={23} /></span><Badge tone="warning">À connecter</Badge></div><h3>Logiciels comptables</h3><p>Des trame d’import pour préparer vos échanges avec Sage, Cegid et EBP.</p><ul><li><Check size={14} /> Colonnes normalisées</li><li><Check size={14} /> Correspondance des journaux</li><li><Check size={14} /> Export de secours générique</li></ul><button onClick={() => { setFormat('Sage'); generate('Sage'); }}>Préparer un import <ArrowRight size={15} /></button><small>Paramétrage cabinet requis selon le logiciel.</small></Card></div>
    <div className="exports-bottom-grid"><Card className="export-history-card"><div className="card-header"><div><h2>Historique des exports</h2><p>Traçabilité des derniers fichiers générés</p></div><button className="icon-button small" onClick={() => notify('Historique actualisé')} aria-label="Actualiser"><RefreshCw size={16} /></button></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Fichier</th><th>Format</th><th>Date</th><th>Taille</th><th>Statut</th><th /></tr></thead><tbody>{data.exports.map((record) => <tr key={record.id}><td><span className="document-ref"><span className="doc-icon"><FileSpreadsheet size={15} /></span><strong>{record.name}</strong></span></td><td>{record.format}</td><td className="muted-cell">{formatDateTime(record.date)}</td><td>{record.size}</td><td><Badge tone="success" dot>{record.status}</Badge></td><td><button className="icon-button small" onClick={() => notify(`${record.name} · fichier conservé dans l’historique de démonstration`)} aria-label="Détails de l’export"><ArrowRight size={15} /></button></td></tr>)}</tbody></table></div></Card><Card className="export-checks-card"><div className="card-header"><div><h2>Contrôles avant envoi</h2><p>Un export fiable commence ici</p></div><span className="check-score">4/5</span></div><div className="check-list"><div className="done"><span><Check size={13} /></span><p><strong>Numérotation continue</strong><small>Aucun doublon détecté</small></p></div><div className="done"><span><Check size={13} /></span><p><strong>Totaux équilibrés</strong><small>HT + TVA = TTC</small></p></div><div className="done"><span><Check size={13} /></span><p><strong>Coords clients renseignées</strong><small>5 fiches sur 5</small></p></div><div className="done"><span><Check size={13} /></span><p><strong>Piste d’audit</strong><small>Horodatage activé</small></p></div><div className="pending"><span>!</span><p><strong>Plan comptable à mapper</strong><small>Validation expert-comptable requise</small></p></div></div><ProgressBar value={80} color="green" /><button className="text-button" onClick={onNavigateCompliance}><ShieldCheck size={15} /> Ouvrir le centre de conformité <ArrowRight size={14} /></button></Card></div>
  </div>;
}
