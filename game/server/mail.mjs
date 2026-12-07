// Outgoing email over SMTP, no dependencies (Node has no SMTP client of its own).
// Supports implicit TLS (port 465), STARTTLS (587) and plain (local testing), AUTH PLAIN/LOGIN.
// Without SMTP_HOST the mailer runs in "log" mode: messages, links included, go to the console.
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';

const clean = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
// "Name <addr@x>" -> "addr@x"
export const addressOf = (s) => { const m = /<([^<>]+)>/.exec(String(s)); return clean(m ? m[1] : s); };
// RFC 2047 for headers that aren't plain ASCII.
const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`);
const encodeFrom = (from) => {
  const m = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(from);
  return m && m[1] ? `${encodeHeader(m[1].replace(/^"|"$/g, ''))} <${m[2]}>` : from;
};

export function buildMessage({ from, to, subject, text, date = new Date() }) {
  const domain = addressOf(from).split('@')[1] || 'localhost';
  const body = Buffer.from(String(text).replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
  const headers = [
    `From: ${encodeFrom(clean(from))}`,
    `To: ${clean(to)}`,
    `Subject: ${encodeHeader(clean(subject))}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${body}`;
}

// Reads SMTP replies ("250-..." continuation lines, then "250 ...") from whatever socket is attached.
class Replies {
  constructor() { this.buf = ''; this.lines = []; this.queue = []; this.waiting = []; this.error = null; }
  attach(sock) {
    this.sock = sock;
    this.onData = (d) => this.feed(d.toString('utf8'));
    this.onError = (e) => this.fail(e);
    this.onClose = () => this.fail(new Error('SMTP connection closed'));
    sock.on('data', this.onData); sock.on('error', this.onError); sock.on('close', this.onClose);
  }
  detach() {
    this.sock.off('data', this.onData); this.sock.off('error', this.onError); this.sock.off('close', this.onClose);
  }
  feed(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      this.lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = { code: +line.slice(0, 3), lines: this.lines.map((l) => l.slice(4)) };
        this.lines = [];
        const w = this.waiting.shift();
        if (w) w.ok(reply); else this.queue.push(reply);
      }
    }
  }
  fail(e) { this.error ||= e; for (const w of this.waiting.splice(0)) w.fail(this.error); }
  next() {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.error) return Promise.reject(this.error);
    return new Promise((ok, fail) => this.waiting.push({ ok, fail }));
  }
}

export async function sendSmtp({ host, port, secure = 'starttls', user, pass, from, to, subject, text, timeout = 15000, tlsOptions = {} }) {
  const r = new Replies();
  let sock = secure === 'tls'
    ? tls.connect({ host, port, servername: host, ...tlsOptions })
    : net.connect({ host, port });
  sock.setTimeout(timeout, () => sock.destroy(new Error('SMTP timed out')));
  r.attach(sock);
  const write = (line) => sock.write(`${line}\r\n`);
  const expect = async (codes, what) => {
    const rep = await r.next();
    if (!codes.includes(rep.code)) throw new Error(`SMTP ${what} failed: ${rep.code} ${rep.lines.join(' ')}`);
    return rep;
  };
  const cmd = (line, codes, what = line.split(' ')[0]) => { write(line); return expect(codes, what); };
  const me = hostname() || 'localhost';
  try {
    await expect([220], 'greeting');
    let ext = await cmd(`EHLO ${me}`, [250], 'EHLO');
    if (secure === 'starttls') {
      if (!ext.lines.some((l) => /^STARTTLS\b/i.test(l))) throw new Error('SMTP server does not offer STARTTLS');
      await cmd('STARTTLS', [220]);
      r.detach();
      sock.setTimeout(0);
      sock = tls.connect({ socket: sock, servername: host, ...tlsOptions });
      await new Promise((ok, fail) => { sock.once('secureConnect', ok); sock.once('error', fail); });
      sock.setTimeout(timeout, () => sock.destroy(new Error('SMTP timed out')));
      r.attach(sock);
      ext = await cmd(`EHLO ${me}`, [250], 'EHLO');
    }
    if (user) {
      const auth = ext.lines.find((l) => /^AUTH\b/i.test(l)) || '';
      if (/\bPLAIN\b/i.test(auth) || !/\bLOGIN\b/i.test(auth)) {
        await cmd(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass ?? ''}`).toString('base64')}`, [235], 'AUTH');
      } else {
        await cmd('AUTH LOGIN', [334], 'AUTH');
        await cmd(Buffer.from(user).toString('base64'), [334], 'AUTH');
        await cmd(Buffer.from(pass ?? '').toString('base64'), [235], 'AUTH');
      }
    }
    await cmd(`MAIL FROM:<${addressOf(from)}>`, [250], 'MAIL FROM');
    await cmd(`RCPT TO:<${addressOf(to)}>`, [250, 251], 'RCPT TO');
    await cmd('DATA', [354]);
    // Dot-stuffing: a line starting with "." gets another one.
    const msg = buildMessage({ from, to, subject, text }).replace(/^\./gm, '..');
    sock.write(`${msg}\r\n.\r\n`);
    await expect([250], 'message');
    write('QUIT');
    await r.next().catch(() => {});
  } finally {
    sock.destroy();
  }
}

// env: SMTP_HOST, SMTP_PORT, SMTP_SECURE (starttls | tls | none), SMTP_USER, SMTP_PASS, MAIL_FROM
// Sending needs both SMTP_HOST and MAIL_FROM (a provider rejects a made-up sender); with only one
// of them, e.g. while the credentials secret is still missing, emails are logged instead.
export function createMailer(env = process.env, log = console.log) {
  const host = env.SMTP_HOST || '';
  const secure = ['starttls', 'tls', 'none'].includes(env.SMTP_SECURE) ? env.SMTP_SECURE : 'starttls';
  const port = +(env.SMTP_PORT || (secure === 'tls' ? 465 : secure === 'none' ? 25 : 587));
  const from = env.MAIL_FROM || 'Khaos, Inc. <noreply@localhost>';
  const mode = host && env.MAIL_FROM ? 'smtp' : 'log';
  if (host && !env.MAIL_FROM) log('warning: SMTP_HOST is set but MAIL_FROM is not, so account emails are written to the log instead of sent');
  return {
    mode,
    // Never throws: failures are logged (without the message, which may hold a link).
    async send({ to, subject, text }) {
      if (mode === 'log') { log(`[mail] (email not set up, not sent) to ${to}: ${subject}\n${text}`); return true; }
      try {
        await sendSmtp({ host, port, secure, user: env.SMTP_USER, pass: env.SMTP_PASS, from, to, subject, text });
        log(`[mail] sent "${subject}"`);
        return true;
      } catch (e) {
        log(`[mail] could not send "${subject}": ${e.message}`);
        return false;
      }
    },
  };
}
