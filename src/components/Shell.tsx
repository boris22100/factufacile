import { useMemo, useState, type ReactNode } from 'react';
import {
  Bell, CalendarDays, Check, ChevronDown, CircleHelp, Download, FileText, LayoutDashboard,
  Menu, Moon, PanelLeft, PanelTop, Plus, Search, Settings, ShieldCheck, Sun, Truck,
  Users, Wrench, X, type LucideIcon,
} from 'lucide-react';
import type { AppData, PageId, TabItem, TabOrientation, Theme } from '../types';
import { formatDate, pageLabels } from '../lib/utils';
import { Avatar, Badge, Button } from './UI';

const navigation: { label: string; items: { id: PageId; label: string; icon: LucideIcon }[] }[] = [
  { label: 'Pilotage', items: [{ id: 'dashboard', label: 'Vue d’ensemble', icon: LayoutDashboard }] },
  { label: 'Relation client', items: [{ id: 'clients', label: 'Clients', icon: Users }, { id: 'suppliers', label: 'Fournisseurs', icon: Truck }] },
  { label: 'Activité', items: [{ id: 'agenda', label: 'Agenda', icon: CalendarDays }, { id: 'interventions', label: 'Interventions', icon: Wrench }] },
  { label: 'Gestion', items: [{ id: 'invoices', label: 'Facturation', icon: FileText }, { id: 'exports', label: 'Exports comptables', icon: Download }, { id: 'compliance', label: 'Conformité', icon: ShieldCheck }] },
];

const tabIcons: Record<PageId, LucideIcon> = {
  dashboard: LayoutDashboard, clients: Users, suppliers: Truck, agenda: CalendarDays, interventions: Wrench,
  invoices: FileText, exports: Download, compliance: ShieldCheck, settings: Settings,
};

interface ShellProps {
  data: AppData;
  children: ReactNode;
  activePage: PageId;
  tabs: TabItem[];
  theme: Theme;
  orientation: TabOrientation;
  connection: string;
  onNavigate: (page: PageId) => void;
  onCloseTab: (page: PageId) => void;
  onToggleTheme: () => void;
  onToggleOrientation: () => void;
  onQuickCreate: () => void;
  onSearchSelect: (page: PageId, id: string) => void;
}

export default function Shell({ data, children, activePage, tabs, theme, orientation, connection, onNavigate, onCloseTab, onToggleTheme, onToggleOrientation, onQuickCreate, onSearchSelect }: ShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const results = useMemo(() => {
    const query = search.toLowerCase().trim();
    if (!query) return [];
    return [
      ...data.parties.map((party) => ({ id: party.id, title: party.name, subtitle: party.kind === 'client' ? 'Client' : 'Fournisseur', page: (party.kind === 'client' ? 'clients' : 'suppliers') as PageId, icon: Users })),
      ...data.documents.map((document) => ({ id: document.id, title: document.number, subtitle: `${document.partyName} · ${document.status}`, page: 'invoices' as PageId, icon: FileText })),
      ...data.events.map((event) => ({ id: event.id, title: event.title, subtitle: `${formatDate(event.date)} · ${event.partyName}`, page: (event.type === 'Intervention' ? 'interventions' : 'agenda') as PageId, icon: CalendarDays })),
    ].filter((result) => `${result.title} ${result.subtitle}`.toLowerCase().includes(query)).slice(0, 6);
  }, [data, search]);

  const navigate = (page: PageId) => { onNavigate(page); setMobileOpen(false); setSearch(''); };
  const renderTabs = (vertical: boolean) => <div className={vertical ? 'tabs-rail' : 'workspace-tabs'} aria-label="Onglets ouverts">{tabs.map((tab) => {
    const Icon = tabIcons[tab.id];
    return <div key={tab.id} className={`workspace-tab ${activePage === tab.id ? 'active' : ''} ${vertical ? 'vertical' : ''}`}><button className="tab-main" onClick={() => navigate(tab.id)}><Icon size={15} /><span>{tab.label}</span></button>{tabs.length > 1 && <button className="tab-close" onClick={() => onCloseTab(tab.id)} aria-label={`Fermer ${tab.label}`}><X size={13} /></button>}</div>;
  })}</div>;

  return <div className={`app-shell theme-${theme}`}>
    {mobileOpen && <button className="sidebar-scrim" aria-label="Fermer le menu" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
      <div className="brand" onClick={() => navigate('dashboard')} role="button" tabIndex={0}><span className="brand-mark"><span /><span /><span /></span><span>factu<span>facile</span></span></div>
      <button className="workspace-switch"><span className="workspace-avatar">AN</span><span><strong>{data.company.name}</strong><small>Espace de travail</small></span><ChevronDown size={15} /></button>
      <nav className="sidebar-nav">{navigation.map((group) => <div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map((item) => { const Icon = item.icon; return <button key={item.id} className={`nav-item ${activePage === item.id ? 'active' : ''}`} onClick={() => navigate(item.id)}><Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.id === 'invoices' && <span className="nav-count">{data.documents.filter((document) => document.kind === 'invoice' && document.status === 'En retard').length}</span>}</button>; })}</div>)}</nav>
      <div className="sidebar-bottom"><button className="nav-item" onClick={() => navigate('settings')}><Settings size={18} /><span>Paramètres</span></button><button className="nav-item"><CircleHelp size={18} /><span>Centre d’aide</span><span className="external-dot">↗</span></button><div className="gdpr-card"><span className="gdpr-icon"><ShieldCheck size={18} /></span><div><strong>Vos données sont protégées</strong><p>RGPD · consentements suivis</p></div><Check size={14} /></div><div className="sidebar-user"><Avatar name="Camille Robert" color="mint" /><span><strong>Camille Robert</strong><small>Administratrice</small></span><ChevronDown size={14} /></div></div>
    </aside>
    <div className="app-main">
      <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Ouvrir le menu"><Menu size={20} /></button><div className="breadcrumb"><span>{data.company.name}</span><span className="breadcrumb-separator">/</span><strong>{pageLabels[activePage]}</strong></div></div><div className="topbar-right"><div className="global-search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un client, une facture…" aria-label="Recherche globale" /><kbd>⌘ K</kbd>{search && <div className="search-results">{results.length ? results.map((result) => { const Icon = result.icon; return <button key={`${result.page}-${result.id}`} onClick={() => { onSearchSelect(result.page, result.id); setSearch(''); }}><span className="search-result-icon"><Icon size={16} /></span><span><strong>{result.title}</strong><small>{result.subtitle}</small></span></button>; }) : <div className="no-results">Aucun résultat pour « {search} »</div>}</div>}</div><span className={`connection-pill ${connection === 'PostgreSQL' ? 'connected' : ''}`}><span />{connection === 'PostgreSQL' ? 'Base connectée' : 'Mode démo'}</span><button className="icon-button" onClick={onToggleOrientation} title={orientation === 'horizontal' ? 'Passer les onglets à la verticale' : 'Passer les onglets à l’horizontale'} aria-label="Changer l’orientation des onglets">{orientation === 'horizontal' ? <PanelLeft size={19} /> : <PanelTop size={19} />}</button><button className="icon-button" onClick={onToggleTheme} title="Changer de thème" aria-label="Changer de thème">{theme === 'light' ? <Moon size={19} /> : <Sun size={19} />}</button><div className="notification-wrap"><button className="icon-button notification-button" onClick={() => setNotificationsOpen(!notificationsOpen)} aria-label="Notifications"><Bell size={19} /><span className="notification-dot" /></button>{notificationsOpen && <div className="notifications-panel"><div className="popover-header"><strong>Notifications</strong><button onClick={() => setNotificationsOpen(false)}><X size={15} /></button></div><div className="notification-item unread"><span className="notification-symbol warning"><FileText size={16} /></span><div><strong>Facture en retard</strong><p>FAC-2026-0046 · Boulangerie Sésame</p><small>Il y a 2 jours</small></div></div><div className="notification-item unread"><span className="notification-symbol info"><CalendarDays size={16} /></span><div><strong>Rendez-vous aujourd’hui</strong><p>Atelier cadrage refonte à 09:30</p><small>Dans 45 minutes</small></div></div><div className="notification-item"><span className="notification-symbol success"><ShieldCheck size={16} /></span><div><strong>Sauvegarde RGPD</strong><p>Vos registres sont à jour.</p><small>Hier</small></div></div></div>}</div><Button variant="primary" icon={Plus} onClick={onQuickCreate}>Créer</Button><button className="topbar-avatar"><Avatar name="Camille Robert" color="mint" /></button></div></header>
      <div className={`workspace workspace-${orientation}`}>{orientation === 'vertical' && renderTabs(true)}<main className="main-content">{orientation === 'horizontal' && renderTabs(false)}{children}</main></div>
    </div>
  </div>;
}
