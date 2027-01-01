import type { AppData } from './types';

export const demoData: AppData = {
  company: {
    profile: 'business',
    setupCompleted: false,
    ownerName: 'Camille Robert',
    profession: '',
    professionalId: '',
    practiceType: '',
    retentionYears: 3,
    name: 'Atelier Nova',
    legalName: 'Atelier Nova SASU',
    siren: '912 456 789',
    siret: '912 456 789 00021',
    vatNumber: 'FR 42 912456789',
    regime: 'BIC',
    address: '24 rue des Ateliers',
    postalCode: '69003',
    city: 'Lyon',
    email: 'bonjour@atelier-nova.fr',
    phone: '04 78 00 12 34',
    invoicePrefix: 'FAC-2026',
    paymentDelay: 30,
    customerAccount: '411000',
    salesAccount: '707000',
    vatAccount: '445710',
    bankAccount: '512000',
    salesJournal: 'VT',
    bankJournal: 'BQ',
    emailNotifications: false,
    automaticReminders: false,
    latePenalty: '3 fois le taux d’intérêt légal',
    pdp: 'Non configurée',
  },
  parties: [
    {
      id: 'party-1', kind: 'client', name: 'Maison Lambert', contact: 'Sophie Lambert', email: 'sophie@maisonlambert.fr', phone: '06 12 44 87 21',
      address: '18 rue de la République', postalCode: '69002', city: 'Lyon', country: 'France', siren: '834 221 090', siret: '834 221 090 00018', vatNumber: 'FR 12 834221090', regime: 'BIC', status: 'Actif', tags: ['Régulier', 'B2B'], consent: true, consentDate: '2026-01-12', retentionUntil: '2029-01-12', notes: 'Contact privilégié pour les projets de rénovation.', createdAt: '2026-01-12', lastActivity: '2026-12-28', totalBilled: 12840,
    },
    {
      id: 'party-2', kind: 'client', name: 'Studio Moka', contact: 'Thomas Morel', email: 'thomas@studiomoka.fr', phone: '06 33 19 82 40',
      address: '7 cours Vitton', postalCode: '69006', city: 'Lyon', country: 'France', siren: '901 442 301', siret: '901 442 301 00012', vatNumber: 'FR 40 901442301', regime: 'BNC', status: 'Actif', tags: ['Design', 'B2B'], consent: true, consentDate: '2026-02-03', retentionUntil: '2029-02-03', notes: 'Facturation mensuelle pour l’accompagnement produit.', createdAt: '2026-02-03', lastActivity: '2026-12-22', totalBilled: 8600,
    },
    {
      id: 'party-3', kind: 'client', name: 'Cabinet Arbre', contact: 'Inès Bernard', email: 'ines@cabinet-arbre.fr', phone: '04 72 18 32 10',
      address: '42 avenue Jean Jaurès', postalCode: '69007', city: 'Lyon', country: 'France', siren: '788 519 204', siret: '788 519 204 00027', vatNumber: 'FR 82 788519204', regime: 'BNC', status: 'Prospect', tags: ['Nouveau'], consent: false, consentDate: '', retentionUntil: '2027-12-30', notes: 'Demande de devis reçue via le site web.', createdAt: '2026-11-18', lastActivity: '2026-12-18', totalBilled: 0,
    },
    {
      id: 'party-4', kind: 'client', name: 'Boulangerie Sésame', contact: 'Marc Dubois', email: 'marc@boulangerie-sesame.fr', phone: '06 08 27 61 09',
      address: '3 place Bellecour', postalCode: '69002', city: 'Lyon', country: 'France', siren: '512 889 400', siret: '512 889 400 00031', vatNumber: 'FR 09 512889400', regime: 'BIC', status: 'Actif', tags: ['Commerce', 'Local'], consent: true, consentDate: '2025-09-22', retentionUntil: '2028-09-22', notes: 'Intervention sur site le mardi matin.', createdAt: '2025-09-22', lastActivity: '2026-12-15', totalBilled: 4290,
    },
    {
      id: 'party-5', kind: 'client', name: 'ClaireMartin Conseil', contact: 'Claire Martin', email: 'claire@cmconseil.fr', phone: '06 42 18 90 33',
      address: '16 rue Garibaldi', postalCode: '69006', city: 'Lyon', country: 'France', siren: '', siret: '', vatNumber: '', regime: 'BNC', status: 'Actif', tags: ['Indépendant'], consent: true, consentDate: '2026-04-08', retentionUntil: '2029-04-08', notes: 'Auto-entrepreneure, TVA non applicable sur ses propres factures.', createdAt: '2026-04-08', lastActivity: '2026-12-10', totalBilled: 3200,
    },
    {
      id: 'party-6', kind: 'supplier', name: 'Papeterie du Rhône', contact: 'Service commandes', email: 'commandes@papeterie-rhone.fr', phone: '04 78 42 18 90',
      address: '91 rue de Marseille', postalCode: '69007', city: 'Lyon', country: 'France', siren: '442 090 118', siret: '442 090 118 00019', vatNumber: 'FR 33 442090118', regime: 'BIC', status: 'Actif', tags: ['Fournisseur', 'Fournitures'], consent: true, consentDate: '2025-06-01', retentionUntil: '2028-06-01', notes: 'Fournisseur de fournitures et supports imprimés.', createdAt: '2025-06-01', lastActivity: '2026-12-05', totalBilled: 0,
    },
    {
      id: 'party-7', kind: 'supplier', name: 'Cloud Hébergement EU', contact: 'Support comptes', email: 'billing@cloud-eu.example', phone: '01 84 80 20 20',
      address: '12 avenue de l’Europe', postalCode: '75013', city: 'Paris', country: 'France', siren: '903 118 442', siret: '903 118 442 00015', vatNumber: 'FR 11 903118442', regime: 'BIC', status: 'Actif', tags: ['Fournisseur', 'Logiciel'], consent: true, consentDate: '2026-01-05', retentionUntil: '2029-01-05', notes: 'Contrat annuel avec renouvellement tacite.', createdAt: '2026-01-05', lastActivity: '2026-12-01', totalBilled: 0,
    },
  ],
  events: [
    { id: 'event-1', title: 'Atelier cadrage refonte', type: 'Rendez-vous', partyId: 'party-1', partyName: 'Maison Lambert', date: '2026-12-30', start: '09:30', end: '10:30', location: 'Visio · Lien envoyé', status: 'Confirmé', description: 'Valider le périmètre et les livrables du premier sprint.', amount: 0 },
    { id: 'event-2', title: 'Maintenance poste de caisse', type: 'Intervention', partyId: 'party-4', partyName: 'Boulangerie Sésame', date: '2026-12-30', start: '14:00', end: '16:00', location: '3 place Bellecour, Lyon', status: 'Planifié', description: 'Diagnostic et mise à jour du poste de caisse.', amount: 280 },
    { id: 'event-3', title: 'Point mensuel produit', type: 'Réunion', partyId: 'party-2', partyName: 'Studio Moka', date: '2026-12-31', start: '11:00', end: '12:00', location: 'Studio Moka · Lyon 6e', status: 'Confirmé', description: 'Revue des indicateurs et priorisation du backlog.', amount: 0 },
    { id: 'event-4', title: 'Envoi de la facture décembre', type: 'Échéance', partyId: 'party-5', partyName: 'ClaireMartin Conseil', date: '2027-01-02', start: '09:00', end: '09:30', location: 'FactuFacile', status: 'Planifié', description: 'Vérifier les lignes et envoyer la facture au client.', amount: 800 },
    { id: 'event-5', title: 'Installation nouvel écran', type: 'Intervention', partyId: 'party-1', partyName: 'Maison Lambert', date: '2027-01-05', start: '10:00', end: '12:30', location: '18 rue de la République, Lyon', status: 'Planifié', description: 'Installation et paramétrage du nouvel écran d’accueil.', amount: 450 },
    { id: 'event-6', title: 'Relance devis Cabinet Arbre', type: 'Échéance', partyId: 'party-3', partyName: 'Cabinet Arbre', date: '2027-01-07', start: '15:00', end: '15:30', location: 'Téléphone', status: 'Planifié', description: 'Prendre des nouvelles de la proposition envoyée le 18 décembre.', amount: 0 },
  ],
  documents: [
    {
      id: 'doc-1', kind: 'invoice', number: 'FAC-2026-0048', partyId: 'party-1', partyName: 'Maison Lambert', issueDate: '2026-12-28', dueDate: '2027-01-27', status: 'Envoyée', regime: 'BIC', paymentMethod: 'Virement bancaire', createdAt: '2026-12-28T09:15:00Z', sentAt: '2026-12-28T09:20:00Z',
      lines: [{ id: 'line-1', description: 'Accompagnement refonte · décembre', quantity: 1, unitPrice: 1800, vatRate: 20 }, { id: 'line-2', description: 'Atelier de cadrage', quantity: 2, unitPrice: 350, vatRate: 20 }], notes: 'Merci de votre confiance.',
    },
    {
      id: 'doc-2', kind: 'invoice', number: 'FAC-2026-0047', partyId: 'party-2', partyName: 'Studio Moka', issueDate: '2026-12-22', dueDate: '2027-01-21', status: 'Payée', regime: 'BNC', paymentMethod: 'Virement bancaire', createdAt: '2026-12-22T14:00:00Z', sentAt: '2026-12-22T14:05:00Z', paidAt: '2026-12-29T10:30:00Z',
      lines: [{ id: 'line-3', description: 'Abonnement accompagnement produit', quantity: 1, unitPrice: 1200, vatRate: 20 }], notes: 'Règlement reçu le 29 décembre.',
    },
    {
      id: 'doc-3', kind: 'invoice', number: 'FAC-2026-0046', partyId: 'party-4', partyName: 'Boulangerie Sésame', issueDate: '2026-12-15', dueDate: '2026-12-29', status: 'En retard', regime: 'BIC', paymentMethod: 'Chèque', createdAt: '2026-12-15T08:30:00Z', sentAt: '2026-12-15T08:35:00Z',
      lines: [{ id: 'line-4', description: 'Intervention technique sur site', quantity: 3, unitPrice: 280, vatRate: 20 }, { id: 'line-5', description: 'Fournitures', quantity: 1, unitPrice: 90, vatRate: 20 }], notes: 'Pénalités de retard exigibles sans rappel.',
    },
    {
      id: 'doc-4', kind: 'invoice', number: 'FAC-2026-0045', partyId: 'party-5', partyName: 'ClaireMartin Conseil', issueDate: '2026-12-10', dueDate: '2027-01-09', status: 'Payée', regime: 'BNC', paymentMethod: 'Virement bancaire', createdAt: '2026-12-10T11:00:00Z', sentAt: '2026-12-10T11:05:00Z', paidAt: '2026-12-18T16:00:00Z',
      lines: [{ id: 'line-6', description: 'Session de formation · 2 jours', quantity: 2, unitPrice: 800, vatRate: 0, vatCategory: 'E', vatExemptionReason: 'TVA non applicable, article 293 B du CGI' }], notes: '',
    },
    {
      id: 'doc-5', kind: 'quote', number: 'DEV-2026-0031', partyId: 'party-3', partyName: 'Cabinet Arbre', issueDate: '2026-12-18', dueDate: '2027-01-17', status: 'Envoyée', regime: 'BNC', paymentMethod: 'Virement bancaire', createdAt: '2026-12-18T15:40:00Z', sentAt: '2026-12-18T15:45:00Z',
      lines: [{ id: 'line-7', description: 'Audit organisationnel', quantity: 1, unitPrice: 1500, vatRate: 20 }, { id: 'line-8', description: 'Restitution et plan d’action', quantity: 1, unitPrice: 600, vatRate: 20 }], notes: 'Devis valable 30 jours.',
    },
    {
      id: 'doc-6', kind: 'quote', number: 'DEV-2026-0030', partyId: 'party-1', partyName: 'Maison Lambert', issueDate: '2026-12-05', dueDate: '2027-01-04', status: 'Accepté', regime: 'BIC', paymentMethod: 'Virement bancaire', createdAt: '2026-12-05T10:00:00Z', sentAt: '2026-12-05T10:05:00Z',
      lines: [{ id: 'line-9', description: 'Installation écran d’accueil', quantity: 1, unitPrice: 450, vatRate: 20 }], notes: 'Acompte de 30 % à la commande.',
    },
  ],
  catalog: [
    { id: 'catalog-1', name: 'Accompagnement mensuel', description: 'Suivi et accompagnement administratif mensuel.', kind: 'Prestation', unit: 'Forfait', unitPrice: 1200, vatRate: 20, active: true, createdAt: '2026-01-05T09:00:00.000Z' },
    { id: 'catalog-2', name: 'Atelier de cadrage', description: 'Atelier de cadrage et restitution des livrables.', kind: 'Prestation', unit: 'Atelier', unitPrice: 350, vatRate: 20, active: true, createdAt: '2026-01-05T09:00:00.000Z' },
    { id: 'catalog-3', name: 'Écran d’accueil', description: 'Fourniture et installation d’un écran d’accueil.', kind: 'Produit', unit: 'Unité', unitPrice: 450, vatRate: 20, active: true, createdAt: '2026-01-05T09:00:00.000Z' },
  ],
  exports: [
    { id: 'export-1', name: 'FEC décembre 2026', format: 'FEC · CSV', date: '2026-12-29T18:20:00Z', status: 'Généré', size: '18 Ko' },
    { id: 'export-2', name: 'Ventes novembre 2026', format: 'CSV générique', date: '2026-11-30T17:45:00Z', status: 'Envoyé', size: '12 Ko' },
  ],
  pdpEvents: [],
};

export const emptyCompany = demoData.company;
