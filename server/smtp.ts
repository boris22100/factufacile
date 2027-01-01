import { randomUUID } from 'node:crypto';
import net, { type Socket } from 'node:net';
import tls from 'node:tls';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  startTls: boolean;
  user: string;
  password: string;
  from: string;
  fromName: string;
  heloName: string;
  timeoutMs: number;
}

export interface SmtpMessage {
  to: string;
  subject: string;
  text: string;
  messageId?: string;
  date?: Date;
}

interface SmtpResponse {
  code: number;
  lines: string[];
}

const loopbackHosts = ['127.0.0.1', 'localhost', '::1', '[::1]'];
const emailPattern = /^[^\s@<>]+@[^\s@<>]+$/;

const validateEmail = (value: string, label: string) => {
  if (value.length > 320 || !emailPattern.test(value)) throw new Error(`${label} doit être une adresse e-mail valide.`);
};

export const validateSmtpConfig = (config: SmtpConfig) => {
  if (!config.host || /\s/.test(config.host)) throw new Error('SMTP_HOST est invalide.');
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw new Error('SMTP_PORT est invalide.');
  if (!config.secure && !config.startTls && !loopbackHosts.includes(config.host)) throw new Error('STARTTLS est requis pour un serveur SMTP distant.');
  if (Boolean(config.user) !== Boolean(config.password)) throw new Error('SMTP_USER et SMTP_PASSWORD doivent être renseignés ensemble.');
  validateEmail(config.from, 'SMTP_FROM');
  if (/[\r\n]/.test(config.fromName) || /[\r\n\s]/.test(config.heloName)) throw new Error('Le nom SMTP ou HELO est invalide.');
  if (!Number.isFinite(config.timeoutMs) || config.timeoutMs < 1000 || config.timeoutMs > 60000) throw new Error('SMTP_TIMEOUT_MS doit être compris entre 1000 et 60000.');
};

export const smtpConfigFromEnv = (env: NodeJS.ProcessEnv = process.env): SmtpConfig => {
  const secure = env.SMTP_SECURE === 'true';
  const config: SmtpConfig = {
    host: (env.SMTP_HOST ?? '').trim(),
    port: Number(env.SMTP_PORT ?? (secure ? 465 : 587)),
    secure,
    startTls: !secure && env.SMTP_STARTTLS !== 'false',
    user: env.SMTP_USER ?? '',
    password: env.SMTP_PASSWORD ?? '',
    from: (env.SMTP_FROM ?? '').trim(),
    fromName: env.SMTP_FROM_NAME ?? 'FactuFacile',
    heloName: env.SMTP_HELO_NAME ?? 'factufacile.local',
    timeoutMs: Number(env.SMTP_TIMEOUT_MS ?? 15000),
  };
  validateSmtpConfig(config);
  return config;
};

class SocketReader {
  private buffer = '';
  private failure: Error | null = null;
  private waiters: { resolve: () => void; reject: (error: Error) => void }[] = [];

  constructor(private socket: Socket) {
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
  }

  private onData = (chunk: Buffer) => {
    this.buffer += chunk.toString('utf8');
    this.flush();
  };

  private onError = (error: Error) => {
    this.failure = error;
    this.flush();
  };

  private onClose = () => {
    if (!this.failure) this.failure = new Error('Connexion SMTP fermée.');
    this.flush();
  };

  private flush() {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) {
      if (this.failure) waiter.reject(this.failure);
      else waiter.resolve();
    }
  }

  async readLine() {
    while (true) {
      const end = this.buffer.indexOf('\r\n');
      if (end >= 0) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 2);
        return line;
      }
      if (this.failure) throw this.failure;
      await new Promise<void>((resolve, reject) => this.waiters.push({ resolve, reject }));
    }
  }

  async readResponse(): Promise<SmtpResponse> {
    const lines: string[] = [];
    while (true) {
      const line = await this.readLine();
      lines.push(line);
      if (!/^\d{3}-/.test(line)) break;
    }
    const code = Number(lines[lines.length - 1].slice(0, 3));
    if (!Number.isInteger(code)) throw new Error('Réponse SMTP invalide.');
    return { code, lines };
  }

  dispose() {
    this.socket.off('data', this.onData);
    this.socket.off('error', this.onError);
    this.socket.off('close', this.onClose);
  }
}

const waitForEvent = (socket: Socket, event: 'connect' | 'secureConnect') => new Promise<void>((resolve, reject) => {
  const cleanup = () => {
    socket.off(event, onEvent);
    socket.off('error', onError);
  };
  const onEvent = () => { cleanup(); resolve(); };
  const onError = (error: Error) => { cleanup(); reject(error); };
  socket.once(event, onEvent);
  socket.once('error', onError);
});

const writeAndRead = async (socket: Socket, reader: SocketReader, data: string, expected: number[]) => {
  socket.write(data, 'utf8');
  const response = await reader.readResponse();
  if (!expected.includes(response.code)) throw new Error(`Réponse SMTP ${response.code} : ${response.lines.join(' | ')}`);
  return response;
};

const command = (socket: Socket, reader: SocketReader, value: string, expected: number[]) => writeAndRead(socket, reader, `${value}\r\n`, expected);

const encodeHeader = (value: string) => `=?UTF-8?B?${Buffer.from(value.replace(/[\r\n]+/g, ' '), 'utf8').toString('base64')}?=`;

export const sendSmtpMail = async (config: SmtpConfig, message: SmtpMessage) => {
  validateSmtpConfig(config);
  validateEmail(message.to, 'Destinataire');
  if (message.subject.length > 500 || message.text.length > 1000000) throw new Error('Message SMTP trop volumineux.');
  const messageId = message.messageId ?? randomUUID();
  if (!/^[A-Za-z0-9.@-]+$/.test(messageId)) throw new Error('Message-ID SMTP invalide.');
  const date = message.date ?? new Date();
  if (Number.isNaN(date.getTime())) throw new Error('Date SMTP invalide.');

  let socket: Socket = config.secure
    ? tls.connect({ host: config.host, port: config.port, servername: config.host })
    : net.connect({ host: config.host, port: config.port });
  let reader = new SocketReader(socket);
  socket.setTimeout(config.timeoutMs, () => socket.destroy(new Error('Délai SMTP dépassé.')));
  let completed = false;
  try {
    await waitForEvent(socket, config.secure ? 'secureConnect' : 'connect');
    const greeting = await reader.readResponse();
    if (greeting.code !== 220) throw new Error(`Accueil SMTP ${greeting.code} : ${greeting.lines.join(' | ')}`);
    let ehlo = await command(socket, reader, `EHLO ${config.heloName}`, [250]);
    if (config.startTls && !config.secure) {
      const supportsStartTls = ehlo.lines.some((line) => line.slice(4).toUpperCase() === 'STARTTLS');
      if (!supportsStartTls) throw new Error('Le serveur SMTP n’annonce pas STARTTLS.');
      await command(socket, reader, 'STARTTLS', [220]);
      socket.setTimeout(0);
      const upgraded = tls.connect({ socket, servername: config.host });
      reader.dispose();
      socket = upgraded;
      reader = new SocketReader(socket);
      socket.setTimeout(config.timeoutMs, () => socket.destroy(new Error('Délai SMTP dépassé.')));
      await waitForEvent(socket, 'secureConnect');
      ehlo = await command(socket, reader, `EHLO ${config.heloName}`, [250]);
    }
    if (config.user) {
      const auth = ehlo.lines.map((line) => line.slice(4)).find((line) => line.toUpperCase().startsWith('AUTH '))?.toUpperCase() ?? '';
      if (/\bPLAIN\b/.test(auth)) {
        const token = Buffer.from(`\0${config.user}\0${config.password}`, 'utf8').toString('base64');
        await command(socket, reader, `AUTH PLAIN ${token}`, [235]);
      } else if (/\bLOGIN\b/.test(auth)) {
        await command(socket, reader, 'AUTH LOGIN', [334]);
        await command(socket, reader, Buffer.from(config.user, 'utf8').toString('base64'), [334]);
        await command(socket, reader, Buffer.from(config.password, 'utf8').toString('base64'), [235]);
      } else throw new Error('Le serveur SMTP n’annonce ni AUTH PLAIN ni AUTH LOGIN.');
    }
    await command(socket, reader, `MAIL FROM:<${config.from}>`, [250]);
    await command(socket, reader, `RCPT TO:<${message.to}>`, [250, 251]);
    await command(socket, reader, 'DATA', [354]);
    const domain = config.from.split('@')[1];
    const from = config.fromName ? `${encodeHeader(config.fromName)} <${config.from}>` : `<${config.from}>`;
    const headers = [
      `Message-ID: <${messageId}@${domain}>`,
      `Date: ${date.toUTCString()}`,
      `From: ${from}`,
      `To: <${message.to}>`,
      `Subject: ${encodeHeader(message.subject)}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
    ];
    const body = message.text.replace(/\r\n|\r|\n/g, '\r\n');
    const raw = `${headers.join('\r\n')}\r\n\r\n${body}\r\n`;
    const stuffed = raw.replace(/(^|\r\n)\./g, '$1..');
    await writeAndRead(socket, reader, `${stuffed}.\r\n`, [250]);
    await command(socket, reader, 'QUIT', [221]);
    completed = true;
    return messageId;
  } finally {
    reader.dispose();
    if (completed) socket.end();
    else socket.destroy();
  }
};
