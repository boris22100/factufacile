import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../src/App';

describe('rendu de l’application', () => {
  it('rend le tableau de bord sans erreur runtime', () => {
    const html = renderToString(React.createElement(App));
    expect(html).toContain('Bonjour Camille');
    expect(html).toContain('Chiffre d’affaires encaissé');
    expect(html).toContain('Atelier Nova');
  });
});
