import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { demoData } from '../src/data';
import type { BusinessDocument, VatCategory } from '../src/types';

const root = fileURLToPath(new URL('../', import.meta.url));
let child: ChildProcess | undefined;
let baseUrl = '';
let serverOutput = '';

const availablePort = async () => {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('Port local indisponible');
  const { port } = address;
  listener.close();
  await once(listener, 'close');
  return port;
};

const request = async (path: string, method = 'GET', body?: unknown) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string } & Record<string, unknown>;
  return { status: response.status, body: payload };
};

const invoice = () => JSON.parse(JSON.stringify(demoData.documents[0])) as BusinessDocument;
const documentWithVat = (id: string, number: string, vatCategory?: VatCategory): BusinessDocument => ({
  ...invoice(),
  id,
  number,
  issueDate: '2027-01-10',
  dueDate: '2027-02-09',
  status: 'Envoyée',
  originDocumentId: undefined,
  lines: [{
    ...invoice().lines[0],
    id: `${id}-line`,
    vatRate: vatCategory ? 0 : 20,
    vatCategory,
    vatExemptionReason: vatCategory ? `Motif juridique ${vatCategory}` : '',
  }],
});
const credit = (id: string, number: string, originDocumentId?: string): BusinessDocument => ({
  ...documentWithVat(id, number),
  kind: 'credit',
  status: 'Avoir',
  issueDate: '2027-01-15',
  dueDate: '2027-02-14',
  originDocumentId,
});

beforeAll(async () => {
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const processHandle = spawn(resolve(root, 'node_modules/.bin/tsx'), ['server/index.ts'], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: '',
      FACTUFACILE_HOST: '127.0.0.1',
      FACTUFACILE_PORT: String(port),
      AUTH_REQUIRED: 'false',
      ALLOW_DEMO_MODE: 'true',
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child = processHandle;
  processHandle.stdout.on('data', (chunk) => { serverOutput += String(chunk); });
  processHandle.stderr.on('data', (chunk) => { serverOutput += String(chunk); });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (processHandle.exitCode !== null) throw new Error(`Serveur de test arrêté: ${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error(`Serveur de test indisponible: ${serverOutput}`);
}, 15000);

afterAll(async () => {
  if (!child || child.exitCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGTERM');
  await Promise.race([exited, delay(2000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
});

describe('validation fiscale de l’API des documents', () => {
  it('refuse un avoir sans facture d’origine', async () => {
    const result = await request('/api/documents', 'POST', credit('api-credit-missing', 'AV-API-MISSING'));
    expect(result.status).toBe(400);
    expect(result.body.error).toContain('facture d’origine est requise');
  });

  it('accepte et conserve un avoir relié à une facture émise', async () => {
    const result = await request('/api/documents', 'POST', credit('api-credit-valid', 'AV-API-VALID', 'doc-1'));
    expect(result.status).toBe(201);
    expect(result.body.originDocumentId).toBe('doc-1');
    const bootstrap = await request('/api/bootstrap');
    const stored = (bootstrap.body.documents as BusinessDocument[]).find((document) => document.id === 'api-credit-valid');
    expect(stored?.originDocumentId).toBe('doc-1');
  });

  it('refuse une ligne à 0 % sans catégorie ou sans motif', async () => {
    const missingCategory = documentWithVat('api-zero-category', 'FAC-API-ZERO-CATEGORY');
    missingCategory.lines[0].vatRate = 0;
    missingCategory.lines[0].vatCategory = undefined;
    missingCategory.lines[0].vatExemptionReason = '';
    const categoryResult = await request('/api/documents', 'POST', missingCategory);
    expect(categoryResult.status).toBe(400);
    expect(categoryResult.body.error).toContain('catégorie E ou AE');

    const missingReason = documentWithVat('api-zero-reason', 'FAC-API-ZERO-REASON', 'E');
    missingReason.lines[0].vatExemptionReason = '';
    const reasonResult = await request('/api/documents', 'POST', missingReason);
    expect(reasonResult.status).toBe(400);
    expect(reasonResult.body.error).toContain('motif juridique');
  });

  it.each(['E', 'AE'] as const)('accepte et retourne une ligne à 0 % de catégorie %s', async (vatCategory) => {
    const document = documentWithVat(`api-vat-${vatCategory}`, `FAC-API-${vatCategory}`, vatCategory);
    const result = await request('/api/documents', 'POST', document);
    expect(result.status).toBe(201);
    expect(result.body.lines).toEqual([expect.objectContaining({ vatRate: 0, vatCategory, vatExemptionReason: `Motif juridique ${vatCategory}` })]);
  });

  it('accepte une ancienne ligne à TVA positive sans catégorie stockée', async () => {
    const document = documentWithVat('api-legacy-positive', 'FAC-API-LEGACY');
    document.lines[0].vatCategory = undefined;
    const result = await request('/api/documents', 'POST', document);
    expect(result.status).toBe(201);
  });

  it('protège les champs critiques de la facture d’origine tout en permettant son paiement', async () => {
    const created = await request('/api/documents', 'POST', credit('api-credit-protected', 'AV-API-PROTECTED', 'doc-1'));
    expect(created.status).toBe(201);
    const origin = invoice();
    const renamed = await request('/api/documents/doc-1', 'PUT', { ...origin, number: 'FAC-MODIFIEE' });
    expect(renamed.status).toBe(400);
    expect(renamed.body.error).toContain('origine d’un avoir');
    const otherCustomer = await request('/api/documents/doc-1', 'PUT', { ...origin, partyName: 'Autre client' });
    expect(otherCustomer.status).toBe(400);
    const draft = await request('/api/documents/doc-1', 'PUT', { ...origin, status: 'Brouillon' });
    expect(draft.status).toBe(400);
    const paid = await request('/api/documents/doc-1', 'PUT', { ...origin, status: 'Payée' });
    expect(paid.status).toBe(200);
    expect(paid.body.status).toBe('Payée');
  });
});
