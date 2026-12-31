import { useState, type FormEvent } from 'react';
import type { CatalogItem, CatalogItemKind } from '../types';
import { createId } from '../lib/utils';
import { catalogValidationError } from '../lib/catalog';
import { Button, Field, Input, Modal } from './UI';

interface CatalogFormModalProps {
  item?: CatalogItem;
  onClose: () => void;
  onSave: (item: CatalogItem) => void;
  onDelete: (id: string) => void;
}

export default function CatalogFormModal({ item, onClose, onSave, onDelete }: CatalogFormModalProps) {
  const [form, setForm] = useState({
    name: item?.name ?? '',
    description: item?.description ?? '',
    kind: item?.kind ?? 'Prestation' as CatalogItemKind,
    unit: item?.unit ?? 'Forfait',
    unitPrice: item?.unitPrice ?? 0,
    vatRate: item?.vatRate ?? 20,
    active: item?.active ?? true,
  });
  const [error, setError] = useState('');
  const update = <K extends keyof typeof form,>(field: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [field]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: CatalogItem = {
      ...form,
      id: item?.id ?? createId('catalog'),
      unitPrice: Number(form.unitPrice),
      createdAt: item?.createdAt ?? new Date().toISOString(),
    };
    const validationError = catalogValidationError(next);
    if (validationError) { setError(validationError); return; }
    onSave(next);
  };

  return <Modal title={item ? 'Modifier l’article' : 'Nouvel article'} description="Réutilisez cet article dans vos devis et factures avec son prix HT et sa TVA." onClose={onClose} wide><form onSubmit={submit}>
    <div className="form-grid form-grid-2"><Field label="Nom *" className="field-full"><Input required autoFocus value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="Ex. Atelier de cadrage" /></Field><Field label="Type"><select className="select-input" value={form.kind} onChange={(event) => { const kind = event.target.value as CatalogItemKind; setForm((current) => ({ ...current, kind, unit: kind === 'Produit' ? 'Unité' : 'Forfait' })); }}><option>Prestation</option><option>Produit</option></select></Field><Field label="Unité *"><Input required value={form.unit} onChange={(event) => update('unit', event.target.value)} placeholder="Heure, forfait, unité…" /></Field><Field label="Prix unitaire HT (€) *"><Input required type="number" min="0" step="0.01" value={form.unitPrice} onChange={(event) => update('unitPrice', Number(event.target.value))} /></Field><Field label="TVA"><select className="select-input" value={form.vatRate} onChange={(event) => update('vatRate', Number(event.target.value))}><option value={20}>20 %</option><option value={10}>10 %</option><option value={5.5}>5,5 %</option><option value={2.1}>2,1 %</option><option value={0}>0 % / exonération</option></select></Field><Field label="Statut"><select className="select-input" value={form.active ? 'Actif' : 'Archivé'} onChange={(event) => update('active', event.target.value === 'Actif')}><option>Actif</option><option>Archivé</option></select></Field><Field label="Description" className="field-full"><textarea className="textarea" value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="Contenu, durée ou précisions de l’article…" /></Field></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions"><div>{item && <Button type="button" variant="danger" onClick={() => { if (window.confirm(`Supprimer l’article « ${item.name} » ?`)) onDelete(item.id); }}>Supprimer</Button>}</div><div><Button type="button" onClick={onClose}>Annuler</Button><Button type="submit" variant="primary">{item ? 'Enregistrer' : 'Créer l’article'}</Button></div></div>
  </form></Modal>;
}
