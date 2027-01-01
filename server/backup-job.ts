import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { createBackup } from './backup';
import { pruneBackups, readBackupKey, readBackupStatus, writeBackupStatus, writeEncryptedBackup, type BackupMetadata, type BackupStatus } from './backup-vault';

interface ExecuteBackupOptions {
  directory: string;
  key: Buffer;
  retentionDays: number;
  now?: Date;
  secrets?: string[];
}

const errorMessage = (error: unknown, secrets: string[] = []) => {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets.filter(Boolean)) message = message.split(secret).join('[masqué]');
  return message;
};

export const executeBackup = async (pool: Pool, options: ExecuteBackupOptions): Promise<BackupMetadata> => {
  const now = options.now ?? new Date();
  const attemptedAt = now.toISOString();
  let previous: BackupStatus | null = null;
  try { previous = await readBackupStatus(options.directory); } catch { previous = null; }
  try {
    const payload = await createBackup(pool);
    const metadata = await writeEncryptedBackup(options.directory, payload, options.key, now);
    await pruneBackups(options.directory, options.retentionDays, now);
    await writeBackupStatus(options.directory, { lastAttempt: attemptedAt, lastSuccess: attemptedAt, lastError: null, ...metadata });
    return metadata;
  } catch (error) {
    const status: BackupStatus = {
      lastAttempt: attemptedAt,
      lastSuccess: previous?.lastSuccess ?? null,
      lastError: errorMessage(error, options.secrets),
      file: previous?.file,
      sha256: previous?.sha256,
      size: previous?.size,
    };
    await writeBackupStatus(options.directory, status).catch(() => undefined);
    throw error;
  }
};

const main = async () => {
  const once = process.argv.includes('--once');
  const directory = resolve(process.env.BACKUP_DIR ?? '/backups');
  const keyValue = process.env.BACKUP_ENCRYPTION_KEY;
  const key = readBackupKey(keyValue);
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL est requise.');
  const intervalHours = Number(process.env.BACKUP_INTERVAL_HOURS ?? 24);
  if (!Number.isFinite(intervalHours) || intervalHours <= 0 || intervalHours > 168) throw new Error('BACKUP_INTERVAL_HOURS doit être supérieur à 0 et inférieur ou égal à 168 heures.');
  const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS ?? 30);
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 3650) throw new Error('BACKUP_RETENTION_DAYS doit être compris entre 1 et 3650.');
  const pool = new Pool({ connectionString, max: 1 });
  const secrets = [connectionString, keyValue ?? ''];
  let running = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  const run = async () => {
    if (running || stopped) return;
    running = true;
    let succeeded = false;
    try {
      const metadata = await executeBackup(pool, { directory, key, retentionDays, secrets });
      succeeded = true;
      console.log(`Sauvegarde chiffrée et vérifiée : ${metadata.file}`);
    } catch (error) {
      console.error(`Échec de la sauvegarde : ${errorMessage(error, secrets)}`);
      if (once) process.exitCode = 1;
    } finally {
      running = false;
      if (!stopped && !once) timer = setTimeout(run, succeeded ? intervalHours * 3600000 : Math.min(intervalHours * 3600000, 300000));
    }
  };

  const shutdown = () => {
    stopped = true;
    if (timer) clearInterval(timer);
    void pool.end().then(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  await run();
  if (once) await pool.end();
};

const isMain = process.argv[1] ? resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (isMain) await main();
