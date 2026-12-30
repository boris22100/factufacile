import { useEffect, useMemo, useState } from 'react';
import { Archive, Building2, Download, Mail, MapPin, MoreHorizontal, Phone, Plus, ShieldCheck, Trash2, UserRound } from 'lucide-react';
import type { AppData, Party, PartyKind } from '../types';
import { csvCell, downloadFile, formatCurrency, formatDate, statusTone } from '../lib/utils';
import { isParamedical, partyKindLabel } from '../lib/workspace';
import { Avatar, Badge, Button, Card, EmptyState, Modal, PageHeader, SearchInput } from '../components/UI';

interface ContactsProps {
  data: AppData;
  kind: PartyKind;
  selectedId?: string;
  onAdd: () => void;
  onUpdate: (party: Party) => void;
  onDelete: (id: string) => void;
  onClearSelection: () => void;
  notify: (message: string) => void;
}

export default function Contacts({ data, kind, selectedId, onAdd, onUpdate, onDelete, onClearSelection, notify }: ContactsProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('Tous');
  const [localSelectedId, setLocalSelectedId] = useState('');
  const [menuOpen, setMenuOpen] = useState('');
  useEffect(() => { if (selectedId) setLocalSelectedId(selectedId); }, [selectedId]);
  const paramedical = isParamedical(data.company);
  const patient = kind === 'patient';
  const supplier = kind === 'supplier';
  const title = patient ? 'Patients' : kind === 'client' ? paramedical ? 'Clients & payeurs' : 'Clients' : 'Fournisseurs';
  const singular = patient ? 'patient' : kind === 'client' ? paramedical ? 'client / payeur' : 'client' : 'fournisseur';
  const addLabel = patient ? 'Ajouter un patient' : kind === 'client' ? paramedical ? 'Ajouter un client / payeur' : 'Ajouter un client' : 'Ajouter un fournisseur';
  const allLabel = patient ? 'Tous les patients' : kind === 'client' ? paramedical ? 'Tous les clients & payeurs' : 'Tous les clients' : 'Tous les fournisseurs';
  const statuses = patient ? ['Tous', 'Actif', 'Archivé'] : ['Tous', 'Actif', 'Prospect', 'Archivé'];
  const description = patient ? 'Centralisez les coordonnées administratives, les rendez-vous et les consentements, séparément des clients & payeurs.' : kind === 'client' ? paramedical ? 'Gérez les organismes, institutions et autres payeurs distinctement des patients.' : 'Centralisez vos contacts, vos échanges et vos consentements.' : 'Gardez une vision claire de vos partenaires et de leurs coordonnées.';
  const parties = useMemo(() => data.parties.filter((party) => party.kind === kind && (filter === 'Tous' || party.status === filter) && `${party.name} ${party.contact} ${party.email} ${party.city} ${party.tags.join(' ')}`.toLowerCase().includes(search.toLowerCase())), [data.parties, kind, filter, search]);
  const selected = data.parties.find((party) => party.id === localSelectedId && party.kind === kind);
  const closeDetail = () => { setLocalSelectedId(''); onClearSelection(); };
  const exportParty = (party: Party) => {
    downloadFile(`${party.name.toLowerCase().replaceAll(' ', '-')}-rgpd.json`, JSON.stringify(party, null, 2), 'application/json');
    notify(`Export des données de ${party.name} téléchargé`);
  };
  const exportDirectory = () => {
    const header = ['Nom', ...(patient ? [] : ['Contact']), 'Email', 'Téléphone', 'Ville', 'Statut'];
    const rows = data.parties.filter((party) => party.kind === kind).map((party) => [party.name, ...(patient ? [] : [party.contact]), party.email, party.phone, party.city, party.status]);
    downloadFile(`${kind}s.csv`, `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')}`, 'text/csv;charset=utf-8');
    notify('Annuaire exporté au format CSV');
  };

  return <div className="page contacts-page">
    <PageHeader eyebrow={patient ? 'Suivi administratif' : paramedical && kind === 'client' ? 'Relations de facturation' : 'Relation client'} title={title} description={description} actions={<Button variant="primary" icon={Plus} onClick={onAdd}>{addLabel}</Button>} />
    <div className="gdpr-banner"><span className="gdpr-banner-icon"><ShieldCheck size={21} /></span><div><strong>{patient ? 'Une base patients administrative et confidentielle' : 'Une base de contacts respectueuse du RGPD'}</strong><p>{patient ? 'Aucune donnée médicale n’est demandée. Finalité, consentement et durée de conservation sont documentés pour chaque fiche.' : 'Finalité, consentement et durée de conservation sont documentés pour chaque fiche. Les exports et suppressions sont traçables.'}</p></div><button onClick={() => notify(`Registre RGPD : ${data.parties.length} fiches documentées.`)}>Voir le registre <span>↗</span></button></div>
    <Card className="list-card">
      <div className="list-toolbar"><div className="filter-tabs">{statuses.map((item) => <button key={item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>{item === 'Tous' ? allLabel : item === 'Actif' ? 'Actifs' : item === 'Prospect' ? 'Prospects' : 'Archivés'}<span>{item === 'Tous' ? data.parties.filter((party) => party.kind === kind).length : data.parties.filter((party) => party.kind === kind && party.status === item).length}</span></button>)}</div><div className="list-tools"><SearchInput value={search} onChange={setSearch} placeholder={`Rechercher ${patient ? 'un patient' : kind === 'client' ? paramedical ? 'un client / payeur' : 'un client' : 'un fournisseur'}…`} /><Button icon={Download} onClick={exportDirectory}>Exporter</Button></div></div>
      {parties.length ? <div className="table-wrap"><table className="data-table contacts-table"><thead><tr><th>{partyKindLabel(kind, data.company)}</th>{!patient && <th>Contact</th>}<th>Localisation</th>{!patient && <th>Régime</th>}<th>Dernière activité</th>{!supplier && <th>Total facturé</th>}<th>Statut</th><th /></tr></thead><tbody>{parties.map((party, index) => <tr key={party.id} onClick={() => setLocalSelectedId(party.id)}><td><div className="cell-person"><Avatar name={party.name} color={['violet', 'blue', 'orange', 'green'][index % 4]} /><span><strong>{party.name}</strong><small>{party.tags.join(' · ')}</small></span></div></td>{!patient && <td><div className="contact-cell"><strong>{party.contact}</strong><span>{party.email}</span></div></td>}<td><span className="location-cell"><MapPin size={14} />{party.city}</span></td>{!patient && <td><span className="regime-label">{party.regime}</span></td>}<td className="muted-cell">{formatDate(party.lastActivity)}</td>{!supplier && <td><strong>{party.totalBilled ? formatCurrency(party.totalBilled) : '—'}</strong></td>}<td><Badge tone={statusTone(party.status)} dot>{party.status}</Badge></td><td><div className="row-menu-wrap"><button className="icon-button small" onClick={(event) => { event.stopPropagation(); setMenuOpen(menuOpen === party.id ? '' : party.id); }} aria-label="Actions"><MoreHorizontal size={18} /></button>{menuOpen === party.id && <div className="row-menu" onClick={(event) => event.stopPropagation()}><button onClick={() => { setLocalSelectedId(party.id); setMenuOpen(''); }}><UserRound size={14} /> Voir la fiche</button><button onClick={() => { exportParty(party); setMenuOpen(''); }}><Download size={14} /> Exporter les données</button></div>}</div></td></tr>)}</tbody></table></div> : <EmptyState title={`Aucun ${singular} trouvé`} description="Modifiez votre recherche ou ajoutez une nouvelle fiche." action={<Button variant="primary" icon={Plus} onClick={onAdd}>{addLabel}</Button>} />}
      <div className="table-footer"><span>Affichage de <strong>{parties.length}</strong> sur {data.parties.filter((party) => party.kind === kind).length} fiches</span><span className="sync-label"><span /> Données synchronisées</span></div>
    </Card>
    {selected && <Modal title={selected.name} description={patient ? 'Fiche patient · informations administratives et confidentialité' : `${partyKindLabel(selected.kind, data.company)} · informations et préférences RGPD`} onClose={closeDetail} wide><div className="party-detail">
      <div className="party-detail-hero"><Avatar name={selected.name} size="lg" color="violet" /><div><h3>{selected.name}</h3><p>{selected.contact} · {selected.tags.join(' · ')}</p></div><Badge tone={statusTone(selected.status)} dot>{selected.status}</Badge></div>
      <div className="detail-grid"><div className="detail-section"><h4><Building2 size={16} /> Coordonnées</h4><dl><div><dt>Adresse</dt><dd>{selected.address}<br />{selected.postalCode} {selected.city}, {selected.country}</dd></div><div><dt>E-mail</dt><dd><Mail size={13} /> {selected.email || 'Non renseigné'}</dd></div><div><dt>Téléphone</dt><dd><Phone size={13} /> {selected.phone || 'Non renseigné'}</dd></div>{!patient && <div><dt>Identifiants</dt><dd>{selected.siret || 'Non renseigné'}<br />{selected.vatNumber || 'TVA non renseignée'}</dd></div>}</dl></div>
        <div className="detail-section"><h4><ShieldCheck size={16} /> Confidentialité & RGPD</h4><dl><div><dt>Consentement</dt><dd><Badge tone={selected.consent ? 'success' : 'warning'}>{selected.consent ? 'Recueilli' : 'Non recueilli'}</Badge></dd></div><div><dt>Date de consentement</dt><dd>{formatDate(selected.consentDate)}</dd></div><div><dt>Conservation jusqu’au</dt><dd>{formatDate(selected.retentionUntil)}</dd></div>{!patient && <div><dt>Régime fiscal</dt><dd>{selected.regime}</dd></div>}</dl><div className="detail-note">{patient ? 'Données collectées pour la gestion administrative du suivi et la facturation. Aucune donnée médicale ne doit être ajoutée.' : `Les données sont collectées pour la gestion de la relation ${selected.kind === 'client' ? 'client' : 'fournisseur'} et la facturation.`}</div></div></div>
      <div className="detail-section notes-section"><h4>{patient ? 'Notes administratives' : 'Notes de suivi'}</h4><p>{selected.notes || 'Aucune note pour le moment.'}</p>{patient && <div className="detail-note">Ne saisissez aucun diagnostic, traitement, NIR ou donnée de santé.</div>}</div>
      <div className="detail-actions"><Button icon={Download} onClick={() => exportParty(selected)}>Exporter mes données</Button><Button icon={Archive} onClick={() => { onUpdate({ ...selected, status: selected.status === 'Archivé' ? 'Actif' : 'Archivé' }); notify('Statut de la fiche mis à jour'); }}>{selected.status === 'Archivé' ? 'Réactiver' : 'Archiver'}</Button><Button variant="danger" icon={Trash2} onClick={() => { if (window.confirm(`Supprimer définitivement ${selected.name} ?`)) { onDelete(selected.id); closeDetail(); notify('Fiche supprimée'); } }}>Supprimer</Button></div>
    </div></Modal>}
  </div>;
}
