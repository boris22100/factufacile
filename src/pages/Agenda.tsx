import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock3, FileText, List, MapPin, Plus, UserRound, Wrench } from 'lucide-react';
import type { AppData, CalendarEvent, EventKind } from '../types';
import { formatCurrency, formatDate, statusTone } from '../lib/utils';
import { isParamedical } from '../lib/workspace';
import { addDays, AGENDA_HOUR_HEIGHT, formatDuration, formatMinutesTime, formatWeekRange, getCalendarBounds, getEventDurationMinutes, getWeekDays, getWeekLoad, layoutDayEvents, startOfWeek, toDateInput } from '../lib/agenda';
import { Avatar, Badge, Button, Card, EmptyState, Modal, PageHeader, SearchInput } from '../components/UI';

interface AgendaProps {
  data: AppData;
  mode: 'agenda' | 'interventions';
  selectedId?: string;
  initialDate?: string;
  onAdd: (type?: EventKind, date?: string) => void;
  onUpdate: (event: CalendarEvent) => void;
  onCreateInvoice: (event: CalendarEvent) => void;
  onClearSelection: () => void;
  notify: (message: string) => void;
}

const typeClass = (type: EventKind) => type === 'Intervention' ? 'intervention' : type === 'Rendez-vous' ? 'appointment' : type === 'Réunion' ? 'meeting' : 'deadline';
const loadTypes: { type: EventKind; className: string }[] = [
  { type: 'Rendez-vous', className: 'violet-bg' },
  { type: 'Intervention', className: 'green-bg' },
  { type: 'Réunion', className: 'orange-bg' },
  { type: 'Échéance', className: 'blue-bg' },
];

export default function Agenda({ data, mode, selectedId, initialDate, onAdd, onUpdate, onCreateInvoice, onClearSelection, notify }: AgendaProps) {
  const today = initialDate ?? toDateInput(new Date());
  const [weekAnchor, setWeekAnchor] = useState(() => startOfWeek(today));
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'week' | 'list'>(mode === 'interventions' ? 'list' : 'week');
  const [typeFilter, setTypeFilter] = useState('Tous');
  const [localSelectedId, setLocalSelectedId] = useState('');
  const weekDays = useMemo(() => getWeekDays(weekAnchor, today), [weekAnchor, today]);
  const weekDates = useMemo(() => new Set(weekDays.map((day) => day.date)), [weekDays]);
  const allWeekEvents = useMemo(() => data.events.filter((event) => weekDates.has(event.date)), [data.events, weekDates]);
  const events = useMemo(() => allWeekEvents.filter((event) => (mode === 'agenda' || event.type === 'Intervention') && (typeFilter === 'Tous' || event.type === typeFilter) && `${event.title} ${event.partyName} ${event.location}`.toLowerCase().includes(search.toLowerCase())), [allWeekEvents, mode, typeFilter, search]);
  const bounds = useMemo(() => getCalendarBounds(events), [events]);
  const load = useMemo(() => getWeekLoad(allWeekEvents, weekDays), [allWeekEvents, weekDays]);
  const unscheduledEvents = events.filter((event) => getEventDurationMinutes(event) === 0);
  const selected = data.events.find((event) => event.id === localSelectedId);
  const defaultEventDate = weekDays.find((day) => day.isToday)?.date ?? weekDays[0].date;
  const interventionEvents = allWeekEvents.filter((event) => event.type === 'Intervention');
  const paramedical = isParamedical(data.company);
  const title = mode === 'agenda' ? paramedical ? 'Agenda de soins' : 'Agenda' : paramedical ? 'Soins & interventions' : 'Interventions';
  const description = mode === 'agenda' ? paramedical ? 'Planifiez les rendez-vous patients et les échanges administratifs, sans données médicales dans les descriptions.' : 'Planifiez vos rendez-vous, réunions et échéances sans changer d’outil.' : paramedical ? 'Planifiez, suivez et facturez vos soins et interventions.' : 'Planifiez, suivez et facturez vos interventions sur site ou à distance.';

  useEffect(() => { setView(mode === 'interventions' ? 'list' : 'week'); setTypeFilter(mode === 'interventions' ? 'Intervention' : 'Tous'); }, [mode]);
  useEffect(() => {
    if (!selectedId) return;
    const event = data.events.find((item) => item.id === selectedId);
    if (event) setWeekAnchor(startOfWeek(event.date));
    setLocalSelectedId(selectedId);
  }, [selectedId, data.events]);

  const closeDetail = () => { setLocalSelectedId(''); onClearSelection(); };
  const changeWeek = (offset: number) => setWeekAnchor((current) => addDays(startOfWeek(current), offset * 7));
  const titleFor = (event: CalendarEvent) => `${event.title} · ${event.partyName}`;

  return <div className="page agenda-page">
    <PageHeader eyebrow="Activité" title={title} description={description} actions={<><div className="view-switch"><button className={view === 'week' ? 'active' : ''} onClick={() => setView('week')}><CalendarDays size={15} /> Semaine</button><button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}><List size={15} /> Liste</button></div><Button variant="primary" icon={Plus} onClick={() => onAdd(mode === 'interventions' ? 'Intervention' : 'Rendez-vous', defaultEventDate)}>{mode === 'agenda' ? 'Nouveau rendez-vous' : 'Planifier une intervention'}</Button></>} />
    {mode === 'interventions' && <div className="mini-stat-grid"><Card><span className="kpi-icon blue"><Wrench size={19} /></span><div><strong>{interventionEvents.filter((event) => !['Terminé', 'Annulé'].includes(event.status)).length}</strong><span>Interventions de la semaine</span></div></Card><Card><span className="kpi-icon green"><CheckCircle2 size={19} /></span><div><strong>{interventionEvents.filter((event) => event.status === 'Terminé').length}</strong><span>Terminées cette semaine</span></div></Card><Card><span className="kpi-icon violet"><FileText size={19} /></span><div><strong>{formatCurrency(interventionEvents.filter((event) => event.status !== 'Annulé').reduce((sum, event) => sum + event.amount, 0))}</strong><span>Valeur planifiée</span></div></Card></div>}
    <div className="agenda-layout"><Card className="calendar-card"><div className="calendar-toolbar"><div className="calendar-nav"><button className="icon-button small" aria-label="Semaine précédente" onClick={() => changeWeek(-1)}><ChevronLeft size={17} /></button><strong>{formatWeekRange(weekDays)}</strong><button className="icon-button small" aria-label="Semaine suivante" onClick={() => changeWeek(1)}><ChevronRight size={17} /></button><Button size="sm" onClick={() => setWeekAnchor(startOfWeek(today))}>Aujourd’hui</Button></div><div className="calendar-filters"><SearchInput value={search} onChange={setSearch} placeholder="Filtrer l’agenda…" /><select className="select-input" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option>Tous</option><option>Rendez-vous</option><option>Intervention</option><option>Réunion</option><option>Échéance</option></select></div></div>
      {view === 'list' ? events.length === 0 ? <EmptyState title="Aucun événement" description="Aucun créneau ne correspond à cette semaine et à vos filtres." action={<Button variant="primary" icon={Plus} onClick={() => onAdd(mode === 'interventions' ? 'Intervention' : 'Rendez-vous', defaultEventDate)}>Créer un événement</Button>} /> : <div className="event-list">{[...events].sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`)).map((event) => <button className="event-list-item" key={event.id} onClick={() => setLocalSelectedId(event.id)}><span className={`event-list-icon event-${typeClass(event.type)}`}>{event.type === 'Intervention' ? <Wrench size={18} /> : <CalendarDays size={18} />}</span><span className="event-list-date"><strong>{formatDate(event.date, { day: '2-digit', month: 'short' })}</strong><small>{event.start} – {event.end}</small></span><span className="event-list-main"><strong>{event.title}</strong><small><UserRound size={12} />{event.partyName}<MapPin size={12} />{event.location}</small></span><Badge tone={statusTone(event.status)} dot>{event.status}</Badge><span className="event-list-type">{event.type}</span></button>)}</div> : <div className="week-calendar">
        <div className="week-header"><div className="time-gutter-head">Heure</div>{weekDays.map((day) => <div key={day.date} className={`week-day-head ${day.isToday ? 'current' : ''}`}><span>{day.weekday}</span><strong>{day.dayNumber}</strong>{day.isToday && <small>Auj.</small>}</div>)}</div>
        {unscheduledEvents.length > 0 && <div className="unscheduled-events">{unscheduledEvents.map((event) => <button key={event.id} className="unscheduled-event" onClick={() => setLocalSelectedId(event.id)}><Clock3 size={12} />{formatDate(event.date, { day: '2-digit', month: 'short' })} · {titleFor(event)} · horaire à préciser</button>)}</div>}
        <div className="week-body"><div className="time-gutter" style={{ height: bounds.height }}>{bounds.hours.map((minute, index) => <span key={minute} style={{ top: (minute - bounds.startMinutes) / 60 * AGENDA_HOUR_HEIGHT, transform: index === 0 ? 'translateY(0)' : index === bounds.hours.length - 1 ? 'translateY(-100%)' : 'translateY(-50%)' }}>{formatMinutesTime(minute)}</span>)}</div>{weekDays.map((day) => {
          const dayEvents = events.filter((event) => event.date === day.date);
          const positionedEvents = layoutDayEvents(dayEvents, bounds);
          return <div key={day.date} className={`week-column ${day.isToday ? 'current' : ''}`} style={{ height: bounds.height }}><div className="week-lines">{bounds.hours.map((minute) => <span key={minute} style={{ top: (minute - bounds.startMinutes) / 60 * AGENDA_HOUR_HEIGHT }} />)}</div><div className="week-events">{positionedEvents.map((item) => <button key={item.event.id} className={`calendar-event event-${typeClass(item.event.type)} ${item.event.status === 'Annulé' ? 'event-cancelled' : ''}`} style={{ top: item.top, height: item.height, left: `calc(${item.column * 100 / item.columnCount}% + 4px)`, width: `calc(${100 / item.columnCount}% - 8px)` }} onClick={() => setLocalSelectedId(item.event.id)} title={titleFor(item.event)}><span><Clock3 size={11} />{item.event.start}</span><strong>{item.event.title}</strong><small>{item.event.partyName}</small></button>)}</div></div>;
        })}</div>
      </div>}
    </Card><div className="agenda-side"><Card className="week-load-card"><div className="card-header"><div><h2>Charge de la semaine</h2><p>{formatWeekRange(weekDays)} · base de 35 h</p></div></div><div className="load-ring-wrap"><div className="load-ring" style={{ background: `conic-gradient(var(--primary) 0 ${load.ringOccupation}%, var(--surface-hover) ${load.ringOccupation}% 100%)` }}><div><strong>{load.occupation}<span>%</span></strong><small>occupée</small></div></div></div><div className="load-legend">{loadTypes.map(({ type, className }) => <div key={type}><span><i className={`legend-dot ${className}`} />{type}</span><strong>{formatDuration(load.byType[type])}</strong></div>)}</div><div className="load-note"><Clock3 size={15} />{load.overloadMinutes > 0 ? <span>Capacité dépassée de <strong>{formatDuration(load.overloadMinutes)}</strong> sur une base de 35 h.</span> : <span>Il vous reste <strong>{formatDuration(load.availableMinutes)}</strong> disponibles cette semaine.</span>}</div></Card><Card className="agenda-tip-card"><span className="tip-icon"><CalendarDays size={20} /></span><h3>Une capacité calculée en temps réel</h3><p>Les durées des événements non annulés alimentent la charge et le temps disponible. Les chevauchements sont affichés côte à côte.</p></Card></div></div>
    {selected && <Modal title={selected.title} description={`${selected.type} · ${formatDate(selected.date, { weekday: 'long', day: 'numeric', month: 'long' })}`} onClose={closeDetail}><div className="event-detail"><div className="event-detail-status"><Badge tone={statusTone(selected.status)} dot>{selected.status}</Badge><span className={`event-type-label event-${typeClass(selected.type)}`}>{selected.type}</span></div><div className="event-detail-grid"><div><Clock3 size={17} /><span><small>Horaire</small><strong>{selected.start} – {selected.end}</strong></span></div><div><UserRound size={17} /><span><small>{paramedical ? 'Patient / client' : 'Contact'}</small><strong>{selected.partyName}</strong></span></div><div><MapPin size={17} /><span><small>Lieu</small><strong>{selected.location}</strong></span></div>{selected.amount > 0 && <div><FileText size={17} /><span><small>Valeur estimée</small><strong>{formatCurrency(selected.amount)}</strong></span></div>}</div><div className="event-description"><h4>Description</h4><p>{selected.description || 'Aucune description.'}</p></div><div className="modal-actions"><Button icon={Check} onClick={() => { onUpdate({ ...selected, status: selected.status === 'Terminé' ? 'Confirmé' : 'Terminé' }); notify('Statut de l’événement mis à jour'); }}>{selected.status === 'Terminé' ? 'Rouvrir' : 'Marquer comme terminé'}</Button>{selected.type === 'Intervention' && <Button variant="primary" icon={FileText} onClick={() => { onCreateInvoice(selected); closeDetail(); }}>Créer une facture</Button>}</div></div></Modal>}
  </div>;
}
