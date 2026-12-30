import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import Contacts from '../src/pages/Contacts';
import Agenda from '../src/pages/Agenda';
import Invoices from '../src/pages/Invoices';
import Exports from '../src/pages/Exports';
import Compliance from '../src/pages/Compliance';
import Settings from '../src/pages/Settings';
import { DocumentFormModal, EventFormModal, PartyFormModal } from '../src/components/Forms';

const notify = () => undefined;
const noop = () => undefined;

describe('rendu des écrans métier', () => {
  it('rend les annuaires, le calendrier et la facturation', () => {
    const contacts = renderToString(<Contacts data={demoData} kind="client" onAdd={noop} onUpdate={noop} onDelete={noop} onClearSelection={noop} notify={notify} />);
    const agenda = renderToString(<Agenda data={demoData} mode="agenda" onAdd={noop} onUpdate={noop} onCreateInvoice={noop} onClearSelection={noop} notify={notify} />);
    const invoices = renderToString(<Invoices data={demoData} onNew={noop} onUpdate={noop} onDelete={noop} onConvert={noop} onClearSelection={noop} notify={notify} />);
    expect(contacts).toContain('Maison Lambert');
    expect(agenda).toContain('Atelier cadrage refonte');
    expect(invoices).toContain('FAC-2026-0048');
  });

  it('rend les exports, la conformité et les paramètres', () => {
    const exports = renderToString(<Exports data={demoData} onAddExport={noop} notify={notify} onNavigateCompliance={noop} />);
    const compliance = renderToString(<Compliance data={demoData} onUpdateCompany={noop} notify={notify} />);
    const settings = renderToString(<Settings data={demoData} theme="light" orientation="horizontal" connection="Démo" onTheme={noop} onOrientation={noop} onSaveCompany={noop} notify={notify} />);
    expect(exports).toContain('Fichier des écritures comptables');
    expect(compliance).toContain('Paramètres PDP');
    expect(settings).toContain('Informations de l’entreprise');
  });

  it('rend les trois formulaires de création', () => {
    const party = renderToString(<PartyFormModal kind="client" onClose={noop} onSave={noop} />);
    const event = renderToString(<EventFormModal data={demoData} onClose={noop} onSave={noop} />);
    const document = renderToString(<DocumentFormModal data={demoData} kind="invoice" onClose={noop} onSave={noop} />);
    expect(party).toContain('Confidentialité');
    expect(event).toContain('Ajouter à l’agenda');
    expect(document).toContain('Prestations &amp; produits');
  });
});
