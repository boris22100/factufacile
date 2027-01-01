import type { PdpEventInput, PdpStatus } from '../types';

export const pdpStatusLabels: Record<PdpStatus, string> = {
  prepared: 'Préparation locale déclarée',
  transmitted: 'Transmission PDP déclarée',
  acknowledged: 'Accusé PDP déclaré',
  rejected: 'Rejet PDP déclaré',
  received: 'Réception client déclarée',
  refused: 'Refus client déclaré',
  cancelled: 'Annulation déclarée',
};

export class PdpInputError extends Error {}

const cleanInput = (value: unknown, maximum: number, label: string, multiline = false) => {
  const text = String(value ?? '').replace(/\0/g, '');
  const cleaned = (multiline ? text : text.replace(/[\r\n\t]+/g, ' ')).trim();
  if (cleaned.length > maximum) throw new PdpInputError(`${label} ne peut pas dépasser ${maximum} caractères.`);
  return cleaned;
};

export const normalizePdpEventInput = (input: unknown, now = new Date()): PdpEventInput => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new PdpInputError('Déclaration PDP invalide.');
  const body = input as Record<string, unknown>;
  const status = String(body.status ?? '');
  if (!Object.hasOwn(pdpStatusLabels, status)) throw new PdpInputError('Statut PDP invalide.');
  const providerReference = cleanInput(body.providerReference, 160, 'La référence PDP');
  const note = cleanInput(body.note, 1000, 'La note', true);
  if (['transmitted', 'acknowledged'].includes(status) && !providerReference) throw new PdpInputError('La référence PDP est requise pour une transmission ou un accusé.');
  if (['rejected', 'refused', 'cancelled'].includes(status) && !note) throw new PdpInputError('Le motif est requis pour un rejet, un refus ou une annulation.');
  const rawOccurredAt = String(body.occurredAt ?? '').trim() || now.toISOString();
  const occurredDate = new Date(rawOccurredAt);
  if (Number.isNaN(occurredDate.getTime())) throw new PdpInputError('La date de l’événement PDP est invalide.');
  if (occurredDate.getTime() > now.getTime() + 5 * 60 * 1000) throw new PdpInputError('La date de l’événement PDP ne peut pas être dans le futur.');
  return { status: status as PdpStatus, providerReference, note, occurredAt: occurredDate.toISOString() };
};
