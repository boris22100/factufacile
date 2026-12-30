import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, FileText, List, MapPin, Plus, Search, UserRound, Wrench } from 'lucide-react';
import type { AppData, CalendarEvent, EventKind } from '../types';
import { formatCurrency, formatDate, statusTone } from '../lib/utils';
import { isParamedical } from '../lib/workspace';
import { Avatar, Badge, Button, Card, EmptyState, Modal, PageHeader, SearchInput } from '../components/UI';

interface AgendaProps {
  data: AppData;
  mode: 'agenda' | 'interventions';
  selectedId?: string;
  onAdd: (type?: EventKind) => void;
  onUpdate: (event: CalendarEvent) => void;
  onCreateInvoice: (event: CalendarEvent) => void;
  onClearSelection: () => void;
  notify: (message: string) => void;
}

const week = [
  { date: '2026-12-28', day: 'Lun', number: '28' },
  { date: '2026-12-29', day: 'Mar', number: '29' },
  { date: '2026-12-30', day: 'Mer', number: '30' },
  { date: '2026-12-31', day: 'Jeu', number: '31' },
  { date: '2027-01-01', day: 'Ven', number: '01' },
  { date: '2027-01-02', day: 'Sam', number: '02' },
  { date: '2027-01-03', day: 'Dim', number: '03' },
];

const typeClass = (type: EventKind) => type === 'Intervention' ? 'intervention' : type === 'Rendez-vous' ? 'appointment' : type === 'Réunion' ? 'meeting' : 'deadline';

export default function Agenda({ data, mode, selectedId, onAdd, onUpdate, onCreateInvoice, onClearSelection, notify }: AgendaProps) {
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'week' | 'list'>(mode === 'interventions' ? 'list' : 'week');
  const [typeFilter, setTypeFilter] = useState('Tous');
  const [localSelectedId, setLocalSelectedId] = useState('');
  useEffect(() => { if (selectedId) setLocalSelectedId(selectedId); }, [selectedId]);
  useEffect(() => { setView(mode === 'interventions' ? 'list' : 'week'); setTypeFilter(mode === 'interventions' ? 'Intervention' : 'Tous'); }, [mode]);
  const events = useMemo(() => data.events.filter((event) => (mode === 'agenda' || event.type === 'Intervention') && (typeFilter === 'Tous' || event.type === typeFilter) && `${event.title} ${event.partyName} ${event.location}`.toLowerCase().includes(search.toLowerCase())), [data.events, mode, typeFilter, search]);
  const selected = data.events.find((event) => event.id === localSelectedId);
  const closeDetail = () => { setLocalSelectedId(''); onClearSelection(); };
  const paramedical = isParamedical(data.company);
  const title = mode === 'agenda' ? paramedical ? 'Agenda de soins' : 'Agenda' : paramedical ? 'Soins & interventions' : 'Interventions';
  const description = mode === 'agenda' ? paramedical ? 'Planifiez les rendez-vous patients et les échanges administratifs, sans données médicales dans les descriptions.' : 'Planifiez vos rendez-vous, réunions et échéances sans changer d’outil.' : paramedical ? 'Planifiez, suivez et facturez vos soins et interventions.' : 'Planifiez, suivez et facturez vos interventions sur site ou à distance.';

  return <div className="page agenda-page">
    <PageHeader eyebrow="Activité" title={title} description={description} actions={<><div className="view-switch"><button className={view === 'week' ? 'active' : ''} onClick={() => setView('week')}><CalendarDays size={15} /> Semaine</button><button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={15} /> Liste</button></div><Button variant="primary" icon={Plus} onClick={() => onAdd(mode === 'interventions' ? 'Intervention' : 'Rendez-vous')}>{mode === 'agenda' ? 'Nouveau rendez-vous' : 'Planifier une intervention'}</Button></>} />
    {mode === 'interventions' && <div className="mini-stat-grid"><Card><span className="kpi-icon blue"><Wrench size={19} /></span><div><strong>{data.events.filter((event) => event.type === 'Intervention' && event.status !== 'Terminé').length}</strong><span>Interventions à venir</span></div></Card><Card><span className="kpi-icon green"><CheckCircle2 size={19} /></span><div><strong>{data.events.filter((event) => event.type === 'Intervention' && event.status === 'Terminé').length}</strong><span>Terminées ce mois</span></div></Card><Card><span className="kpi-icon violet"><FileText size={19} /></span><div><strong>{formatCurrency(data.events.filter((event) => event.type === 'Intervention').reduce((sum, event) => sum + event.amount, 0))}</strong><span>Valeur planifiée</span></div></Card></div>}
    <div className="agenda-layout"><Card className="calendar-card"><div className="calendar-toolbar"><div className="calendar-nav"><button className="icon-button small" aria-label="Semaine précédente"><ChevronLeft size={17} /></button><strong>28 déc. – 3 janv. 2027</strong><button className="icon-button small" aria-label="Semaine suivante"><ChevronRight size={17} /></button><Button size="sm" onClick={() => notify('Vous êtes sur la semaine en cours')}>Aujourd’hui</Button></div><div className="calendar-filters"><SearchInput value={search} onChange={setSearch} placeholder="Filtrer l’agenda…" /><select className="select-input" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option>Tous</option><option>Rendez-vous</option><option>Intervention</option><option>Réunion</option><option>Échéance</option></select></div></div>
      {events.length === 0 ? <EmptyState title="Aucun événement" description="Aucun créneau ne correspond à vos filtres." action={<Button variant="primary" icon={Plus} onClick={() => onAdd(mode === 'interventions' ? 'Intervention' : 'Rendez-vous')}>Créer un événement</Button>} /> : view === 'week' ? <div className="week-calendar"><div className="week-header"><div className="time-gutter-head">GMT+1</div>{week.map((day) => <div key={day.date} className={`week-day-head ${day.date === '2026-12-30' ? 'current' : ''}`}><span>{day.day}</span><strong>{day.number}</strong>{day.date === '2026-12-30' && <small>Auj.</small>}</div>)}</div><div className="week-body"><div className="time-gutter">{['08:00', '10:00', '12:00', '14:00', '16:00', '18:00'].map((time) => <span key={time}>{time}</span>)}</div>{week.map((day) => <div key={day.date} className={`week-column ${day.date === '2026-12-30' ? 'current' : ''}`}><div className="week-lines">{[0, 1, 2, 3, 4, 5].map((line) => <span key={line} />)}</div><div className="week-events">{events.filter((event) => event.date === day.date).map((event) => <button key={event.id} className={`calendar-event event-${typeClass(event.type)}`} onClick={() => setLocalSelectedId(event.id)}><span><Clock3 size={11} />{event.start}</span><strong>{event.title}</strong><small>{event.partyName}</small></button>)}{events.filter((event) => event.date === day.date).length === 0 && <span className="empty-day">—</span>}</div></div>)}</div></div> : <div className="event-list">{[...events].sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`)).map((event) => <button className="event-list-item" key={event.id} onClick={() => setLocalSelectedId(event.id)}><span className={`event-list-icon event-${typeClass(event.type)}`}>{event.type === 'Intervention' ? <Wrench size={18} /> : <CalendarDays size={18} />}</span><span className="event-list-date"><strong>{formatDate(event.date, { day: '2-digit', month: 'short' })}</strong><small>{event.start} – {event.end}</small></span><span className="event-list-main"><strong>{event.title}</strong><small><UserRound size={12} />{event.partyName}<MapPin size={12} />{event.location}</small></span><Badge tone={statusTone(event.status)} dot>{event.status}</Badge><span className="event-list-type">{event.type}</span></button>)}</div>}
    </Card><div className="agenda-side"><Card className="week-load-card"><div className="card-header"><div><h2>Charge de la semaine</h2><p>Du 28 décembre au 3 janvier</p></div></div><div className="load-ring-wrap"><div className="load-ring"><div><strong>68<span>%</span></strong><small>occupée</small></div></div></div><div className="load-legend"><div><span><i className="legend-dot violet-bg" />Rendez-vous</span><strong>4 h</strong></div><div><span><i className="legend-dot green-bg" />Interventions</span><strong>6 h 30</strong></div><div><span><i className="legend-dot orange-bg" />Réunions</span><strong>2 h</strong></div></div><div className="load-note"><Clock3 size={15} /><span>Il vous reste <strong>6 h 30</strong> disponibles cette semaine.</span></div></Card><Card className="agenda-tip-card"><span className="tip-icon"><CalendarDays size={20} /></span><h3>Ne manquez plus une échéance</h3><p>Les relances de devis et les dates de règlement apparaissent automatiquement dans votre agenda.</p><button onClick={() => notify('Les échéances automatiques sont activées dans ce prototype')}>Gérer les automatismes <span>→</span></button></Card></div></div>
    {selected && <Modal title={selected.title} description={`${selected.type} · ${formatDate(selected.date, { weekday: 'long', day: 'numeric', month: 'long' })}`} onClose={closeDetail}><div className="event-detail"><div className="event-detail-status"><Badge tone={statusTone(selected.status)} dot>{selected.status}</Badge><span className={`event-type-label event-${typeClass(selected.type)}`}>{selected.type}</span></div><div className="event-detail-grid"><div><Clock3 size={17} /><span><small>Horaire</small><strong>{selected.start} – {selected.end}</strong></span></div><div><UserRound size={17} /><span><small>{paramedical ? 'Patient / client' : 'Contact'}</small><strong>{selected.partyName}</strong></span></div><div><MapPin size={17} /><span><small>Lieu</small><strong>{selected.location}</strong></span></div>{selected.amount > 0 && <div><FileText size={17} /><span><small>Valeur estimée</small><strong>{formatCurrency(selected.amount)}</strong></span></div>}</div><div className="event-description"><h4>Description</h4><p>{selected.description || 'Aucune description.'}</p></div><div className="modal-actions"><Button icon={Check} onClick={() => { onUpdate({ ...selected, status: selected.status === 'Terminé' ? 'Confirmé' : 'Terminé' }); notify('Statut de l’événement mis à jour'); }}>{selected.status === 'Terminé' ? 'Rouvrir' : 'Marquer comme terminé'}</Button>{selected.type === 'Intervention' && <Button variant="primary" icon={FileText} onClick={() => { onCreateInvoice(selected); closeDetail(); }}>Créer une facture</Button>}</div></div></Modal>}
  </div>;
}
