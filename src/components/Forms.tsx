import { useState, type FormEvent } from 'react';
import { CalendarDays, FileText, Plus, Trash2, Wrench } from 'lucide-react';
import type { AppData, BusinessDocument, CalendarEvent, DocumentKind, DocumentLine, DocumentStatus, EventKind, EventStatus, FiscalRegime, Party, VatCategory } from '../types';
import { documentFiscalError } from '../lib/fiscal';
import { createId, documentTotals, formatCurrency } from '../lib/utils';
import { getBillableParties, isParamedical } from '../lib/workspace';
import { catalogItemToLine, getActiveCatalogItems } from '../lib/catalog';
import { Button, Field, Input, Modal } from './UI';

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date: string, days: number) => {
  const result = new Date(`${date}T12:00:00`);
  result.setDate(result.getDate() + days);
  return result.toISOString().slice(0, 10);
};

export { PartyFormModal } from './PartyFormModal';

function PartyOptions({ data, parties }: { data: AppData; parties: Party[] }) {
  const patients = parties.filter((party) => party.kind === 'patient');
  const clients = parties.filter((party) => party.kind === 'client');
  return <>
    {patients.length > 0 && <optgroup label="Patients">{patients.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}</optgroup>}
    {clients.length > 0 && <optgroup label={isParamedical(data.company) ? 'Clients & payeurs' : 'Clients'}>{clients.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}</optgroup>}
  </>;
}

export function EventFormModal({ data, initialType = 'Rendez-vous', initialDate, initialEvent, onClose, onSave }: { data: AppData; initialType?: EventKind; initialDate?: string; initialEvent?: CalendarEvent; onClose: () => void; onSave: (event: CalendarEvent) => void }) {
  const parties = getBillableParties(data);
  const [form, setForm] = useState({ title: initialEvent?.title ?? '', type: initialEvent?.type ?? initialType, partyId: initialEvent?.partyId ?? parties[0]?.id ?? '', date: initialEvent?.date ?? initialDate ?? today(), start: initialEvent?.start ?? '09:00', end: initialEvent?.end ?? '10:00', location: initialEvent?.location ?? '', status: initialEvent?.status ?? 'Planifié' as EventStatus, description: initialEvent?.description ?? '', amount: initialEvent?.amount ?? 0 });
  const update = (field: keyof typeof form, value: string | number) => setForm((current) => ({ ...current, [field]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const party = data.parties.find((item) => item.id === form.partyId);
    onSave({ id: initialEvent?.id ?? createId('event'), ...form, type: form.type as EventKind, status: form.status as EventStatus, partyName: party?.name ?? '', amount: Number(form.amount) });
  };
  return <Modal title={initialEvent ? 'Modifier l’événement' : initialType === 'Intervention' ? 'Planifier une intervention' : 'Nouveau rendez-vous'} description="Retrouvez cet événement dans l’agenda et la fiche du contact associé." onClose={onClose} wide><form onSubmit={submit}><div className="form-grid form-grid-2"><Field label="Titre *" className="field-full"><Input required value={form.title} onChange={(event) => update('title', event.target.value)} placeholder="Ex. Atelier de cadrage" /></Field><Field label="Type"><select className="select-input" value={form.type} onChange={(event) => update('type', event.target.value)}><option>Rendez-vous</option><option>Intervention</option><option>Réunion</option><option>Échéance</option></select></Field><Field label={isParamedical(data.company) ? 'Patient ou client associé *' : 'Client associé *'}><select required className="select-input" value={form.partyId} onChange={(event) => update('partyId', event.target.value)}><option value="">Sélectionner un contact</option><PartyOptions data={data} parties={parties} /></select></Field><Field label="Date *"><Input required type="date" value={form.date} onChange={(event) => update('date', event.target.value)} /></Field><Field label="Statut"><select className="select-input" value={form.status} onChange={(event) => update('status', event.target.value)}><option>Planifié</option><option>Confirmé</option><option>Terminé</option><option>Annulé</option></select></Field><Field label="Début"><Input type="time" value={form.start} onChange={(event) => update('start', event.target.value)} /></Field><Field label="Fin"><Input type="time" value={form.end} onChange={(event) => update('end', event.target.value)} /></Field><Field label="Lieu ou visioconférence" className="field-full"><Input value={form.location} onChange={(event) => update('location', event.target.value)} placeholder="Adresse, visio ou téléphone" /></Field>{form.type === 'Intervention' && <Field label="Valeur estimée (€)"><Input type="number" min="0" step="0.01" value={form.amount} onChange={(event) => update('amount', Number(event.target.value))} /></Field>}<Field label={isParamedical(data.company) ? 'Description administrative' : 'Description'} className="field-full"><textarea className="textarea" value={form.description} onChange={(event) => update('description', event.target.value)} placeholder={isParamedical(data.company) ? 'Objet administratif uniquement, sans donnée médicale…' : 'Objectif, préparation, informations utiles…'} /></Field></div><div className="modal-actions"><Button type="button" onClick={onClose}>Annuler</Button><Button type="submit" variant="primary" icon={initialType === 'Intervention' ? Wrench : CalendarDays}>{initialEvent ? 'Enregistrer' : 'Ajouter à l’agenda'}</Button></div></form></Modal>;
}

export function DocumentFormModal({ data, kind, initialEvent, onClose, onSave }: { data: AppData; kind: DocumentKind; initialEvent?: CalendarEvent; onClose: () => void; onSave: (document: BusinessDocument) => void }) {
  const parties = getBillableParties(data);
  const [partyId, setPartyId] = useState(initialEvent?.partyId ?? parties[0]?.id ?? '');
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState(addDays(today(), data.company.paymentDelay));
  const [regime, setRegime] = useState<FiscalRegime>(data.company.regime);
  const [status, setStatus] = useState<DocumentStatus>(kind === 'credit' ? 'Avoir' : 'Brouillon');
  const [paymentMethod, setPaymentMethod] = useState('Virement bancaire');
  const [originDocumentId, setOriginDocumentId] = useState('');
  const [notes, setNotes] = useState(initialEvent ? `Suite à l’intervention « ${initialEvent.title} » du ${initialEvent.date}.` : kind === 'quote' ? 'Devis valable 30 jours à compter de sa date d’émission.' : kind === 'credit' ? 'Avoir à rapprocher de la facture d’origine sélectionnée.' : 'Merci de votre confiance.');
  const [lines, setLines] = useState<DocumentLine[]>([{ id: createId('line'), description: initialEvent?.title ?? '', quantity: 1, unitPrice: initialEvent?.amount ?? 0, vatRate: 20, vatCategory: 'S' }]);
  const [catalogId, setCatalogId] = useState('');
  const [error, setError] = useState('');
  const catalogItems = getActiveCatalogItems(data);
  const originInvoices = data.documents.filter((document) => document.kind === 'invoice' && document.status !== 'Brouillon');
  const totals = documentTotals({ lines });

  function updateLine<K extends keyof DocumentLine>(id: string, field: K, value: DocumentLine[K]) {
    setLines((current) => current.map((line) => line.id === id ? { ...line, [field]: value } : line));
    setError('');
  }

  const updateVatRate = (id: string, vatRate: number) => {
    setLines((current) => current.map((line) => line.id === id ? { ...line, vatRate, vatCategory: vatRate > 0 ? 'S' : undefined, vatExemptionReason: '' } : line));
    setError('');
  };

  const updateVatCategory = (id: string, vatCategory?: VatCategory) => {
    setLines((current) => current.map((line) => line.id === id ? { ...line, vatCategory, vatExemptionReason: '' } : line));
    setError('');
  };

  const addCatalogItem = () => {
    const item = catalogItems.find((current) => current.id === catalogId);
    if (!item) return;
    setLines((current) => [...current, catalogItemToLine(item, createId('line'))]);
    setCatalogId('');
    setError('');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const party = data.parties.find((item) => item.id === partyId);
    const candidate: BusinessDocument = {
      id: '',
      kind,
      number: '',
      partyId,
      partyName: party?.name ?? '',
      issueDate,
      dueDate,
      status,
      regime,
      lines: lines.map((line) => ({ ...line, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice), vatExemptionReason: line.vatExemptionReason?.trim() ?? '' })),
      notes,
      paymentMethod,
      originDocumentId: kind === 'credit' ? originDocumentId : undefined,
      createdAt: '',
    };
    const originDocument = data.documents.find((document) => document.id === candidate.originDocumentId);
    const fiscalError = documentFiscalError(candidate, originDocument);
    if (fiscalError) { setError(fiscalError); return; }
    onSave(candidate);
  };

  const title = kind === 'invoice' ? 'Nouvelle facture' : kind === 'quote' ? 'Nouveau devis' : 'Nouvel avoir';
  return <Modal title={title} description="La numérotation séquentielle et la piste d’audit sont attribuées à l’enregistrement." onClose={onClose} wide><form onSubmit={submit}>
    <div className="form-section compact"><div className="form-grid form-grid-3">
      <Field label={isParamedical(data.company) ? 'Patient ou client payeur *' : 'Client *'}><select required className="select-input" value={partyId} onChange={(event) => setPartyId(event.target.value)}><option value="">Sélectionner</option><PartyOptions data={data} parties={parties} /></select></Field>
      <Field label="Date d’émission *"><Input required type="date" value={issueDate} onChange={(event) => { setIssueDate(event.target.value); setDueDate(addDays(event.target.value, data.company.paymentDelay)); }} /></Field>
      <Field label="Date d’échéance *"><Input required type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></Field>
      <Field label="Régime fiscal"><select className="select-input" value={regime} onChange={(event) => setRegime(event.target.value as FiscalRegime)}><option value="BIC">BIC</option><option value="BNC">BNC</option></select></Field>
      <Field label="Statut"><select className="select-input" value={status} onChange={(event) => setStatus(event.target.value as DocumentStatus)}>{kind === 'quote' ? <><option>Brouillon</option><option>Envoyée</option><option>Accepté</option><option>Refusé</option></> : kind === 'credit' ? <option>Avoir</option> : <><option>Brouillon</option><option>Envoyée</option><option>Payée</option><option>En retard</option></>}</select></Field>
      <Field label="Règlement"><select className="select-input" value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option>Virement bancaire</option><option>Chèque</option><option>Espèces</option><option>Carte bancaire</option><option>Prélèvement</option></select></Field>
      {kind === 'credit' && <Field label="Facture d’origine *" className="field-full" hint="La facture et l’avoir doivent concerner le même client."><select required className="select-input" value={originDocumentId} onChange={(event) => { const id = event.target.value; setOriginDocumentId(id); const origin = data.documents.find((document) => document.id === id); if (origin) setPartyId(origin.partyId); setError(''); }}><option value="">Sélectionner une facture émise</option>{originInvoices.map((document) => <option key={document.id} value={document.id}>{document.number} · {document.partyName} · {document.issueDate}</option>)}</select></Field>}
    </div></div>
    <div className="form-section compact">
      {catalogItems.length > 0 && <div className="catalog-picker"><div><strong>Ajouter depuis le catalogue</strong><small>Le prix HT et la TVA seront copiés dans la nouvelle ligne.</small></div><select className="select-input" value={catalogId} onChange={(event) => setCatalogId(event.target.value)}><option value="">Choisir un article…</option>{catalogItems.map((item) => <option key={item.id} value={item.id}>{item.name} · {formatCurrency(item.unitPrice, 2)} HT · TVA {item.vatRate} %</option>)}</select><Button type="button" size="sm" icon={Plus} disabled={!catalogId} onClick={addCatalogItem}>Ajouter</Button></div>}
      <div className="lines-heading"><div><h3>Prestations & produits</h3><p>TVA française uniquement · taux et régime à vérifier lors de l’émission.</p></div><Button type="button" size="sm" icon={Plus} onClick={() => { setLines((current) => [...current, { id: createId('line'), description: '', quantity: 1, unitPrice: 0, vatRate: 20, vatCategory: 'S' }]); setError(''); }}>Ajouter une ligne</Button></div>
      <div className="invoice-lines-editor"><div className="invoice-line-head"><span>Description</span><span>Qté</span><span>Prix unitaire HT</span><span>TVA</span><span>Total HT</span><span /></div>
        {lines.map((line) => <div className="invoice-line-item" key={line.id}>
          <div className="invoice-line-row"><Input required value={line.description} onChange={(event) => updateLine(line.id, 'description', event.target.value)} placeholder="Désignation de la prestation" /><Input required type="number" min="0.01" step="0.01" value={line.quantity} onChange={(event) => updateLine(line.id, 'quantity', Number(event.target.value))} /><Input required type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => updateLine(line.id, 'unitPrice', Number(event.target.value))} /><select className="select-input" value={line.vatRate} onChange={(event) => updateVatRate(line.id, Number(event.target.value))}><option value={20}>20 %</option><option value={10}>10 %</option><option value={5.5}>5,5 %</option><option value={2.1}>2,1 %</option><option value={0}>0 % / régime particulier</option></select><strong>{formatCurrency(line.quantity * line.unitPrice, 2)}</strong><button type="button" className="icon-button small danger-hover" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))} aria-label="Supprimer la ligne"><Trash2 size={15} /></button></div>
          {line.vatRate === 0 && <div className="invoice-line-fiscal"><Field label="Catégorie à 0 % *" hint="Le taux zéro ne détermine pas à lui seul le régime juridique."><select required className="select-input" value={line.vatCategory ?? ''} onChange={(event) => updateVatCategory(line.id, event.target.value ? event.target.value as VatCategory : undefined)}><option value="">Choisir le régime</option><option value="E">E — Exonération de TVA</option><option value="AE">AE — Autoliquidation</option></select></Field><Field label="Motif juridique *" hint="Repris dans le PDF, le CII et l’UBL ; faites-le valider."><Input required maxLength={255} value={line.vatExemptionReason ?? ''} onChange={(event) => updateLine(line.id, 'vatExemptionReason', event.target.value)} placeholder={line.vatCategory === 'AE' ? 'Ex. Autoliquidation de la TVA par le preneur' : 'Ex. TVA non applicable, article 293 B du CGI'} /></Field></div>}
        </div>)}
      </div>
      <div className="invoice-totals"><div><span>Sous-total HT</span><strong>{formatCurrency(totals.subtotal, 2)}</strong></div><div><span>TVA</span><strong>{formatCurrency(totals.vat, 2)}</strong></div><div className="grand-total"><span>Total {kind === 'credit' ? 'de l’avoir' : 'TTC'}</span><strong>{formatCurrency(totals.total, 2)}</strong></div></div>
    </div>
    <Field label="Mentions & notes"><textarea className="textarea" value={notes} onChange={(event) => setNotes(event.target.value)} /><span className="field-hint">Les pénalités de retard, l’escompte éventuel et les mentions obligatoires sont ajoutés au document final.</span></Field>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><Button type="button" onClick={onClose}>Annuler</Button><Button type="submit" variant="primary" icon={FileText}>Enregistrer {kind === 'invoice' ? 'la facture' : kind === 'quote' ? 'le devis' : 'l’avoir'}</Button></div>
  </form></Modal>;
}
