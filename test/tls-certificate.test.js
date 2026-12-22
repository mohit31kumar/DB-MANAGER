'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const test = require('node:test');

test('Node extra CA trust verifies self-signed database certificates and hostnames', async (t) => {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'dbm-tls-'));
  t.after(() => fs.promises.rm(directory, { recursive: true, force: true }));
  const certificatePath = path.join(directory, 'server-cert.pem');
  const keyPath = path.join(directory, 'server-key.pem');

  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-sha256',
      '-nodes',
      '-days',
      '1',
      '-keyout',
      keyPath,
      '-out',
      certificatePath,
      '-subj',
      '/CN=db.example.test',
      '-addext',
      'subjectAltName=DNS:db.example.test'
    ],
    { stdio: 'ignore' }
  );

  const server = tls.createServer({
    cert: await fs.promises.readFile(certificatePath),
    key: await fs.promises.readFile(keyPath)
  });
  server.on('secureConnection', (socket) => socket.end());
  server.on('tlsClientError', () => {});
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(
    () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  );

  const helperPath = path.resolve(__dirname, '../security/database-tls-errors.js');
  const script = `
    const tls = require('node:tls');
    const { actionableDatabaseTlsError } = require(${JSON.stringify(helperPath)});
    const timeout = setTimeout(() => {
      process.stdout.write('TLS handshake timed out');
      process.exit(3);
    }, 3000);
    const socket = tls.connect({
      host: '127.0.0.1',
      port: Number(process.argv[1]),
      servername: process.argv[2],
      rejectUnauthorized: true
    }, () => {
      clearTimeout(timeout);
      process.stdout.write('connected');
      process.exit(0);
    });
    socket.on('error', (error) => {
      clearTimeout(timeout);
      process.stdout.write(actionableDatabaseTlsError(error).message);
      process.exit(1);
    });
  `;

  function connect(servername, trusted) {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    delete env.NODE_EXTRA_CA_CERTS;
    if (trusted) env.NODE_EXTRA_CA_CERTS = certificatePath;
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['-e', script, String(server.address().port), servername], {
        env
      });
      let stdout = '';
      let stderr = '';
      const timeout = setTimeout(() => child.kill(), 10_000);
      child.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
      child.once('error', reject);
      child.once('close', (status) => {
        clearTimeout(timeout);
        resolve({ status, stdout, stderr });
      });
    });
  }

  const trusted = await connect('db.example.test', true);
  assert.equal(trusted.status, 0, `${trusted.stderr}\n${trusted.stdout}\n${trusted.error}`);
  assert.match(trusted.stdout, /connected/);

  const untrusted = await connect('db.example.test', false);
  assert.notEqual(untrusted.status, 0);
  assert.match(untrusted.stdout, /TLS certificate is untrusted/i);
  assert.match(untrusted.stdout, /NODE_EXTRA_CA_CERTS/);

  const hostnameMismatch = await connect('wrong.example.test', true);
  assert.notEqual(hostnameMismatch.status, 0);
  assert.match(hostnameMismatch.stdout, /hostname does not match/i);
});
