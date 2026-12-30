import { useState, type FormEvent } from 'react';
import { CalendarDays, FileText, LockKeyhole, UserRound } from 'lucide-react';
import type { Company, FiscalRegime, Party, PartyKind } from '../types';
import { createId } from '../lib/utils';
import { isParamedical } from '../lib/workspace';
import { Button, Field, Input, Modal } from './UI';

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date: string, days: number) => {
  const result = new Date(`${date}T12:00:00`);
  result.setDate(result.getDate() + days);
  return result.toISOString().slice(0, 10);
};

interface PartyFormModalProps {
  company: Company;
  kind: PartyKind;
  onClose: () => void;
  onSave: (party: Party) => void;
}

export function PartyFormModal({ company, kind, onClose, onSave }: PartyFormModalProps) {
  const patient = kind === 'patient';
  const paramedical = isParamedical(company);
  const [form, setForm] = useState({
    name: '', contact: '', email: '', phone: '', address: '', postalCode: '', city: '', country: 'France',
    siren: '', siret: '', vatNumber: '', regime: company.regime as FiscalRegime,
    status: (patient ? 'Actif' : 'Prospect') as Party['status'], tags: '', consent: false, notes: '',
  });
  const update = (field: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [field]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const date = today();
    onSave({
      id: createId('party'),
      kind,
      name: form.name.trim(),
      contact: patient ? form.name.trim() : form.contact.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      postalCode: form.postalCode.trim(),
      city: form.city.trim(),
      country: form.country.trim(),
      siren: patient ? '' : form.siren.trim(),
      siret: patient ? '' : form.siret.trim(),
      vatNumber: patient ? '' : form.vatNumber.trim(),
      regime: patient ? company.regime : form.regime,
      status: form.status,
      tags: form.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      consent: form.consent,
      consentDate: form.consent ? date : '',
      retentionUntil: addDays(date, 365 * company.retentionYears),
      notes: form.notes.trim(),
      createdAt: date,
      lastActivity: date,
      totalBilled: 0,
    });
  };
  const title = patient ? 'Ajouter un patient' : kind === 'supplier' ? 'Ajouter un fournisseur' : paramedical ? 'Ajouter un client / payeur' : 'Ajouter un client';

  return <Modal title={title} description={patient ? 'Fiche administrative distincte des clients & payeurs. Aucune donnée médicale n’est demandée.' : 'Les champs obligatoires sont limités aux informations nécessaires à la relation et à la facturation.'} onClose={onClose} wide>
    <form onSubmit={submit}>
      <div className="form-section"><div className="form-section-title"><UserRound size={17} /><div><h3>Identité</h3><p>{patient ? 'Identité administrative et coordonnées du patient.' : 'Informations de facturation et contact principal.'}</p></div></div><div className="form-grid form-grid-2">
        <Field label={patient ? 'Nom et prénom du patient *' : kind === 'supplier' ? 'Nom de la structure *' : paramedical ? 'Nom du client / payeur *' : 'Nom de la structure *'}><Input required value={form.name} onChange={(event) => update('name', event.target.value)} placeholder={patient ? 'Nom et prénom' : 'Ex. Maison Lambert'} /></Field>
        {!patient && <Field label="Contact principal *"><Input required value={form.contact} onChange={(event) => update('contact', event.target.value)} placeholder="Prénom et nom" /></Field>}
        <Field label={patient ? 'E-mail' : 'E-mail professionnel *'}><Input required={!patient} type="email" value={form.email} onChange={(event) => update('email', event.target.value)} placeholder={patient ? 'Facultatif' : 'contact@entreprise.fr'} /></Field>
        <Field label="Téléphone"><Input value={form.phone} onChange={(event) => update('phone', event.target.value)} placeholder="06 00 00 00 00" /></Field>
      </div></div>
      <div className="form-section"><div className="form-section-title"><FileText size={17} /><div><h3>{patient ? 'Adresse administrative' : 'Adresse & informations fiscales'}</h3><p>{patient ? 'Utilisée pour le suivi administratif et les documents.' : 'Utilisées pour les documents et les exports comptables.'}</p></div></div><div className="form-grid form-grid-2">
        <Field label="Adresse" className="field-full"><Input value={form.address} onChange={(event) => update('address', event.target.value)} placeholder="Numéro et rue" /></Field>
        <Field label="Code postal"><Input value={form.postalCode} onChange={(event) => update('postalCode', event.target.value)} /></Field>
        <Field label="Ville"><Input value={form.city} onChange={(event) => update('city', event.target.value)} /></Field>
        <Field label="Pays"><Input value={form.country} onChange={(event) => update('country', event.target.value)} /></Field>
        {!patient && <><Field label="SIREN"><Input value={form.siren} onChange={(event) => update('siren', event.target.value)} placeholder="000 000 000" /></Field><Field label="SIRET"><Input value={form.siret} onChange={(event) => update('siret', event.target.value)} placeholder="000 000 000 00000" /></Field><Field label="N° de TVA intracommunautaire"><Input value={form.vatNumber} onChange={(event) => update('vatNumber', event.target.value)} placeholder="FR 00 000000000" /></Field><Field label="Régime"><select className="select-input" value={form.regime} onChange={(event) => update('regime', event.target.value)}><option value="BIC">BIC · Bénéfices industriels et commerciaux</option><option value="BNC">BNC · Bénéfices non commerciaux</option></select></Field></>}
        <Field label="Statut"><select className="select-input" value={form.status} onChange={(event) => update('status', event.target.value)}>{!patient && <option>Prospect</option>}<option>Actif</option><option>Archivé</option></select></Field>
        <Field label="Étiquettes" hint="Séparées par des virgules, sans information médicale"><Input value={form.tags} onChange={(event) => update('tags', event.target.value)} placeholder={patient ? 'Nouveau patient, Cabinet…' : 'B2B, Régulier'} /></Field>
      </div></div>
      <div className="form-section"><div className="form-section-title"><CalendarDays size={17} /><div><h3>Confidentialité</h3><p>Traçabilité des choix de la personne concernée.</p></div></div>
        {patient && <div className="form-notice"><LockKeyhole size={16} /><span>Ne saisissez aucun diagnostic, traitement, NIR ou donnée de santé dans cette fiche ou ses notes.</span></div>}
        <label className="checkbox-row"><input type="checkbox" checked={form.consent} onChange={(event) => update('consent', event.target.checked)} /><span><strong>Consentement recueilli pour les communications</strong><small>La facturation et les obligations légales reposent sur une autre base juridique.</small></span></label>
        <Field label={patient ? 'Notes administratives' : 'Notes de suivi'}><textarea className="textarea" value={form.notes} onChange={(event) => update('notes', event.target.value)} placeholder={patient ? 'Préférences administratives uniquement, sans donnée de santé…' : 'Contexte, préférences, historique utile…'} /></Field>
      </div>
      <div className="modal-actions"><Button type="button" onClick={onClose}>Annuler</Button><Button type="submit" variant="primary">Enregistrer la fiche</Button></div>
    </form>
  </Modal>;
}
