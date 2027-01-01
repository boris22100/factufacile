import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import AuditLogPanel from '../src/components/AuditLogPanel';
import { formatAuditAction, formatAuditPayload } from '../src/lib/audit';

describe('consultation du journal d’audit', () => {
  it('présente les filtres et réserve la consultation à PostgreSQL', () => {
    const html = renderToString(<AuditLogPanel connection="PostgreSQL" />);
    expect(html).toContain('Journal d’audit');
    expect(html).toContain('Toutes les actions');
    expect(html).toContain('30 derniers jours');
    expect(html).toContain('Chargement du journal');
    expect(renderToString(<AuditLogPanel connection="Démo" />)).toContain('Connectez PostgreSQL');
  });

  it('traduit les actions et les détails', () => {
    expect(formatAuditAction('login', 'auth')).toBe('Connexion réussie');
    expect(formatAuditAction('update_smtp_settings', 'company')).toBe('Configuration SMTP modifiée');
    expect(formatAuditPayload({ enabled: true, provider: '<script>' })).toBe('Actif : oui · Fournisseur : <script>');
  });
});
