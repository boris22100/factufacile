import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../src/App';

describe('rendu de l’application', () => {
  it('présente l’assistant de paramétrage au premier lancement', () => {
    const html = renderToString(React.createElement(App));
    expect(html).toContain('Paramétrons votre espace de travail');
    expect(html).toContain('Paramédical');
    expect(html).toContain('Explorer la démo');
    expect(html).toContain('Atelier Nova');
  });
});
