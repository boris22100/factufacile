import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, CheckCircle2, FileText, Plus, UserRound, Users, Wrench, X } from 'lucide-react';
import Shell from './components/Shell';
import SetupWizard from './components/SetupWizard';
import Auth from './components/Auth';
import { Button, Modal } from './components/UI';
import { DocumentFormModal, EventFormModal, PartyFormModal } from './components/Forms';
import CatalogFormModal from './components/CatalogFormModal';
import Dashboard from './pages/Dashboard';
import Contacts from './pages/Contacts';
import Agenda from './pages/Agenda';
import Catalog from './pages/Catalog';
import Invoices from './pages/Invoices';
import Exports from './pages/Exports';
import Compliance from './pages/Compliance';
import Settings from './pages/Settings';
import { demoData } from './data';
import { createId } from './lib/utils';
import { apiFetch, setCsrfToken } from './lib/api';
import { normalizePdpEventInput } from './lib/pdp';
import { getPageLabels, isParamedical, normalizeAppData, normalizeCompany, partyPage } from './lib/workspace';
import type { AppData, BusinessDocument, CalendarEvent, CatalogItem, Company, DocumentKind, EventKind, ExportRecord, PageId, Party, PartyKind, PdpEvent, PdpEventInput, PublicUser, TabItem, TabOrientation, Theme } from './types';
import './styles.css';
import './styles-pages.css';
import './styles-responsive.css';
import './styles-setup.css';

type ModalState = { type: 'quick' } | { type: 'party'; kind: PartyKind } | { type: 'event'; eventType?: EventKind; eventDate?: string; event?: CalendarEvent } | { type: 'document'; kind: DocumentKind; event?: CalendarEvent } | { type: 'catalog'; item?: CatalogItem };
type AuthState = { loading: boolean; required: boolean; setupRequired: boolean; user: PublicUser | null; error?: string };

const storageKey = 'factufacile-demo-data';
const readOnlyMessage = 'Votre compte est en lecture seule.';
const themeKey = 'factufacile-theme';
const orientationKey = 'factufacile-tab-orientation';

const loadData = (): AppData => {
  if (typeof window === 'undefined') return normalizeAppData(demoData);
  try {
    const stored = window.localStorage.getItem(storageKey);
    return stored ? normalizeAppData(JSON.parse(stored) as AppData) : normalizeAppData(demoData);
  } catch {
    return normalizeAppData(demoData);
  }
};

const loadTheme = (): Theme => {
  if (typeof window === 'undefined') return 'light';
  return window.localStorage.getItem(themeKey) === 'dark' ? 'dark' : 'light';
};

const loadOrientation = (): TabOrientation => {
  if (typeof window === 'undefined') return 'horizontal';
  return window.localStorage.getItem(orientationKey) === 'vertical' ? 'vertical' : 'horizontal';
};

const nextDocumentNumber = (data: AppData, kind: DocumentKind) => {
  const year = new Date().getFullYear();
  const prefix = kind === 'invoice' ? data.company.invoicePrefix : kind === 'quote' ? `DEV-${year}` : `AVO-${year}`;
  const highest = data.documents.filter((document) => document.kind === kind && document.number.startsWith(prefix)).reduce((max, document) => {
    const suffix = Number(document.number.match(/(\d+)$/)?.[1] ?? 0);
    return Math.max(max, suffix);
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, '0')}`;
};

async function apiSend(path: string, method: string, body?: unknown) {
  try {
    await apiFetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch {
    return;
  }
}

export default function App() {
  const [data, setDataState] = useState<AppData>(loadData);
  const [hasStoredData] = useState(() => typeof window !== 'undefined' && Boolean(window.localStorage.getItem(storageKey)));
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [tabs, setTabs] = useState<TabItem[]>([{ id: 'dashboard', label: getPageLabels(data.company).dashboard, icon: 'dashboard' }]);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [orientation, setOrientation] = useState<TabOrientation>(loadOrientation);
  const [connection, setConnection] = useState('Démo');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [selectedEventId, setSelectedEventId] = useState('');
  const [selectedDocumentId, setSelectedDocumentId] = useState('');
  const [toast, setToast] = useState('');
  const [setupError, setSetupError] = useState('');
  const [auth, setAuth] = useState<AuthState>(() => typeof window === 'undefined' ? { loading: false, required: false, setupRequired: false, user: null } : { loading: true, required: false, setupRequired: false, user: null });

  const notify = useCallback((message: string) => {
    if (auth.user?.role === 'readonly' && message !== readOnlyMessage) return;
    setToast(message);
    window.setTimeout(() => setToast(''), 3600);
  }, [auth.user]);

  const setData: typeof setDataState = (update) => {
    if (auth.user?.role === 'readonly') {
      notify(readOnlyMessage);
      return;
    }
    setDataState(update);
  };

  const finishAuth = useCallback((user: PublicUser, csrfToken: string) => {
    setCsrfToken(csrfToken);
    setAuth({ loading: false, required: true, setupRequired: false, user });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const checkAuth = async () => {
      try {
        const response = await apiFetch('/api/auth/status');
        if (!response.ok) throw new Error('Statut indisponible');
        const status = await response.json() as { required: boolean; setupRequired: boolean; user: PublicUser | null; csrfToken?: string };
        if (cancelled) return;
        setCsrfToken(status.csrfToken ?? '');
        setAuth({ loading: false, required: status.required, setupRequired: status.setupRequired, user: status.user });
      } catch {
        if (!cancelled) setAuth({ loading: false, required: true, setupRequired: false, user: null, error: 'Le service d’authentification est injoignable. Rechargez la page pour réessayer.' });
      }
    };
    void checkAuth();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const unauthorized = () => {
      setCsrfToken('');
      setAuth((current) => ({ ...current, loading: false, required: true, setupRequired: false, user: null }));
    };
    window.addEventListener('factufacile:unauthorized', unauthorized);
    return () => window.removeEventListener('factufacile:unauthorized', unauthorized);
  }, []);

  useEffect(() => { window.localStorage.setItem(storageKey, JSON.stringify(data)); }, [data]);
  useEffect(() => { window.localStorage.setItem(themeKey, theme); }, [theme]);
  useEffect(() => { window.localStorage.setItem(orientationKey, orientation); }, [orientation]);
  useEffect(() => {
    if (auth.loading || (auth.required && !auth.user)) return;
    let cancelled = false;
    const loadRemote = async () => {
      try {
        const healthResponse = await apiFetch('/api/health');
        const health = await healthResponse.json() as { database?: string };
        const isPostgres = health.database === 'postgresql';
        if (cancelled) return;
        setConnection(isPostgres ? 'PostgreSQL' : 'Démo');
        if (isPostgres || !hasStoredData) {
          const response = await apiFetch('/api/bootstrap');
          if (!response.ok) throw new Error('API indisponible');
          const remote = await response.json() as AppData;
          if (!cancelled && remote?.parties && remote?.documents) setDataState(normalizeAppData(remote));
        }
      } catch {
        if (!cancelled) setConnection('Démo');
      }
    };
    void loadRemote();
    return () => { cancelled = true; };
  }, [hasStoredData, auth.loading, auth.required, auth.user]);

  const navigate = useCallback((page: PageId) => {
    setActivePage(page);
    setTabs((current) => current.some((tab) => tab.id === page) ? current : [...current, { id: page, label: getPageLabels(data.company)[page], icon: page }]);
  }, [data.company]);

  const closeTab = (page: PageId) => {
    if (tabs.length === 1) return;
    const next = tabs.filter((tab) => tab.id !== page);
    setTabs(next);
    if (activePage === page) setActivePage(next[next.length - 1].id);
  };

  const searchSelect = (page: PageId, id: string) => {
    navigate(page);
    setSelectedPartyId(page === 'clients' || page === 'patients' || page === 'suppliers' ? id : '');
    setSelectedEventId(page === 'agenda' || page === 'interventions' ? id : '');
    setSelectedDocumentId(page === 'invoices' ? id : '');
  };

  const saveParty = (party: Party) => {
    setData((current) => ({ ...current, parties: [party, ...current.parties] }));
    setModal(null);
    navigate(partyPage(party.kind));
    notify(`${party.name} ajouté à votre annuaire`);
    void apiSend('/api/parties', 'POST', party);
  };
  const updateParty = (party: Party) => {
    setData((current) => ({ ...current, parties: current.parties.map((item) => item.id === party.id ? party : item) }));
    void apiSend(`/api/parties/${party.id}`, 'PUT', party);
  };
  const deleteParty = (id: string) => {
    setData((current) => ({ ...current, parties: current.parties.filter((party) => party.id !== id) }));
    void apiSend(`/api/parties/${id}`, 'DELETE');
  };
  const saveEvent = (event: CalendarEvent) => {
    setData((current) => ({ ...current, events: current.events.some((item) => item.id === event.id) ? current.events.map((item) => item.id === event.id ? event : item) : [...current.events, event] }));
    setModal(null);
    navigate(event.type === 'Intervention' ? 'interventions' : 'agenda');
    notify(`${event.title} enregistré dans l’agenda`);
    void apiSend(`/api/events${event.id.startsWith('event-') && data.events.some((item) => item.id === event.id) ? `/${event.id}` : ''}`, event.id.startsWith('event-') && data.events.some((item) => item.id === event.id) ? 'PUT' : 'POST', event);
  };
  const updateEvent = (event: CalendarEvent) => {
    setData((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? event : item) }));
    void apiSend(`/api/events/${event.id}`, 'PUT', event);
  };
  const saveCatalogItem = (item: CatalogItem) => {
    const exists = (data.catalog ?? []).some((current) => current.id === item.id);
    setData((current) => ({ ...current, catalog: exists ? (current.catalog ?? []).map((currentItem) => currentItem.id === item.id ? item : currentItem) : [item, ...(current.catalog ?? [])] }));
    setModal(null);
    navigate('catalog');
    notify(`${item.name} ${exists ? 'mis à jour' : 'ajouté au catalogue'}`);
    void apiSend(exists ? `/api/catalog/${item.id}` : '/api/catalog', exists ? 'PUT' : 'POST', item);
  };
  const deleteCatalogItem = (id: string) => {
    setData((current) => ({ ...current, catalog: (current.catalog ?? []).filter((item) => item.id !== id) }));
    setModal(null);
    notify('Article supprimé du catalogue');
    void apiSend(`/api/catalog/${id}`, 'DELETE');
  };
  const saveDocument = (document: BusinessDocument) => {
    const newDocument = { ...document, id: createId('doc'), number: nextDocumentNumber(data, document.kind), createdAt: new Date().toISOString() };
    setData((current) => ({ ...current, documents: [newDocument, ...current.documents] }));
    setModal(null);
    navigate('invoices');
    setSelectedDocumentId(newDocument.id);
    notify(`${newDocument.number} créé avec succès`);
    void apiSend('/api/documents', 'POST', newDocument);
  };
  const updateDocument = (document: BusinessDocument) => {
    setData((current) => ({ ...current, documents: current.documents.map((item) => item.id === document.id ? document : item) }));
    void apiSend(`/api/documents/${document.id}`, 'PUT', document);
  };
  const deleteDocument = (id: string) => {
    setData((current) => ({ ...current, documents: current.documents.filter((document) => document.id !== id) }));
    void apiSend(`/api/documents/${id}`, 'DELETE');
  };
  const convertDocument = (document: BusinessDocument) => {
    const converted: BusinessDocument = { ...document, id: createId('doc'), kind: 'invoice', number: nextDocumentNumber(data, 'invoice'), status: 'Brouillon', issueDate: new Date().toISOString().slice(0, 10), dueDate: new Date(Date.now() + data.company.paymentDelay * 86400000).toISOString().slice(0, 10), createdAt: new Date().toISOString(), sentAt: undefined, paidAt: undefined, notes: `Facture issue du devis ${document.number}. ${document.notes}` };
    setData((current) => ({ ...current, documents: [converted, ...current.documents] }));
    navigate('invoices');
    setSelectedDocumentId(converted.id);
    notify(`${document.number} transformé en ${converted.number}`);
    void apiSend('/api/documents', 'POST', converted);
  };
  const addExport = (record: ExportRecord) => {
    setData((current) => ({ ...current, exports: [record, ...current.exports] }));
    void apiSend('/api/exports', 'POST', record);
  };
  const updateCompany = (company: Company) => {
    const nextCompany = normalizeCompany(company);
    setData((current) => ({ ...current, company: nextCompany }));
    void apiSend('/api/company', 'PUT', nextCompany);
  };
  const recordPdpEvent = async (documentId: string, input: PdpEventInput): Promise<PdpEvent> => {
    if (auth.required && auth.user?.role !== 'owner') throw new Error('Seul le propriétaire peut déclarer une étape PDP.');
    const normalized = normalizePdpEventInput(input);
    const document = data.documents.find((item) => item.id === documentId);
    if (!document) throw new Error('Facture introuvable.');
    if (document.kind === 'quote') throw new Error('Un devis ne peut pas avoir de cycle de vie PDP.');
    if (document.status === 'Brouillon') throw new Error('Émettez la facture avant de déclarer une étape PDP.');
    if (normalized.occurredAt.slice(0, 10) < document.issueDate) throw new Error('L’événement PDP ne peut pas précéder la date d’émission de la facture.');
    if (connection === 'PostgreSQL') {
      const response = await apiFetch(`/api/documents/${encodeURIComponent(documentId)}/pdp-events`, { method: 'POST', body: JSON.stringify(normalized) });
      const result = await response.json().catch(() => null) as PdpEvent | { error?: string } | null;
      if (!response.ok || !result || !('id' in result)) throw new Error(result && 'error' in result ? result.error : 'La déclaration PDP n’a pas pu être enregistrée.');
      const event = result as PdpEvent;
      setData((current) => ({ ...current, pdpEvents: [event, ...(current.pdpEvents ?? []).filter((item) => item.id !== event.id)] }));
      return event;
    }
    const event: PdpEvent = { id: createId('pdp'), documentId, actor: auth.user?.id ?? 'local', ...normalized, recordedAt: new Date().toISOString() };
    setData((current) => ({ ...current, pdpEvents: [event, ...(current.pdpEvents ?? []).filter((item) => item.id !== event.id)] }));
    return event;
  };
  const completeSetup = async (company: Company, keepDemoData: boolean) => {
    setSetupError('');
    const nextCompany = normalizeCompany({ ...company, setupCompleted: true });
    try {
      const response = await apiFetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: nextCompany, keepDemoData }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        setSetupError(result?.error ?? 'Le paramétrage n’a pas pu être enregistré. Vérifiez les informations puis réessayez.');
        return;
      }
    } catch {
      setConnection('Démo');
    }
    setData((current) => ({
      ...current,
      company: nextCompany,
      parties: keepDemoData ? current.parties : [],
      events: keepDemoData ? current.events : [],
      documents: keepDemoData ? current.documents : [],
      catalog: keepDemoData ? current.catalog : [],
      exports: keepDemoData ? current.exports : [],
      pdpEvents: keepDemoData ? current.pdpEvents : [],
    }));
    setTabs([{ id: 'dashboard', label: getPageLabels(nextCompany).dashboard, icon: 'dashboard' }]);
    setActivePage('dashboard');
    notify(keepDemoData ? 'Mode démo activé' : 'Votre espace est configuré');
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setCsrfToken('');
      window.localStorage.removeItem(storageKey);
      window.location.reload();
    }
  };

  if (auth.loading) return <main className="auth-loading">Chargement de votre espace sécurisé…</main>;
  if (auth.error) return <main className="auth-loading" role="alert">{auth.error}</main>;
  if (auth.required && auth.setupRequired) return <Auth mode="setup" onAuthenticated={finishAuth} />;
  if (auth.required && !auth.user) return <Auth mode="login" onAuthenticated={finishAuth} />;
  if (data.company.setupCompleted === false) return <SetupWizard company={data.company} theme={theme} error={setupError} onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')} onComplete={(company, keepDemoData) => void completeSetup(company, keepDemoData)} onExploreDemo={() => void completeSetup({ ...data.company, profile: 'business', regime: 'BIC', setupCompleted: true }, true)} />;

  let pageContent;
  if (activePage === 'dashboard') pageContent = <Dashboard data={data} onNavigate={navigate} onNewInvoice={() => setModal({ type: 'document', kind: 'invoice' })} onNewEvent={() => setModal({ type: 'event', eventType: 'Rendez-vous' })} onSelectDocument={(id) => searchSelect('invoices', id)} />;
  else if (activePage === 'clients' || activePage === 'patients' || activePage === 'suppliers') {
    const kind: PartyKind = activePage === 'patients' ? 'patient' : activePage === 'clients' ? 'client' : 'supplier';
    pageContent = <Contacts data={data} kind={kind} selectedId={selectedPartyId} onAdd={() => setModal({ type: 'party', kind })} onUpdate={updateParty} onDelete={deleteParty} onClearSelection={() => setSelectedPartyId('')} notify={notify} />;
  }
  else if (activePage === 'agenda' || activePage === 'interventions') pageContent = <Agenda data={data} mode={activePage === 'agenda' ? 'agenda' : 'interventions'} selectedId={selectedEventId} onAdd={(eventType, eventDate) => setModal({ type: 'event', eventType, eventDate })} onUpdate={updateEvent} onCreateInvoice={(event) => setModal({ type: 'document', kind: 'invoice', event })} onClearSelection={() => setSelectedEventId('')} notify={notify} />;
  else if (activePage === 'catalog') pageContent = <Catalog data={data} onAdd={() => setModal({ type: 'catalog' })} onEdit={(item) => setModal({ type: 'catalog', item })} />;
  else if (activePage === 'invoices') pageContent = <Invoices data={data} selectedId={selectedDocumentId} onNew={(kind) => setModal({ type: 'document', kind })} onUpdate={updateDocument} onDelete={deleteDocument} onConvert={convertDocument} onClearSelection={() => setSelectedDocumentId('')} notify={notify} />;
  else if (activePage === 'exports') pageContent = <Exports data={data} onAddExport={addExport} notify={notify} onNavigateCompliance={() => navigate('compliance')} />;
  else if (activePage === 'compliance') pageContent = <Compliance data={data} onUpdateCompany={updateCompany} canManagePdp={!auth.required || auth.user?.role === 'owner'} pdpPersistent={connection === 'PostgreSQL'} onRecordPdpEvent={recordPdpEvent} notify={notify} />;
  else pageContent = <Settings data={data} theme={theme} orientation={orientation} connection={connection} authUser={auth.user} onTheme={setTheme} onOrientation={setOrientation} onSaveCompany={updateCompany} notify={notify} />;

  return <>
    <Shell data={data} activePage={activePage} tabs={tabs} theme={theme} orientation={orientation} connection={connection} authUser={auth.user} onLogout={auth.user ? logout : undefined} onNavigate={navigate} onCloseTab={closeTab} onToggleTheme={() => setTheme((current) => current === 'light' ? 'dark' : 'light')} onToggleOrientation={() => setOrientation((current) => current === 'horizontal' ? 'vertical' : 'horizontal')} onQuickCreate={() => setModal({ type: 'quick' })} onSearchSelect={searchSelect}>{pageContent}</Shell>
    {modal?.type === 'quick' && <Modal title="Que souhaitez-vous créer ?" description="Une action rapide, sans quitter votre espace de travail." onClose={() => setModal(null)}><div className="quick-create-grid"><button onClick={() => setModal({ type: 'party', kind: isParamedical(data.company) ? 'patient' : 'client' })}><span className="quick-icon violet"><UserRound size={22} /></span><strong>{isParamedical(data.company) ? 'Un patient' : 'Un client'}</strong><small>{isParamedical(data.company) ? 'Ajouter une fiche administrative' : 'Ajouter une fiche et son consentement'}</small><Plus size={16} /></button><button onClick={() => setModal({ type: 'event', eventType: 'Rendez-vous' })}><span className="quick-icon blue"><CalendarDays size={22} /></span><strong>Un rendez-vous</strong><small>Planifier un échange ou une échéance</small><Plus size={16} /></button><button onClick={() => setModal({ type: 'event', eventType: 'Intervention' })}><span className="quick-icon green"><Wrench size={22} /></span><strong>Une intervention</strong><small>Organiser une intervention facturable</small><Plus size={16} /></button><button onClick={() => setModal({ type: 'document', kind: 'invoice' })}><span className="quick-icon orange"><FileText size={22} /></span><strong>Une facture</strong><small>Créer un document avec TVA et échéance</small><Plus size={16} /></button></div><div className="quick-create-footer"><Users size={15} /><span>{isParamedical(data.company) ? 'Pour un client / payeur ou un fournisseur, utilisez les boutons dédiés dans chaque annuaire.' : 'Besoin d’un fournisseur ou d’un devis ? Utilisez les boutons dédiés dans chaque espace.'}</span></div></Modal>}
    {modal?.type === 'party' && <PartyFormModal company={data.company} kind={modal.kind} onClose={() => setModal(null)} onSave={saveParty} />}
    {modal?.type === 'event' && <EventFormModal data={data} initialType={modal.eventType} initialDate={modal.eventDate} initialEvent={modal.event} onClose={() => setModal(null)} onSave={saveEvent} />}
    {modal?.type === 'document' && <DocumentFormModal data={data} kind={modal.kind} initialEvent={modal.event} onClose={() => setModal(null)} onSave={saveDocument} />}
    {modal?.type === 'catalog' && <CatalogFormModal item={modal.item} onClose={() => setModal(null)} onSave={saveCatalogItem} onDelete={deleteCatalogItem} />}
    {toast && <div className="toast" role="status"><CheckCircle2 size={18} /><span>{toast}</span><button onClick={() => setToast('')} aria-label="Fermer la notification"><X size={15} /></button></div>}
  </>;
}
