import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { backupValidationError, type BackupPayload } from './backup';

const envelopeFormat = 'factufacile-backup-encrypted';
const authenticationContext = Buffer.from('factufacile-backup-v1');
const backupFilePattern = /^factufacile-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.enc$/;

interface BackupEnvelope {
  version: 1;
  format: typeof envelopeFormat;
  encryptedAt: string;
  iv: string;
  tag: string;
  data: string;
}

export interface BackupMetadata {
  file: string;
  sha256: string;
  size: number;
  encryptedAt: string;
}

export interface BackupStatus {
  lastAttempt: string;
  lastSuccess: string | null;
  lastError: string | null;
  file?: string;
  sha256?: string;
  size?: number;
}

const validateKey = (key: Buffer) => {
  if (key.length !== 32) throw new Error('BACKUP_ENCRYPTION_KEY doit être une clé base64 de 32 octets.');
};

export const readBackupKey = (value?: string) => {
  if (!value) throw new Error('BACKUP_ENCRYPTION_KEY est requise.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) throw new Error('BACKUP_ENCRYPTION_KEY doit être une clé base64 de 32 octets.');
  return key;
};

export const decryptBackup = (serialized: string, key: Buffer): BackupPayload => {
  validateKey(key);
  try {
    const envelope = JSON.parse(serialized) as BackupEnvelope;
    if (envelope.version !== 1 || envelope.format !== envelopeFormat || typeof envelope.data !== 'string' || typeof envelope.iv !== 'string' || typeof envelope.tag !== 'string') throw new Error('format');
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    if (iv.length !== 12 || tag.length !== 16) throw new Error('format');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(authenticationContext);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]).toString('utf8');
    const payload = JSON.parse(plaintext) as BackupPayload;
    const validationError = backupValidationError(payload);
    if (validationError) throw new Error(validationError);
    return payload;
  } catch {
    throw new Error('Sauvegarde chiffrée invalide ou clé incorrecte.');
  }
};

const atomicWrite = async (path: string, content: string) => {
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, content, { mode: 0o600 });
    await rename(temporary, path);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
};

export const writeEncryptedBackup = async (directory: string, payload: BackupPayload, key: Buffer, now = new Date()): Promise<BackupMetadata> => {
  validateKey(key);
  const validationError = backupValidationError(payload);
  if (validationError) throw new Error(validationError);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(authenticationContext);
  const plaintext = JSON.stringify(payload);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const envelope: BackupEnvelope = {
    version: 1,
    format: envelopeFormat,
    encryptedAt: now.toISOString(),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
  const serialized = JSON.stringify(envelope);
  const file = `factufacile-backup-${now.toISOString().replace(/[:.]/g, '-')}.enc`;
  const path = join(directory, file);
  await atomicWrite(path, serialized);
  try {
    const stored = await readFile(path, 'utf8');
    const restored = decryptBackup(stored, key);
    if (JSON.stringify(restored) !== plaintext) throw new Error('La relecture de la sauvegarde diffère de la source.');
  } catch (error) {
    await unlink(path).catch(() => undefined);
    throw error;
  }
  return { file, sha256: createHash('sha256').update(serialized).digest('hex'), size: Buffer.byteLength(serialized), encryptedAt: envelope.encryptedAt };
};

export const readEncryptedBackup = async (directory: string, file: string, key: Buffer) => {
  if (basename(file) !== file || !backupFilePattern.test(file)) throw new Error('Nom de sauvegarde invalide.');
  return decryptBackup(await readFile(join(directory, file), 'utf8'), key);
};

export const writeBackupStatus = async (directory: string, status: BackupStatus) => {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await atomicWrite(join(directory, 'status.json'), JSON.stringify(status));
};

export const readBackupStatus = async (directory: string) => JSON.parse(await readFile(join(directory, 'status.json'), 'utf8')) as BackupStatus;

export const pruneBackups = async (directory: string, retentionDays: number, now = new Date()) => {
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) throw new Error('BACKUP_RETENTION_DAYS doit être compris entre 1 et 3650.');
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.filter((entry) => entry.isFile() && backupFilePattern.test(entry.name)).map(async (entry) => ({ name: entry.name, modifiedAt: (await stat(join(directory, entry.name))).mtimeMs })));
  files.sort((a, b) => b.modifiedAt - a.modifiedAt || b.name.localeCompare(a.name));
  const deleted: string[] = [];
  for (const file of files.slice(1)) {
    if (now.getTime() - file.modifiedAt <= retentionDays * 86400000) continue;
    await unlink(join(directory, file.name));
    deleted.push(file.name);
  }
  return deleted;
};
