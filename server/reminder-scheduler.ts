import type { Pool } from 'pg';
import { runReminderBatch, type ReminderBatchResult } from './reminder-service';
import { loadSmtpRuntimeConfig } from './smtp-settings';
import { sendSmtpMail, type SmtpConfig } from './smtp';

export interface ReminderStatus {
  enabled: boolean;
  running: boolean;
  lastRun: string | null;
  lastSuccess: string | null;
  lastError: string | null;
  lastResult: ReminderBatchResult | null;
}

interface LoadedSmtpConfig {
  config: SmtpConfig | null;
  secrets: string[];
}

type ConfigLoader = (pool: Pool) => Promise<LoadedSmtpConfig>;
type BatchRunner = typeof runReminderBatch;

const errorMessage = (error: unknown, secrets: string[]) => {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets.filter(Boolean)) message = message.split(secret).join('[masqué]');
  return message.slice(0, 500);
};

export const createReminderScheduler = (pool: Pool, loadConfig: ConfigLoader = loadSmtpRuntimeConfig, runBatch: BatchRunner = runReminderBatch) => {
  const requested = process.env.REMINDER_SCHEDULER === 'true';
  const status: ReminderStatus = { enabled: false, running: false, lastRun: null, lastSuccess: null, lastError: null, lastResult: null };
  let intervalMinutes = 60;
  let retryMinutes = 60;
  let scheduleValid = true;
  if (requested) {
    try {
      intervalMinutes = Number(process.env.REMINDER_INTERVAL_MINUTES ?? 60);
      retryMinutes = Number(process.env.REMINDER_RETRY_MINUTES ?? 60);
      if (!Number.isFinite(intervalMinutes) || intervalMinutes < 5 || intervalMinutes > 10080) throw new Error('REMINDER_INTERVAL_MINUTES doit être compris entre 5 et 10080.');
      if (!Number.isFinite(retryMinutes) || retryMinutes < 5 || retryMinutes > 10080) throw new Error('REMINDER_RETRY_MINUTES doit être compris entre 5 et 10080.');
    } catch (error) {
      scheduleValid = false;
      status.lastError = errorMessage(error, [process.env.DATABASE_URL ?? '']);
    }
  }
  let timer: NodeJS.Timeout | undefined;
  const runOnce = async () => {
    if (!requested || !scheduleValid || status.running) return;
    status.running = true;
    status.lastRun = new Date().toISOString();
    let secrets = [process.env.DATABASE_URL ?? '', process.env.SMTP_PASSWORD ?? '', process.env.SMTP_CREDENTIALS_KEY ?? ''];
    try {
      const loaded = await loadConfig(pool);
      secrets = loaded.secrets;
      if (!loaded.config) {
        status.enabled = false;
        status.lastError = null;
        status.lastResult = { disabled: true, eligible: 0, sent: 0, failed: 0, skipped: 0, alreadySent: 0 };
        status.lastSuccess = new Date().toISOString();
        return;
      }
      const config = loaded.config;
      status.enabled = true;
      const result = await runBatch(pool, { send: (message) => sendSmtpMail(config, message) }, { retryMinutes, secrets });
      status.lastResult = result;
      status.lastSuccess = new Date().toISOString();
      status.lastError = result.failed > 0 ? `${result.failed} envoi(s) en échec dans document_reminders.` : null;
    } catch (error) {
      status.enabled = false;
      status.lastError = errorMessage(error, secrets);
    } finally {
      status.running = false;
    }
  };
  const start = () => {
    if (!requested || !scheduleValid || timer) return;
    void runOnce();
    timer = setInterval(runOnce, intervalMinutes * 60000);
    timer.unref();
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = undefined;
  };
  const getStatus = (): ReminderStatus => ({ ...status, lastResult: status.lastResult ? { ...status.lastResult } : null });
  return { start, stop, runOnce, getStatus };
};
