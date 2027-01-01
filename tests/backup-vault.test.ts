import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { listBackupTables, type BackupPayload } from '../server/backup';
import { decryptBackup, pruneBackups, readBackupKey, readEncryptedBackup, writeEncryptedBackup } from '../server/backup-vault';

const key = Buffer.from(Array.from({ length: 32 }, (_, index) => index));
const makePayload = (): BackupPayload => {
  const definitions = listBackupTables();
  const tables = Object.fromEntries(definitions.map((definition) => [definition.name, []])) as BackupPayload['tables'];
  const company = Object.fromEntries(definitions.find((definition) => definition.name === 'companies')!.columns.map((column) => [column, null]));
  tables.companies = [{ ...company, id: 'default', name: 'Données confidentielles' }];
  return { version: 1, format: 'postgresql', exportedAt: '2027-01-02T03:04:05.006Z', tables };
};

describe('coffre de sauvegardes chiffrées', () => {
  let directory: string;
  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'factufacile-vault-')); });
  afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

  it('chiffre le contenu, écrit en mode 600 et relit une sauvegarde identique', async () => {
    const payload = makePayload();
    const now = new Date('2027-01-02T03:04:05.006Z');
    const metadata = await writeEncryptedBackup(directory, payload, key, now);
    const path = join(directory, metadata.file);
    const raw = await readFile(path, 'utf8');
    expect(metadata.file).toBe('factufacile-backup-2027-01-02T03-04-05-006Z.enc');
    expect(raw).not.toContain('Données confidentielles');
    expect(raw).not.toContain('"tables"');
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(metadata.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(metadata.size).toBe(Buffer.byteLength(raw));
    expect(await readEncryptedBackup(directory, metadata.file, key)).toEqual(payload);
  });

  it('refuse une altération ou une mauvaise clé', async () => {
    const metadata = await writeEncryptedBackup(directory, makePayload(), key);
    const raw = await readFile(join(directory, metadata.file), 'utf8');
    const envelope = JSON.parse(raw);
    const data = Buffer.from(envelope.data, 'base64');
    data[0] = data[0] ^ 1;
    envelope.data = data.toString('base64');
    expect(() => decryptBackup(JSON.stringify(envelope), key)).toThrow('Sauvegarde chiffrée invalide ou clé incorrecte.');
    expect(() => decryptBackup(raw, Buffer.alloc(32, 9))).toThrow('Sauvegarde chiffrée invalide ou clé incorrecte.');
  });

  it('applique la rétention sans toucher aux autres fichiers', async () => {
    const files = [
      ['factufacile-backup-2027-01-30T00-00-00-000Z.enc', '2027-01-30T00:00:00Z'],
      ['factufacile-backup-2027-01-01T00-00-00-000Z.enc', '2027-01-01T00:00:00Z'],
      ['factufacile-backup-2026-12-01T00-00-00-000Z.enc', '2026-12-01T00:00:00Z'],
    ] as const;
    for (const [file, date] of files) {
      const path = join(directory, file);
      await writeFile(path, 'test');
      await utimes(path, new Date(date), new Date(date));
    }
    await writeFile(join(directory, 'status.json'), '{}');
    await writeFile(join(directory, 'notes.txt'), 'conserver');
    const deleted = await pruneBackups(directory, 7, new Date('2027-02-01T00:00:00Z'));
    expect(deleted).toEqual([files[1][0], files[2][0]]);
    expect(await readFile(join(directory, files[0][0]), 'utf8')).toBe('test');
    expect(await readFile(join(directory, 'status.json'), 'utf8')).toBe('{}');
    expect(await readFile(join(directory, 'notes.txt'), 'utf8')).toBe('conserver');
  });

  it('conserve toujours le dernier fichier et valide les clés et chemins', async () => {
    const oldest = 'factufacile-backup-2026-01-01T00-00-00-000Z.enc';
    const newest = 'factufacile-backup-2026-01-02T00-00-00-000Z.enc';
    for (const [file, date] of [[oldest, '2026-01-01T00:00:00Z'], [newest, '2026-01-02T00:00:00Z']] as const) {
      const path = join(directory, file);
      await writeFile(path, 'test');
      await utimes(path, new Date(date), new Date(date));
    }
    expect(await pruneBackups(directory, 7, new Date('2027-01-01T00:00:00Z'))).toEqual([oldest]);
    expect(await readFile(join(directory, newest), 'utf8')).toBe('test');
    expect(() => readBackupKey('invalide')).toThrow('32 octets');
    expect(readBackupKey(key.toString('base64'))).toEqual(key);
    await expect(readEncryptedBackup(directory, '../secret.enc', key)).rejects.toThrow('Nom de sauvegarde invalide.');
  });
});
