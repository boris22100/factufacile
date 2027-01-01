const actionLabels: Record<string, string> = {
  owner_setup: 'Initialisation du propriétaire',
  login: 'Connexion réussie',
  login_failed: 'Échec de connexion',
  logout: 'Déconnexion',
  mfa_setup_started: 'Initialisation MFA',
  mfa_enable: 'MFA activé',
  mfa_disable: 'MFA désactivé',
  mfa_login: 'Connexion MFA réussie',
  mfa_login_failed: 'Échec MFA',
  mfa_recovery_used: 'Code de récupération utilisé',
  user_create: 'Utilisateur créé',
  user_update: 'Utilisateur modifié',
  update_smtp_settings: 'Configuration SMTP modifiée',
  delete_smtp_settings: 'Configuration SMTP supprimée',
  smtp_test: 'Test SMTP envoyé',
  backup_export: 'Sauvegarde exportée',
  restore: 'Restauration effectuée',
  export_download: 'Export FEC téléchargé',
  pdp_status_manual: 'Statut PDP déclaré manuellement',
  setup: 'Paramétrage initial',
};

const entityLabels: Record<string, string> = {
  auth: 'Authentification',
  user: 'Utilisateur',
  company: 'Entreprise',
  backup: 'Sauvegarde',
  export: 'Export',
  party: 'Contact',
  event: 'Événement',
  document: 'Document',
  catalog_item: 'Catalogue',
  pdp_event: 'Cycle de vie PDP',
};

const payloadLabels: Record<string, string> = {
  provider: 'Fournisseur',
  enabled: 'Actif',
  passwordChanged: 'Secret modifié',
  previousConfiguration: 'Configuration précédente',
  preferencesChanged: 'Préférences modifiées',
  role: 'Rôle',
  active: 'Actif',
  format: 'Format',
  status: 'Statut',
  period: 'Période',
  recoveryCodes: 'Codes générés',
  method: 'Méthode',
  attempts: 'Tentatives',
  mfa: 'MFA',
  providerReference: 'Référence PDP',
  manual: 'Déclaration manuelle',
};

export const formatAuditAction = (action: string, entityType: string) => {
  if (actionLabels[action]) return actionLabels[action];
  if (action === 'create') return `Création · ${formatAuditEntity(entityType)}`;
  if (action === 'update') return `Modification · ${formatAuditEntity(entityType)}`;
  if (action === 'upsert') return `Modification · ${formatAuditEntity(entityType)}`;
  return action.replace(/_/g, ' ');
};

export const formatAuditEntity = (entityType: string) => entityLabels[entityType] ?? entityType.replace(/_/g, ' ');

export const formatAuditPayload = (payload: Record<string, unknown>) => {
  const entries = Object.entries(payload);
  if (!entries.length) return '—';
  return entries.map(([key, value]) => {
    const label = payloadLabels[key] ?? key;
    const formatted = typeof value === 'boolean' ? (value ? 'oui' : 'non') : typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
    return `${label} : ${formatted}`;
  }).join(' · ');
};
