import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import Contacts from '../src/pages/Contacts';
import Dashboard from '../src/pages/Dashboard';
import Agenda from '../src/pages/Agenda';
import Invoices from '../src/pages/Invoices';
import Exports from '../src/pages/Exports';
import Compliance from '../src/pages/Compliance';
import Settings from '../src/pages/Settings';
import { DocumentFormModal, EventFormModal, PartyFormModal } from '../src/components/Forms';
import PaymentModal from '../src/components/PaymentModal';
import Catalog from '../src/pages/Catalog';
import CatalogFormModal from '../src/components/CatalogFormModal';
import Auth from '../src/components/Auth';
import UsersPanel from '../src/components/UsersPanel';
import BackupPanel from '../src/components/BackupPanel';

const notify = () => undefined;
const noop = () => undefined;

describe('rendu des écrans métier', () => {
  it('rend les annuaires, le calendrier et la facturation', () => {
    const contacts = renderToString(<Contacts data={demoData} kind="client" onAdd={noop} onUpdate={noop} onDelete={noop} onClearSelection={noop} notify={notify} />);
    const agenda = renderToString(<Agenda data={demoData} mode="agenda" initialDate="2026-12-30" onAdd={noop} onUpdate={noop} onCreateInvoice={noop} onClearSelection={noop} notify={notify} />);
    const invoices = renderToString(<Invoices data={demoData} onNew={noop} onUpdate={noop} onDelete={noop} onConvert={noop} onClearSelection={noop} notify={notify} />);
    expect(contacts).toContain('Maison Lambert');
    expect(agenda).toContain('Atelier cadrage refonte');
    expect(invoices).toContain('FAC-2026-0048');
  });

  it('calcule la charge et positionne les événements à leur horaire', () => {
    const agenda = renderToString(<Agenda data={demoData} mode="agenda" initialDate="2026-12-30" onAdd={noop} onUpdate={noop} onCreateInvoice={noop} onClearSelection={noop} notify={notify} />);
    expect(agenda).toContain('30 h 30');
    expect(agenda).toContain('top:96px');
    expect(agenda).toContain('height:64px');
    expect(agenda).toContain('base de 35 h');
  });

  it('rend les exports, la conformité et les paramètres', () => {
    const exports = renderToString(<Exports data={demoData} onAddExport={noop} notify={notify} onNavigateCompliance={noop} />);
    const compliance = renderToString(<Compliance data={demoData} onUpdateCompany={noop} canManagePdp pdpPersistent={false} onRecordPdpEvent={async () => { throw new Error('non utilisé'); }} notify={notify} />);
    const settings = renderToString(<Settings data={demoData} theme="light" orientation="horizontal" connection="Démo" onTheme={noop} onOrientation={noop} onSaveCompany={noop} notify={notify} />);
    expect(exports).toContain('Fichier des écritures comptables');
    expect(compliance).toContain('Paramètres PDP');
    expect(compliance).toContain('Préparation CII locale');
    expect(compliance).toContain('Cycle de vie PDP manuel');
    expect(compliance).not.toContain('78%');
    expect(settings).toContain('Informations de l’entreprise');
  });

  it('rend les trois formulaires de création', () => {
    const party = renderToString(<PartyFormModal company={demoData.company} kind="client" onClose={noop} onSave={noop} />);
    const event = renderToString(<EventFormModal data={demoData} onClose={noop} onSave={noop} />);
    const scheduledEvent = renderToString(<EventFormModal data={demoData} initialDate="2027-01-05" onClose={noop} onSave={noop} />);
    const document = renderToString(<DocumentFormModal data={demoData} kind="invoice" onClose={noop} onSave={noop} />);
    const credit = renderToString(<DocumentFormModal data={demoData} kind="credit" onClose={noop} onSave={noop} />);
    expect(party).toContain('Confidentialité');
    expect(event).toContain('Ajouter à l’agenda');
    expect(scheduledEvent).toContain('value="2027-01-05"');
    expect(document).toContain('Prestations &amp; produits');
    expect(credit).toContain('Facture d’origine');
    expect(credit).toContain('FAC-2026-0048');
  });

  it('rend le formulaire de paiement avec le solde restant', () => {
    const modal = renderToString(<PaymentModal document={demoData.documents[0]} onClose={noop} onSave={noop} />);
    expect(modal).toContain('Reste à payer');
    expect(modal).toContain('Enregistrer le paiement');
    expect(modal).toContain('value="3000.00"');
  });

  it('rend le catalogue et son sélecteur dans les documents', () => {
    const page = renderToString(<Catalog data={demoData} onAdd={noop} onEdit={noop} />);
    const form = renderToString(<CatalogFormModal onClose={noop} onSave={noop} onDelete={noop} />);
    const document = renderToString(<DocumentFormModal data={demoData} kind="invoice" onClose={noop} onSave={noop} />);
    expect(page).toContain('Accompagnement mensuel');
    expect(form).toContain('Prix unitaire HT');
    expect(document).toContain('Ajouter depuis le catalogue');
    expect(document).toContain('Accompagnement mensuel');
  });

  it('rend les écrans d’authentification, utilisateurs et sauvegardes', () => {
    const login = renderToString(<Auth mode="login" onAuthenticated={noop} />);
    const setup = renderToString(<Auth mode="setup" onAuthenticated={noop} />);
    const users = renderToString(<UsersPanel notify={notify} />);
    const backup = renderToString(<BackupPanel connection="PostgreSQL" notify={notify} />);
    expect(login).toContain('Connexion à FactuFacile');
    expect(setup).toContain('Créez le compte propriétaire');
    expect(users).toContain('Inviter un utilisateur');
    expect(backup).toContain('Exporter PostgreSQL');
    expect(backup).toContain('Restaurer une sauvegarde');
  });

  it('ne montre pas les indicateurs de démo dans un espace vierge', () => {
    const data = { ...demoData, company: { ...demoData.company, setupCompleted: true }, parties: [], events: [], documents: [], exports: [] };
    const html = renderToString(<Dashboard data={data} onNavigate={noop} onNewInvoice={noop} onNewEvent={noop} onSelectDocument={noop} />);
    expect(html).toContain('Votre espace est prêt');
    expect(html).not.toContain('94200');
  });

  it('distingue les patients des clients et payeurs en profil paramédical', () => {
    const company = { ...demoData.company, profile: 'paramedical' as const, setupCompleted: true, ownerName: 'Alex Martin', profession: 'Infirmier', practiceType: 'Libéral' };
    const patient = { ...demoData.parties[0], id: 'patient-1', kind: 'patient' as const, name: 'Jean Dupont', contact: 'Jean Dupont', siren: '', siret: '', vatNumber: '' };
    const data = { ...demoData, company, parties: [patient, ...demoData.parties] };
    const contacts = renderToString(<Contacts data={data} kind="patient" onAdd={noop} onUpdate={noop} onDelete={noop} onClearSelection={noop} notify={notify} />);
    const party = renderToString(<PartyFormModal company={company} kind="patient" onClose={noop} onSave={noop} />);
    const document = renderToString(<DocumentFormModal data={data} kind="invoice" onClose={noop} onSave={noop} />);
    expect(contacts).toContain('Jean Dupont');
    expect(contacts).toContain('Suivi administratif');
    expect(party).toContain('Aucune donnée médicale');
    expect(party).not.toContain('N° de TVA intracommunautaire');
    expect(document).toContain('Patients');
    expect(document).toContain('Jean Dupont');
    expect(document).toContain('Clients &amp; payeurs');
  });
});
