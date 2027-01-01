import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SmtpSettingsPanel from '../src/components/SmtpSettingsPanel';
import { demoData } from '../src/data';

describe('panneau SMTP propriétaire', () => {
  it('propose Gmail, Brevo et les champs libres sans afficher de secret', () => {
    const html = renderToString(<SmtpSettingsPanel company={demoData.company} notify={() => undefined} />);
    expect(html).toContain('Gmail');
    expect(html).toContain('Brevo');
    expect(html).toContain('Libre / auto-hébergé');
    expect(html).toContain('Serveur SMTP');
    expect(html).toContain('Mot de passe ou clé SMTP');
    expect(html).toContain('Enregistrer et envoyer un test');
    expect(html).toContain('type="password"');
    expect(html).not.toContain('value="secret');
  });
});
