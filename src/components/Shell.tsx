import { useMemo, useState, type ReactNode } from 'react';
import {
  Bell, CalendarDays, Check, ChevronDown, CircleHelp, Download, FileText, HeartPulse, LayoutDashboard, LogOut,
  Menu, Moon, Package, PanelLeft, PanelTop, Plus, Search, Settings, ShieldCheck, Sun, Truck,
  Users, Wrench, X, type LucideIcon,
} from 'lucide-react';
import type { AppData, PageId, PublicUser, TabItem, TabOrientation, Theme } from '../types';
import { formatDate, getInitials } from '../lib/utils';
import { getPageLabels, isParamedical, partyKindLabel, partyPage } from '../lib/workspace';
import { Avatar, Badge, Button } from './UI';

const navigationFor = (data: AppData): { label: string; items: { id: PageId; label: string; icon: LucideIcon }[] }[] => {
  const labels = getPageLabels(data.company);
  const paramedical = isParamedical(data.company);
  return [
    { label: 'Pilotage', items: [{ id: 'dashboard', label: labels.dashboard, icon: LayoutDashboard }] },
    { label: paramedical ? 'Suivi & relations' : 'Relation client', items: [
      ...(paramedical ? [{ id: 'patients' as PageId, label: labels.patients, icon: HeartPulse }] : []),
      { id: 'clients', label: labels.clients, icon: Users },
      { id: 'suppliers', label: labels.suppliers, icon: Truck },
    ] },
    { label: 'Activité', items: [{ id: 'agenda', label: labels.agenda, icon: CalendarDays }, { id: 'interventions', label: labels.interventions, icon: Wrench }] },
    { label: 'Gestion', items: [{ id: 'catalog', label: labels.catalog, icon: Package }, { id: 'invoices', label: labels.invoices, icon: FileText }, { id: 'exports', label: labels.exports, icon: Download }, { id: 'compliance', label: labels.compliance, icon: ShieldCheck }] },
  ];
};

const tabIcons: Record<PageId, LucideIcon> = {
  dashboard: LayoutDashboard, clients: Users, patients: HeartPulse, suppliers: Truck, agenda: CalendarDays, interventions: Wrench,
  catalog: Package, invoices: FileText, exports: Download, compliance: ShieldCheck, settings: Settings,
};

interface ShellProps {
  data: AppData;
  children: ReactNode;
  activePage: PageId;
  tabs: TabItem[];
  theme: Theme;
  orientation: TabOrientation;
  connection: string;
  authUser?: PublicUser | null;
  onLogout?: () => void;
  onNavigate: (page: PageId) => void;
  onCloseTab: (page: PageId) => void;
  onToggleTheme: () => void;
  onToggleOrientation: () => void;
  onQuickCreate: () => void;
  onSearchSelect: (page: PageId, id: string) => void;
}

export default function Shell({ data, children, activePage, tabs, theme, orientation, connection, authUser, onLogout, onNavigate, onCloseTab, onToggleTheme, onToggleOrientation, onQuickCreate, onSearchSelect }: ShellProps) {
  const labels = getPageLabels(data.company);
  const navigation = navigationFor(data);
  const paramedical = isParamedical(data.company);
  const lateInvoice = data.documents.find((document) => document.kind === 'invoice' && document.status === 'En retard');
  const nextEvent = [...data.events].filter((event) => !['Annulé', 'Terminé'].includes(event.status)).sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`))[0];
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const results = useMemo(() => {
    const query = search.toLowerCase().trim();
    if (!query) return [];
    return [
      ...data.parties.map((party) => ({ id: party.id, title: party.name, subtitle: partyKindLabel(party.kind, data.company), page: partyPage(party.kind), icon: party.kind === 'patient' ? HeartPulse : party.kind === 'supplier' ? Truck : Users })),
      ...data.documents.map((document) => ({ id: document.id, title: document.number, subtitle: `${document.partyName} · ${document.status}`, page: 'invoices' as PageId, icon: FileText })),
      ...data.events.map((event) => ({ id: event.id, title: event.title, subtitle: `${formatDate(event.date)} · ${event.partyName}`, page: (event.type === 'Intervention' ? 'interventions' : 'agenda') as PageId, icon: CalendarDays })),
    ].filter((result) => `${result.title} ${result.subtitle}`.toLowerCase().includes(query)).slice(0, 6);
  }, [data, search]);

  const navigate = (page: PageId) => { onNavigate(page); setMobileOpen(false); setSearch(''); };
  const renderTabs = (vertical: boolean) => <div className={vertical ? 'tabs-rail' : 'workspace-tabs'} aria-label="Onglets ouverts">{tabs.map((tab) => {
    const Icon = tabIcons[tab.id];
    return <div key={tab.id} className={`workspace-tab ${activePage === tab.id ? 'active' : ''} ${vertical ? 'vertical' : ''}`}><button className="tab-main" onClick={() => navigate(tab.id)}><Icon size={15} /><span>{labels[tab.id]}</span></button>{tabs.length > 1 && <button className="tab-close" onClick={() => onCloseTab(tab.id)} aria-label={`Fermer ${labels[tab.id]}`}><X size={13} /></button>}</div>;
  })}</div>;

  return <div className={`app-shell theme-${theme}`}>
    {mobileOpen && <button className="sidebar-scrim" aria-label="Fermer le menu" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="brand" onClick={() => navigate('dashboard')} role="button" tabIndex={0}><span className="brand-mark"><span /><span /><span /></span><span>factu<span>facile</span></span></div>
      <button className="workspace-switch"><span className="workspace-avatar">{getInitials(data.company.name)}</span><span><strong>{data.company.name}</strong><small>Espace de travail</small></span><ChevronDown size={15} /></button>
      <nav className="sidebar-nav">{navigation.map((group) => <div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map((item) => { const Icon = item.icon; return <button key={item.id} className={`nav-item ${activePage === item.id ? 'active' : ''}`} onClick={() => navigate(item.id)}><Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.id === 'invoices' && <span className="nav-count">{data.documents.filter((document) => document.kind === 'invoice' && document.status === 'En retard').length}</span>}</button>; })}</div>)}</nav>
      <div className="sidebar-bottom"><button className="nav-item" onClick={() => navigate('settings')}><Settings size={18} /><span>Paramètres</span></button><button className="nav-item"><CircleHelp size={18} /><span>Centre d’aide</span><span className="external-dot">↗</span></button><div className="gdpr-card"><span className="gdpr-icon"><ShieldCheck size={18} /></span><div><strong>{paramedical ? 'Données administratives' : 'Confidentialité & RGPD'}</strong><p>{paramedical ? 'Aucune donnée de santé' : 'Consentements suivis'}</p></div><Check size={14} /></div><div className="sidebar-user"><Avatar name={authUser?.name ?? data.company.ownerName} color="mint" /><span><strong>{authUser?.name ?? data.company.ownerName}</strong><small>{authUser?.email ?? 'Responsable de l’espace'}</small></span>{onLogout ? <button className="icon-button small" onClick={onLogout} aria-label="Se déconnecter" title="Se déconnecter"><LogOut size={15} /></button> : <ChevronDown size={14} />}</div></div>
    </aside>
    <div className="app-main">
      <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Ouvrir le menu"><Menu size={20} /></button><div className="breadcrumb"><span>{data.company.name}</span><span className="breadcrumb-separator">/</span><strong>{labels[activePage]}</strong></div></div><div className="topbar-right"><div className="global-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={paramedical ? 'Rechercher un patient, une facture…' : 'Rechercher un client, une facture…'} aria-label="Recherche globale" /><kbd>⌘ K</kbd>{search && <div className="search-results">{results.length ? results.map((result) => { const Icon = result.icon; return <button key={`${result.page}-${result.id}`} onClick={() => { onSearchSelect(result.page, result.id); setSearch(''); }}><span className="search-result-icon"><Icon size={16} /></span><span><strong>{result.title}</strong><small>{result.subtitle}</small></span></button>; }) : <div className="no-results">Aucun résultat pour « {search} »</div>}</div>}</div><span className={`connection-pill ${connection === 'PostgreSQL' ? 'connected' : ''}`}><span />{connection === 'PostgreSQL' ? 'Base connectée' : 'Mode démo'}</span><button className="icon-button" onClick={onToggleOrientation} title={orientation === 'horizontal' ? 'Passer les onglets à la verticale' : 'Passer les onglets à l’horizontale'} aria-label="Changer l’orientation des onglets">{orientation === 'horizontal' ? <PanelLeft size={19} /> : <PanelTop size={19} />}</button><button className="icon-button" onClick={onToggleTheme} title="Changer de thème" aria-label="Changer de thème">{theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}</button><div className="notification-wrap"><button className="icon-button notification-button" onClick={() => setNotificationsOpen(!notificationsOpen)} aria-label="Notifications"><Bell size={19} />{Boolean(lateInvoice || nextEvent) && <span className="notification-dot" />}</button>{notificationsOpen && <div className="notifications-panel"><div className="popover-header"><strong>Notifications</strong><button onClick={() => setNotificationsOpen(false)}><X size={15} /></button></div>
{lateInvoice && <div className="notification-item unread"><span className="notification-symbol warning"><FileText size={16} /></span><div><strong>Facture en retard</strong><p>{lateInvoice.number} · {lateInvoice.partyName}</p><small>Échéance {formatDate(lateInvoice.dueDate)}</small></div></div>}
{nextEvent && <div className="notification-item unread"><span className="notification-symbol info"><CalendarDays size={16} /></span><div><strong>{nextEvent.type}</strong><p>{nextEvent.title} · {nextEvent.partyName}</p><small>{formatDate(nextEvent.date)} à {nextEvent.start}</small></div></div>}
{!lateInvoice && !nextEvent && <div className="notification-item"><span className="notification-symbol success"><Check size={16} /></span><div><strong>Aucune notification</strong><p>Votre espace est à jour.</p></div></div>}
</div>}</div><Button variant="primary" icon={Plus} onClick={onQuickCreate}>Créer</Button><button className="topbar-avatar"><Avatar name={data.company.ownerName} color="mint" /></button></div></header>
      <div className={`workspace workspace-${orientation}`}>{orientation === 'vertical' && renderTabs(true)}<main className="main-content">{orientation === 'horizontal' && renderTabs(false)}{children}</main></div>
    </div>
  </div>;
}
