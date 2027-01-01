import type { AppData, Company, PageId, PartyKind } from '../types';
import { accountingSettingsError } from './accounting';

export const pageLabels: Record<PageId, string> = {
  dashboard: 'Vue d’ensemble',
  clients: 'Clients',
  patients: 'Patients',
  suppliers: 'Fournisseurs',
  agenda: 'Agenda',
  interventions: 'Interventions',
  catalog: 'Catalogue',
  invoices: 'Facturation',
  exports: 'Exports comptables',
  compliance: 'Conformité',
  settings: 'Paramètres',
};

const companyDefaults = {
  profile: 'business',
  setupCompleted: true,
  ownerName: 'Responsable',
  profession: '',
  professionalId: '',
  practiceType: '',
  retentionYears: 3,
  customerAccount: '411000',
  salesAccount: '707000',
  vatAccount: '445710',
  bankAccount: '512000',
  salesJournal: 'VT',
  bankJournal: 'BQ',
  emailNotifications: false,
  automaticReminders: false,
} satisfies Partial<Company>;

export const normalizeCompany = (company: Company): Company => ({ ...companyDefaults, ...company });

export const normalizeAppData = (data: AppData): AppData => ({ ...data, company: normalizeCompany(data.company), pdpEvents: Array.isArray(data.pdpEvents) ? data.pdpEvents : [] });

export const isParamedical = (company: Pick<Company, 'profile'>) => company.profile === 'paramedical';

export const getPageLabels = (company: Pick<Company, 'profile'>): Record<PageId, string> => ({
  ...pageLabels,
  clients: isParamedical(company) ? 'Clients & payeurs' : 'Clients',
  interventions: isParamedical(company) ? 'Soins & interventions' : 'Interventions',
});

export const partyPage = (kind: PartyKind): PageId => kind === 'patient' ? 'patients' : kind === 'client' ? 'clients' : 'suppliers';

export const partyKindLabel = (kind: PartyKind, company?: Pick<Company, 'profile'>) => {
  if (kind === 'patient') return 'Patient';
  if (kind === 'supplier') return 'Fournisseur';
  return company && isParamedical(company) ? 'Client / payeur' : 'Client';
};

export const canUsePartyKind = (company: Pick<Company, 'profile'>, kind: PartyKind) => kind !== 'patient' || isParamedical(company);

export const getBillableParties = (data: AppData) => data.parties.filter((party) => (
  party.status !== 'Archivé'
  && (party.kind === 'client' || (party.kind === 'patient' && isParamedical(data.company)))
));

export const companySetupError = (company: Company) => {
  if (!['business', 'paramedical'].includes(company.profile)) return 'Choisissez un profil d’activité valide.';
  if (!['BIC', 'BNC'].includes(company.regime)) return 'Choisissez un régime fiscal valide.';
  if (!Number.isInteger(company.paymentDelay) || company.paymentDelay < 0) return 'Le délai de règlement doit être un nombre de jours positif ou nul.';
  if (!company.ownerName?.trim()) return 'Renseignez le nom du responsable de l’espace.';
  if (!company.name?.trim() || !company.legalName?.trim()) return 'Renseignez le nom commercial et la raison sociale.';
  if (isParamedical(company) && !company.profession?.trim()) return 'Renseignez votre profession ou spécialité.';
  if (!company.invoicePrefix?.trim()) return 'Renseignez le préfixe des factures.';
  if (!Number.isInteger(company.retentionYears) || company.retentionYears < 1 || company.retentionYears > 50) return 'La durée de conservation doit être comprise entre 1 et 50 ans.';
  if (typeof company.emailNotifications !== 'boolean' || typeof company.automaticReminders !== 'boolean') return 'Les préférences de notification doivent être des valeurs booléennes.';
  return accountingSettingsError(company);
};
