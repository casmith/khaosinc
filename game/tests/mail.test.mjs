// server/mail.mjs against a fake SMTP server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sendSmtp, createMailer, buildMessage, addressOf } from '../server/mail.mjs';
import { fakeSmtp, parseMessage } from './fake-smtp.mjs';

const msg = { from: 'Khaos, Inc. <noreply@khaos.test>', to: 'vex@example.test', subject: 'Reset your password', text: 'Hi Vex,\n\n.a line starting with a dot\n..and two\n\nhttps://khaos.test/?reset=abc\n' };

test('plain session: commands in order, AUTH PLAIN, message arrives intact', async () => {
  const srv = await fakeSmtp({ auth: 'PLAIN LOGIN' });
  try {
    await sendSmtp({ host: '127.0.0.1', port: srv.port, secure: 'none', user: 'mailer', pass: 'p@ss', ...msg });
    const [m] = srv.messages;
    assert.deepEqual(srv.sessions[0].map((l) => l.split(' ')[0]), ['EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT']);
    assert.deepEqual(m.auth, { user: 'mailer', pass: 'p@ss', mech: 'PLAIN' });
    assert.equal(m.from, 'noreply@khaos.test');
    assert.equal(m.to, 'vex@example.test');
    assert.equal(m.subject, 'Reset your password');
    assert.equal(m.text, msg.text, 'body survives, including lines that start with dots');
    assert.equal(m.headers.from, 'Khaos, Inc. <noreply@khaos.test>');
    assert.match(m.headers['message-id'], /^<[0-9a-f]+@khaos\.test>$/);
    assert.ok(m.headers.date);
  } finally { await srv.close(); }
});

test('AUTH LOGIN when that is all the server offers; no AUTH without a user', async () => {
  const srv = await fakeSmtp({ auth: 'LOGIN' });
  try {
    await sendSmtp({ host: '127.0.0.1', port: srv.port, secure: 'none', user: 'u', pass: 'pw', ...msg });
    assert.deepEqual(srv.messages[0].auth, { user: 'u', pass: 'pw', mech: 'LOGIN' });
    await sendSmtp({ host: '127.0.0.1', port: srv.port, secure: 'none', ...msg });
    assert.equal(srv.messages[1].auth, null);
    assert.ok(!srv.sessions[1].some((l) => l.startsWith('AUTH')));
  } finally { await srv.close(); }
});

test('a rejected recipient, a refused STARTTLS and a silent server all fail cleanly', async () => {
  const rej = await fakeSmtp({ rejectRcpt: true });
  await assert.rejects(sendSmtp({ host: '127.0.0.1', port: rej.port, secure: 'none', ...msg }), /RCPT TO failed: 550/);
  await rej.close();
  const noTls = await fakeSmtp();
  await assert.rejects(sendSmtp({ host: '127.0.0.1', port: noTls.port, secure: 'starttls', ...msg }), /does not offer STARTTLS/);
  await noTls.close();
  const quiet = await fakeSmtp({ silent: true });
  await assert.rejects(sendSmtp({ host: '127.0.0.1', port: quiet.port, secure: 'none', timeout: 200, ...msg }), /timed out/);
  await quiet.close();
});

// A throwaway self-signed certificate for "localhost".
function makeCert() {
  try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { return null; }
  const dir = mkdtempSync(join(tmpdir(), 'kh-cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
    '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  const out = { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
  rmSync(dir, { recursive: true, force: true });
  return out;
}
const cert = makeCert();

test('STARTTLS and implicit TLS, with the certificate checked', { skip: !cert && 'openssl not available' }, async () => {
  const st = await fakeSmtp({ secure: 'starttls', ...cert });
  try {
    await sendSmtp({ host: 'localhost', port: st.port, secure: 'starttls', user: 'u', pass: 'pw', tlsOptions: { ca: cert.cert }, ...msg });
    assert.equal(st.messages[0].tls, true);
    assert.deepEqual(st.sessions[0].map((l) => l.split(' ')[0]), ['EHLO', 'STARTTLS', 'EHLO', 'AUTH', 'MAIL', 'RCPT', 'DATA', 'QUIT']);
    // an untrusted certificate is refused
    await assert.rejects(sendSmtp({ host: 'localhost', port: st.port, secure: 'starttls', ...msg }), /self.signed|certificate/i);
  } finally { await st.close(); }
  const imp = await fakeSmtp({ secure: 'tls', ...cert });
  try {
    await sendSmtp({ host: 'localhost', port: imp.port, secure: 'tls', tlsOptions: { ca: cert.cert }, ...msg });
    assert.equal(imp.messages[0].text, msg.text);
  } finally { await imp.close(); }
});

test('headers: non-ASCII is encoded, line breaks cannot inject headers', () => {
  const raw = buildMessage({ from: 'Kháos <a@b.test>', to: 'x@y.test\r\nBcc: evil@z.test', subject: 'Héllo\r\nBcc: evil@z.test', text: 'ünïcode' });
  const m = parseMessage(raw);
  assert.equal(m.subject, 'Héllo Bcc: evil@z.test');
  assert.ok(!('bcc' in m.headers));
  assert.match(m.headers.from, /^=\?UTF-8\?B\?.+\?= <a@b\.test>$/);
  assert.equal(m.text, 'ünïcode');
  assert.equal(addressOf('Name <who@where.test>'), 'who@where.test');
});

test('mailer: log mode writes the message to the log; SMTP failures return false', async () => {
  const lines = [];
  const logMailer = createMailer({}, (l) => lines.push(l));
  assert.equal(logMailer.mode, 'log');
  assert.equal(await logMailer.send(msg), true);
  assert.match(lines[0], /not sent.*Reset your password[\s\S]*\?reset=abc/);
  const half = createMailer({ SMTP_HOST: 'smtp.example.test' }, (l) => lines.push(l));
  assert.equal(half.mode, 'log', 'no MAIL_FROM yet (e.g. the secret is missing): log, don’t fail to send');
  assert.match(lines.at(-1), /MAIL_FROM is not/);
  const bad = createMailer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: '1', SMTP_SECURE: 'none', MAIL_FROM: 'k <k@k.test>' }, (l) => lines.push(l));
  assert.equal(bad.mode, 'smtp');
  assert.equal(await bad.send(msg), false);
  assert.match(lines.at(-1), /could not send/);
  assert.ok(!/reset=abc/.test(lines.at(-1)), 'a failure is logged without the link');
});
