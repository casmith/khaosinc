// A small SMTP server for tests: speaks enough of the protocol (EHLO, STARTTLS, AUTH PLAIN/LOGIN,
// MAIL, RCPT, DATA, QUIT) to receive what server/mail.mjs sends, and records it.
import net from 'node:net';
import tls from 'node:tls';

const decodeHeader = (v) => v.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_, b) => Buffer.from(b, 'base64').toString('utf8'));

export function parseMessage(raw) {
  const i = raw.indexOf('\r\n\r\n');
  const headers = {};
  for (const line of raw.slice(0, i).split('\r\n')) { const k = line.indexOf(':'); headers[line.slice(0, k).toLowerCase()] = line.slice(k + 1).trim(); }
  const body = raw.slice(i + 4);
  const text = /base64/i.test(headers['content-transfer-encoding'] || '') ? Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8') : body;
  return { headers, subject: decodeHeader(headers.subject || ''), text: text.replace(/\r\n/g, '\n') };
}

// secure: 'none' | 'starttls' | 'tls'; auth: the mechanisms to offer ('' for none).
export async function fakeSmtp({ secure = 'none', key, cert, auth = 'PLAIN LOGIN', rejectRcpt = false, silent = false } = {}) {
  const messages = [], sessions = [];
  const open = new Set();
  const handle = (plain) => {
    open.add(plain); plain.on('close', () => open.delete(plain));
    const log = []; sessions.push(log);
    let sock = plain, buf = '', mode = 'cmd', data = [], env = {}, creds = null, tlsUp = secure === 'tls';
    const say = (l) => sock.write(`${l}\r\n`);
    const onLine = (line) => {
      if (mode === 'data') {
        if (line === '.') {
          const raw = data.map((l) => (l.startsWith('..') ? l.slice(1) : l)).join('\r\n');
          messages.push({ ...env, auth: creds, tls: tlsUp, raw, ...parseMessage(raw) });
          data = []; mode = 'cmd'; say('250 queued');
        } else data.push(line);
        return;
      }
      log.push(line);
      if (mode === 'login-user') { creds = { user: Buffer.from(line, 'base64').toString() }; mode = 'login-pass'; return say('334 UGFzc3dvcmQ6'); }
      if (mode === 'login-pass') { creds.pass = Buffer.from(line, 'base64').toString(); creds.mech = 'LOGIN'; mode = 'cmd'; return say('235 ok'); }
      const verb = line.split(' ')[0].toUpperCase();
      if (verb === 'EHLO') {
        const ext = ['fake.test'];
        if (secure === 'starttls' && !tlsUp) ext.push('STARTTLS');
        if (auth) ext.push(`AUTH ${auth}`);
        ext.forEach((e, i) => say(`250${i === ext.length - 1 ? ' ' : '-'}${e}`));
      } else if (verb === 'STARTTLS') {
        say('220 go ahead');
        plain.removeAllListeners('data');
        sock = new tls.TLSSocket(plain, { isServer: true, key, cert });
        tlsUp = true;
        attach(sock);
      } else if (verb === 'AUTH') {
        const [, mech, arg] = line.split(' ');
        if (mech.toUpperCase() === 'PLAIN') { const [, user, pass] = Buffer.from(arg, 'base64').toString().split('\0'); creds = { user, pass, mech: 'PLAIN' }; say('235 ok'); }
        else { mode = 'login-user'; say('334 VXNlcm5hbWU6'); }
      } else if (verb === 'MAIL') { env = { from: /<(.*)>/.exec(line)[1] }; say('250 ok'); }
      else if (verb === 'RCPT') { if (rejectRcpt) say('550 no such user'); else { env.to = /<(.*)>/.exec(line)[1]; say('250 ok'); } }
      else if (verb === 'DATA') { mode = 'data'; say('354 go'); }
      else if (verb === 'QUIT') { say('221 bye'); sock.end(); }
      else say('502 unknown');
    };
    const attach = (s) => {
      s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); onLine(line); } });
      s.on('error', () => {});
    };
    attach(sock);
    if (!silent) say('220 fake ESMTP');
  };
  const server = secure === 'tls' ? tls.createServer({ key, cert }, handle) : net.createServer(handle);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    port: server.address().port, messages, sessions,
    // Resolves once `n` messages have arrived (mail goes out after the HTTP response).
    async waitFor(n, ms = 3000) {
      const end = Date.now() + ms;
      while (messages.length < n) { if (Date.now() > end) throw new Error(`expected ${n} emails, got ${messages.length}`); await new Promise((r) => setTimeout(r, 20)); }
      return messages[n - 1];
    },
    close: () => new Promise((ok) => { server.close(ok); for (const s of open) s.destroy(); }),
  };
}
