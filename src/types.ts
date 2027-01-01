export type PageId = 'dashboard' | 'clients' | 'patients' | 'suppliers' | 'agenda' | 'interventions' | 'catalog' | 'invoices' | 'exports' | 'compliance' | 'settings';
export type PartyKind = 'client' | 'patient' | 'supplier';
export type WorkspaceProfile = 'business' | 'paramedical';
export type FiscalRegime = 'BIC' | 'BNC';
export type PartyStatus = 'Actif' | 'Prospect' | 'Archivé';
export type EventKind = 'Rendez-vous' | 'Intervention' | 'Réunion' | 'Échéance';
export type EventStatus = 'Planifié' | 'Confirmé' | 'Terminé' | 'Annulé';
export type DocumentKind = 'invoice' | 'quote' | 'credit';
export type DocumentStatus = 'Brouillon' | 'Envoyée' | 'Payée' | 'En retard' | 'Accepté' | 'Refusé' | 'Avoir';
export type Theme = 'light' | 'dark';
export type TabOrientation = 'horizontal' | 'vertical';

export interface Company {
  profile: WorkspaceProfile;
  setupCompleted: boolean;
  ownerName: string;
  profession: string;
  professionalId: string;
  practiceType: string;
  retentionYears: number;
  name: string;
  legalName: string;
  siren: string;
  siret: string;
  vatNumber: string;
  regime: FiscalRegime;
  address: string;
  postalCode: string;
  city: string;
  email: string;
  phone: string;
  invoicePrefix: string;
  paymentDelay: number;
  customerAccount: string;
  salesAccount: string;
  vatAccount: string;
  bankAccount: string;
  salesJournal: string;
  bankJournal: string;
  emailNotifications: boolean;
  automaticReminders: boolean;
  latePenalty: string;
  pdp: string;
}

export type SmtpProvider = 'gmail' | 'brevo' | 'custom';
export type SmtpSecurity = 'starttls' | 'tls' | 'none';

export interface SmtpSettings {
  provider: SmtpProvider;
  host: string;
  port: number;
  secure: boolean;
  startTls: boolean;
  username: string;
  fromAddress: string;
  fromName: string;
  heloName: string;
  timeoutMs: number;
  enabled: boolean;
}

export interface SmtpSettingsResponse extends SmtpSettings {
  hasPassword: boolean;
}

export interface SmtpSettingsInput extends SmtpSettings {
  password?: string;
}

export interface Party {
  id: string;
  kind: PartyKind;
  name: string;
  contact: string;
  email: string;
  phone: string;
  address: string;
  postalCode: string;
  city: string;
  country: string;
  siren: string;
  siret: string;
  vatNumber: string;
  regime: FiscalRegime;
  status: PartyStatus;
  tags: string[];
  consent: boolean;
  consentDate: string;
  retentionUntil: string;
  notes: string;
  createdAt: string;
  lastActivity: string;
  totalBilled: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  type: EventKind;
  partyId: string;
  partyName: string;
  date: string;
  start: string;
  end: string;
  location: string;
  status: EventStatus;
  description: string;
  amount: number;
}

export type VatCategory = 'S' | 'E' | 'AE';

export interface DocumentLine {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  vatRate: number;
  vatCategory?: VatCategory;
  vatExemptionReason?: string;
}

export interface DocumentPayment {
  id: string;
  amount: number;
  date: string;
  method: string;
  reference: string;
  createdAt: string;
}

export interface BusinessDocument {
  id: string;
  kind: DocumentKind;
  number: string;
  partyId: string;
  partyName: string;
  issueDate: string;
  dueDate: string;
  status: DocumentStatus;
  regime: FiscalRegime;
  lines: DocumentLine[];
  notes: string;
  paymentMethod: string;
  payments?: DocumentPayment[];
  originDocumentId?: string;
  createdAt: string;
  sentAt?: string;
  paidAt?: string;
}

export interface ExportRecord {
  id: string;
  name: string;
  format: string;
  date: string;
  status: 'Généré' | 'Envoyé' | 'Erreur';
  size: string;
}

export type PdpStatus = 'prepared' | 'transmitted' | 'acknowledged' | 'rejected' | 'received' | 'refused' | 'cancelled';

export interface PdpEventInput {
  status: PdpStatus;
  providerReference: string;
  note: string;
  occurredAt: string;
}

export interface PdpEvent extends PdpEventInput {
  id: string;
  documentId: string;
  actor: string;
  recordedAt: string;
}

export type CatalogItemKind = 'Produit' | 'Prestation';

export interface CatalogItem {
  id: string;
  name: string;
  description: string;
  kind: CatalogItemKind;
  unit: string;
  unitPrice: number;
  vatRate: number;
  active: boolean;
  createdAt: string;
}

export type UserRole = 'owner' | 'member' | 'readonly';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  createdAt?: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  actorName: string;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AuditLogResponse {
  items: AuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface AppData {
  company: Company;
  parties: Party[];
  events: CalendarEvent[];
  documents: BusinessDocument[];
  catalog?: CatalogItem[];
  exports: ExportRecord[];
  pdpEvents: PdpEvent[];
}

export interface TabItem {
  id: PageId;
  label: string;
  icon: string;
}
