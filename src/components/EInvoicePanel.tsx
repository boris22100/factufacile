import { useMemo, useState, type FormEvent } from 'react';
import { Check, CircleAlert, Download, FileJson, FileText, Info, Send, ShieldCheck } from 'lucide-react';
import type { AppData, PdpEvent, PdpEventInput, PdpStatus } from '../types';
import { createEInvoicePreparationReport, documentToCii, validateEInvoice } from '../lib/einvoicing';
import { pdpStatusLabels } from '../lib/pdp';
import { downloadFile, formatCurrency, formatDateTime } from '../lib/utils';
import { Badge, Button, Card, Field, Input } from './UI';

interface EInvoicePanelProps {
  data: AppData;
  canManagePdp: boolean;
  persistent: boolean;
  onRecordPdpEvent: (documentId: string, input: PdpEventInput) => Promise<PdpEvent>;
  notify: (message: string) => void;
}

const localDateTimeValue = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const safeFilename = (value: string) => value.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'facture';
const statusTone = (status: string) => ['rejected', 'refused', 'cancelled'].includes(status) ? 'danger' : ['acknowledged', 'received'].includes(status) ? 'success' : status === 'transmitted' ? 'info' : 'neutral';

export default function EInvoicePanel({ data, canManagePdp, persistent, onRecordPdpEvent, notify }: EInvoicePanelProps) {
  const documents = useMemo(() => data.documents.filter((document) => document.kind !== 'quote' && document.status !== 'Brouillon'), [data.documents]);
  const [selectedId, setSelectedId] = useState('');
  const selected = documents.find((document) => document.id === selectedId) ?? documents[0];
  const customer = selected ? data.parties.find((party) => party.id === selected.partyId) : undefined;
  const originDocument = selected?.kind === 'credit' ? data.documents.find((document) => document.id === selected.originDocumentId) : undefined;
  const validation = useMemo(() => selected ? validateEInvoice(selected, data.company, customer, originDocument) : null, [selected, data.company, customer, originDocument]);
  const [status, setStatus] = useState<PdpStatus>('transmitted');
  const [providerReference, setProviderReference] = useState('');
  const [note, setNote] = useState('');
  const [occurredAt, setOccurredAt] = useState(() => localDateTimeValue(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const events = useMemo(() => selected ? (data.pdpEvents ?? []).filter((event) => event.documentId === selected.id).sort((left, right) => right.occurredAt.localeCompare(left.occurredAt) || right.recordedAt.localeCompare(left.recordedAt)) : [], [data.pdpEvents, selected]);
  const current = events[0];

  const downloadCii = () => {
    if (!selected || !validation) return;
    if (!validation.canGenerate) { notify(validation.errors[0] ?? 'Corrigez les contrôles avant de télécharger le CII.'); return; }
    try {
      const xml = documentToCii(selected, data.company, customer, originDocument);
      downloadFile(`${safeFilename(selected.number)}-CII-travail.xml`, xml, 'application/xml;charset=utf-8');
      notify('XML CII de travail téléchargé · validations XSD, Schematron et PDP encore requises');
    } catch (caught) {
      notify(caught instanceof Error ? caught.message : 'Le XML CII n’a pas pu être généré.');
    }
  };

  const downloadReport = () => {
    if (!selected) return;
    const report = createEInvoicePreparationReport(selected, data.company, customer, originDocument);
    downloadFile(`${safeFilename(selected.number)}-preparation-CII.json`, JSON.stringify(report, null, 2), 'application/json;charset=utf-8');
    notify('Rapport de préparation téléchargé · il ne constitue pas une certification');
  };

  const recordEvent = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !canManagePdp) return;
    setBusy(true);
    setError('');
    try {
      const occurredDate = new Date(occurredAt);
      if (Number.isNaN(occurredDate.getTime())) throw new Error('La date de l’événement est invalide.');
      await onRecordPdpEvent(selected.id, { status, providerReference, note, occurredAt: occurredDate.toISOString() });
      setProviderReference('');
      setNote('');
      notify('Étape manuelle enregistrée · FactuFacile n’a effectué aucun envoi PDP');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'La déclaration PDP n’a pas pu être enregistrée.');
    } finally {
      setBusy(false);
    }
  };

  if (!selected || !validation) return <Card className="einvoice-workspace"><div className="card-header"><div><h2>Préparation CII / PDP</h2><p>Le socle local apparaîtra après l’émission d’une facture ou d’un avoir.</p></div></div><p className="muted-cell">Créez et émettez une facture reliée à une fiche client pour afficher les contrôles.</p></Card>;

  return <div className="einvoice-workspace">
    <div className="einvoice-workspace-grid">
      <Card className="einvoice-preparation-card">
        <div className="card-header"><div><h2>Préparation CII locale</h2><p>Contrôles ciblés EN 16931 et XML D16B de travail, sans certification.</p></div><Badge tone={validation.canGenerate ? 'success' : 'warning'}>{validation.canGenerate ? 'CII générable' : 'Corrections requises'}</Badge></div>
        <Field label="Facture ou avoir émis"><select className="select-input" value={selected.id} onChange={(event) => { setSelectedId(event.target.value); setError(''); }}>{documents.map((document) => <option key={document.id} value={document.id}>{document.number} · {document.partyName}</option>)}</select></Field>
        <div className="einvoice-total-line"><span>Total TTC</span><strong>{formatCurrency(validation.totals.total, 2)}</strong><span>Solde</span><strong>{formatCurrency(validation.totals.due, 2)}</strong></div>
        <div className="check-list einvoice-check-list">{validation.checks.map((check) => <div className={check.status === 'passed' ? 'done' : check.status === 'warning' ? 'pending' : 'failed'} key={check.id}><span>{check.status === 'passed' ? <Check size={13} /> : check.status === 'warning' ? <Info size={12} /> : <CircleAlert size={12} />}</span><p><strong>{check.label}</strong><small>{check.detail}</small></p></div>)}</div>
        <div className="einvoice-actions"><Button icon={FileText} disabled={!validation.canGenerate} onClick={downloadCii}>Télécharger le XML CII</Button><Button icon={FileJson} onClick={downloadReport}>Rapport JSON</Button></div>
        <div className="form-notice"><ShieldCheck size={16} /><span>Le XML utilise le profil générique <code>urn:cen.eu:en16931:2017</code>. La CI valide huit fixtures avec les XSD et le Schematron officiels ; votre document et l’acceptation PDP restent à faire valider. Le PDF actuel n’est pas un Factur-X.</span></div>
      </Card>
      <Card className="einvoice-pdp-card">
        <div className="card-header"><div><h2>Cycle de vie PDP manuel</h2><p>Déclarez une étape réellement constatée sur votre plateforme.</p></div><Badge tone="info">Déclaratif</Badge></div>
        <div className="pdp-current-status"><span>Dernière déclaration</span>{current ? <><Badge tone={statusTone(current.status)} dot>{pdpStatusLabels[current.status]}</Badge><small>{formatDateTime(current.occurredAt)}</small></> : <strong>Aucune étape enregistrée</strong>}</div>
        <form className="pdp-form" onSubmit={(event) => void recordEvent(event)}>
          <Field label="Étape constatée"><select className="select-input" value={status} disabled={!canManagePdp || busy} onChange={(event) => setStatus(event.target.value as PdpStatus)}>{Object.entries(pdpStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Date et heure de l’événement"><Input type="datetime-local" required value={occurredAt} disabled={!canManagePdp || busy} onChange={(event) => setOccurredAt(event.target.value)} /></Field>
          <Field label="Référence PDP" hint={['transmitted', 'acknowledged'].includes(status) ? 'Obligatoire pour cette étape.' : 'Facultative selon le statut.'}><Input value={providerReference} maxLength={160} disabled={!canManagePdp || busy} required={['transmitted', 'acknowledged'].includes(status)} placeholder="Identifiant fourni par la plateforme" autoComplete="off" onChange={(event) => setProviderReference(event.target.value)} /></Field>
          <Field label="Note ou motif" hint={['rejected', 'refused', 'cancelled'].includes(status) ? 'Le motif est obligatoire.' : 'Conservez le contexte utile, sans secret.'}><textarea className="input pdp-note-input" value={note} maxLength={1000} disabled={!canManagePdp || busy} required={['rejected', 'refused', 'cancelled'].includes(status)} placeholder="Ex. accusé consulté dans le portail, motif du rejet…" onChange={(event) => setNote(event.target.value)} /></Field>
          {error && <p className="form-error" role="alert">{error}</p>}
          {!canManagePdp && <div className="form-notice"><Info size={15} /><span>Seul le propriétaire peut déclarer une étape PDP sur une instance authentifiée.</span></div>}
          <Button variant="primary" type="submit" icon={Send} disabled={!canManagePdp || busy}>{busy ? 'Enregistrement…' : 'Enregistrer la déclaration'}</Button>
        </form>
        <div className="form-notice"><Info size={15} /><span>Aucune connexion PDP n’est effectuée. Historique conservé dans {persistent ? 'PostgreSQL' : 'ce navigateur en mode démo'} ; les statuts ne sont pas des preuves officielles.</span></div>
      </Card>
    </div>
    <Card className="pdp-history-card"><div className="card-header"><div><h2>Historique de la facture {selected.number}</h2><p>Événements ajoutés sans modification des déclarations précédentes.</p></div><Badge tone="neutral">{events.length} événement{events.length > 1 ? 's' : ''}</Badge></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Événement</th><th>Statut déclaré</th><th>Référence</th><th>Note</th><th>Enregistré</th></tr></thead><tbody>{events.length === 0 ? <tr><td colSpan={5}>Aucune déclaration manuelle pour cette facture.</td></tr> : events.map((event) => <tr key={event.id}><td className="muted-cell">{formatDateTime(event.occurredAt)}</td><td><Badge tone={statusTone(event.status)}>{pdpStatusLabels[event.status] ?? event.status}</Badge></td><td>{event.providerReference || '—'}</td><td className="pdp-history-note">{event.note || '—'}</td><td className="muted-cell">{formatDateTime(event.recordedAt)}</td></tr>)}</tbody></table></div></Card>
    <div className="einvoice-download-hint"><Download size={14} /><span>Conservez le XML et le rapport ensemble, puis faites-les valider par votre PDP et votre conseil avant tout envoi réel.</span></div>
  </div>;
}
