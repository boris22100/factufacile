import { describe, expect, it } from 'vitest';
import { mapPdpEvent, normalizePdpEventInput, PdpError } from '../server/pdp';
import { pdpStatusLabels } from '../src/lib/pdp';

const now = new Date('2027-01-02T12:00:00Z');

describe('déclarations manuelles du cycle PDP', () => {
  it('normalise une transmission avec sa référence et sa date', () => {
    expect(normalizePdpEventInput({ status: 'transmitted', providerReference: '  PDP-123  ', note: '  Déposée sur le portail  ', occurredAt: '2027-01-02T10:30:00Z' }, now)).toEqual({
      status: 'transmitted',
      providerReference: 'PDP-123',
      note: 'Déposée sur le portail',
      occurredAt: '2027-01-02T10:30:00.000Z',
    });
  });

  it('accepte tous les statuts documentés et date une préparation par défaut', () => {
    for (const status of Object.keys(pdpStatusLabels)) {
      const input = normalizePdpEventInput({ status, providerReference: ['transmitted', 'acknowledged'].includes(status) ? 'PDP-1' : '', note: ['rejected', 'refused', 'cancelled'].includes(status) ? 'Motif' : '' }, now);
      expect(input.status).toBe(status);
      expect(input.occurredAt).toBe(now.toISOString());
    }
  });

  it('exige une référence pour les accusés et un motif pour les rejets', () => {
    expect(() => normalizePdpEventInput({ status: 'transmitted' }, now)).toThrow(/référence PDP/);
    expect(() => normalizePdpEventInput({ status: 'acknowledged' }, now)).toThrow(/référence PDP/);
    expect(() => normalizePdpEventInput({ status: 'rejected' }, now)).toThrow(/motif/);
    expect(() => normalizePdpEventInput({ status: 'refused' }, now)).toThrow(/motif/);
    expect(() => normalizePdpEventInput({ status: 'cancelled' }, now)).toThrow(/motif/);
  });

  it('refuse les statuts, dates et contenus invalides', () => {
    expect(() => normalizePdpEventInput({ status: 'sent' }, now)).toThrow(/Statut PDP invalide/);
    expect(() => normalizePdpEventInput({ status: 'prepared', occurredAt: 'date-invalide' }, now)).toThrow(/date.*invalide/);
    expect(() => normalizePdpEventInput({ status: 'prepared', occurredAt: '2027-01-02T12:06:00Z' }, now)).toThrow(/futur/);
    expect(() => normalizePdpEventInput({ status: 'prepared', providerReference: 'x'.repeat(161) }, now)).toThrow(/160 caractères/);
    expect(() => normalizePdpEventInput({ status: 'prepared', note: 'x'.repeat(1001) }, now)).toThrow(/1000 caractères/);
    expect(() => normalizePdpEventInput(null, now)).toThrow(PdpError);
  });

  it('mappe les dates PostgreSQL sans exposer de secret', () => {
    const event = mapPdpEvent({ id: 'pdp-1', document_id: 'doc-1', actor: 'user-1', status: 'received', provider_reference: '', note: 'Réception constatée', occurred_at: new Date('2027-01-02T10:00:00Z'), recorded_at: new Date('2027-01-02T11:00:00Z') });
    expect(event).toEqual({ id: 'pdp-1', documentId: 'doc-1', actor: 'user-1', status: 'received', providerReference: '', note: 'Réception constatée', occurredAt: '2027-01-02T10:00:00.000Z', recordedAt: '2027-01-02T11:00:00.000Z' });
    expect(JSON.stringify(event)).not.toContain('password');
  });
});
