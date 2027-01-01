import type { Pool, PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';
import { listAuditLogs, parseAuditListQuery, recordAudit, sanitizeAuditPayload } from '../server/audit';

describe('journal d’audit', () => {
  it('masque les secrets et limite les payloads sans masquer les indicateurs sûrs', () => {
    const payload = sanitizeAuditPayload({
      password: 'ne-pas-afficher',
      passwordChanged: true,
      SMTP_CREDENTIALS_KEY: 'cle-secrete',
      nested: { token: 'jeton-secret', safe: 'visible' },
      long: 'x'.repeat(600),
    });
    expect(payload).toMatchObject({ password: '[masqué]', passwordChanged: true, SMTP_CREDENTIALS_KEY: '[masqué]', nested: { token: '[masqué]', safe: 'visible' } });
    expect(String(payload.long)).toHaveLength(500);
    expect(JSON.stringify(payload)).not.toContain('ne-pas-afficher');
    expect(JSON.stringify(payload)).not.toContain('cle-secrete');
    expect(sanitizeAuditPayload({ passwordChanged: 'secret' })).toEqual({ passwordChanged: '[masqué]' });
  });

  it('assainit les événements avant insertion', async () => {
    const queries: { text: string; values?: unknown[] }[] = [];
    const client = { query: async (text: string, values?: unknown[]) => { queries.push({ text, values }); return { rows: [] }; } } as unknown as PoolClient;
    await recordAudit(client, { actor: 'user\n1', action: 'login', entityType: 'auth', entityId: 'user-1', payload: { password: 'secret', safe: 'ok' } });
    expect(queries).toHaveLength(1);
    expect(queries[0].values?.[1]).toBe('user 1');
    expect(JSON.stringify(queries[0].values?.[5])).not.toContain('secret');
    expect(JSON.parse(String(queries[0].values?.[5]))).toMatchObject({ password: '[masqué]', safe: 'ok' });
  });

  it('valide les filtres et pagine la consultation', async () => {
    expect(() => parseAuditListQuery({ period: '365' })).toThrow(/Période/);
    expect(() => parseAuditListQuery({ action: 'login; DROP TABLE users' })).toThrow(/invalide/);
    expect(() => parseAuditListQuery({ limit: '101' })).toThrow(/Limite/);
    const queries: { text: string; values?: unknown[] }[] = [];
    const pool = { query: async (text: string, values?: unknown[]) => {
      queries.push({ text, values });
      if (text.includes('COUNT(*)')) return { rows: [{ count: 1 }] };
      return { rows: [{ id: 'log-1', actor: 'user-1', actor_name: 'Propriétaire', actor_email: 'owner@example.test', action: 'login', entity_type: 'auth', entity_id: 'user-1', payload: { token: 'secret', safe: 'ok' }, created_at: new Date('2027-01-01T00:00:00Z') }] };
    } } as unknown as Pool;
    const result = await listAuditLogs(pool, { action: 'login', period: '7', limit: '10', offset: '20' });
    expect(result).toMatchObject({ total: 1, limit: 10, offset: 20, items: [{ actorName: 'Propriétaire', action: 'login', payload: { token: '[masqué]', safe: 'ok' } }] });
    expect(queries[0].values).toEqual(['default', 'login', 7]);
    expect(queries[1].values).toEqual(['default', 'login', 7, 10, 20]);
  });
});
