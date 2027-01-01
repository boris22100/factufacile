import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createReminderScheduler } from '../server/reminder-scheduler';
import type { ReminderBatchResult } from '../server/reminder-service';
import type { SmtpConfig } from '../server/smtp';

const keys = ['REMINDER_SCHEDULER', 'REMINDER_INTERVAL_MINUTES', 'REMINDER_RETRY_MINUTES', 'SMTP_PASSWORD', 'SMTP_CREDENTIALS_KEY', 'DATABASE_URL'];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
const result: ReminderBatchResult = { disabled: false, eligible: 1, sent: 1, failed: 0, skipped: 0, alreadySent: 0 };
const runner = async () => result;
const config: SmtpConfig = { host: '127.0.0.1', port: 2525, secure: false, startTls: false, user: '', password: '', from: 'sender@example.test', fromName: 'FactuFacile', heloName: 'factufacile.local', timeoutMs: 15000 };

afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe('planification des relances', () => {
  it('reste désactivée par défaut sans charger la configuration', async () => {
    process.env.REMINDER_SCHEDULER = 'false';
    const scheduler = createReminderScheduler({} as Pool, async () => { throw new Error('Ne doit pas être appelé'); }, runner);
    expect(scheduler.getStatus()).toMatchObject({ enabled: false, running: false, lastError: null });
    await scheduler.runOnce();
    scheduler.stop();
  });

  it('masque une configuration dangereuse et permet une correction ultérieure', async () => {
    process.env.REMINDER_SCHEDULER = 'true';
    process.env.SMTP_PASSWORD = 'secret-de-test';
    let valid = false;
    const scheduler = createReminderScheduler({} as Pool, async () => {
      if (!valid) throw new Error('STARTTLS est requis pour secret-de-test');
      return { config, secrets: ['secret-de-test'] };
    }, runner);
    await scheduler.runOnce();
    expect(scheduler.getStatus().enabled).toBe(false);
    expect(scheduler.getStatus().lastError).toContain('STARTTLS est requis');
    expect(scheduler.getStatus().lastError).not.toContain('secret-de-test');
    valid = true;
    await scheduler.runOnce();
    expect(scheduler.getStatus()).toMatchObject({ enabled: true, lastError: null, lastResult: result });
    scheduler.stop();
  });

  it('recharge la configuration à chaque lot et respecte une désactivation interface', async () => {
    process.env.REMINDER_SCHEDULER = 'true';
    let current: SmtpConfig | null = config;
    const scheduler = createReminderScheduler({} as Pool, async () => ({ config: current, secrets: [] }), runner);
    await scheduler.runOnce();
    expect(scheduler.getStatus()).toMatchObject({ enabled: true, lastResult: result });
    current = null;
    await scheduler.runOnce();
    expect(scheduler.getStatus()).toMatchObject({ enabled: false, lastError: null, lastResult: { disabled: true } });
    current = config;
    await scheduler.runOnce();
    expect(scheduler.getStatus()).toMatchObject({ enabled: true, lastResult: result });
    scheduler.stop();
  });
});
