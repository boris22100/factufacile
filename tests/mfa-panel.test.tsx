import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import Auth from '../src/components/Auth';
import MfaPanel from '../src/components/MfaPanel';

describe('interface MFA', () => {
  it('présente la configuration propriétaire sans afficher de secret initial', () => {
    const html = renderToString(<MfaPanel notify={() => undefined} />);
    expect(html).toContain('Authentification à deux facteurs');
    expect(html).toContain('Chargement du statut MFA');
    expect(html).not.toContain('otpauth://');
    expect(html).not.toContain('recoveryCodes');
  });

  it('conserve les écrans de connexion et d’initialisation existants', () => {
    expect(renderToString(<Auth mode="login" onAuthenticated={() => undefined} />)).toContain('Connexion à FactuFacile');
    expect(renderToString(<Auth mode="setup" onAuthenticated={() => undefined} />)).toContain('Créez le compte propriétaire');
  });
});
