import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createReminderScheduler } from '../server/reminder-scheduler';

const keys = ['REMINDER_SCHEDULER', 'REMINDER_INTERVAL_MINUTES', 'REMINDER_RETRY_MINUTES', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_STARTTLS', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM', 'SMTP_FROM_NAME', 'SMTP_HELO_NAME', 'SMTP_TIMEOUT_MS', 'DATABASE_URL'];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of keys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe('planification des relances', () => {
  it('reste désactivée par défaut sans toucher à la base', async () => {
    process.env.REMINDER_SCHEDULER = 'false';
    const scheduler = createReminderScheduler({} as Pool);
    expect(scheduler.getStatus()).toMatchObject({ enabled: false, running: false, lastError: null });
    await scheduler.runOnce();
    scheduler.stop();
  });

  it('signale une configuration dangereuse sans interrompre le démarrage', () => {
    process.env.REMINDER_SCHEDULER = 'true';
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_STARTTLS = 'false';
    process.env.SMTP_FROM = 'sender@example.test';
    process.env.SMTP_PASSWORD = 'secret-de-test';
    const scheduler = createReminderScheduler({} as Pool);
    expect(scheduler.getStatus().enabled).toBe(false);
    expect(scheduler.getStatus().lastError).toContain('STARTTLS est requis');
    expect(scheduler.getStatus().lastError).not.toContain('secret-de-test');
    scheduler.stop();
  });

  it('accepte une configuration loopback explicite sans ouvrir de connexion avant start', () => {
    process.env.REMINDER_SCHEDULER = 'true';
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = '2525';
    process.env.SMTP_STARTTLS = 'false';
    process.env.SMTP_FROM = 'sender@example.test';
    process.env.REMINDER_INTERVAL_MINUTES = '5';
    const scheduler = createReminderScheduler({} as Pool);
    expect(scheduler.getStatus()).toMatchObject({ enabled: true, running: false, lastError: null });
    scheduler.stop();
  });
});
