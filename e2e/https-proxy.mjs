// HTTPS à frente do servidor de teste, só para o WebKit: como o Safari, aplica «upgrade-insecure-requests» e
// recusa cookies Secure em http://localhost. O certificado é autoassinado e criado em cada execução.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [, , port, target] = process.argv.map(Number);
const dir = mkdtempSync(path.join(tmpdir(), 'studentos-e2e-'));
const [key, cert] = [path.join(dir, 'key.pem'), path.join(dir, 'cert.pem')];
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '2',
    '-subj',
    '/CN=localhost',
    '-keyout',
    key,
    '-out',
    cert,
  ],
  { stdio: 'ignore' },
);
const tls = { key: readFileSync(key), cert: readFileSync(cert) };
rmSync(dir, { recursive: true });

createServer(tls, (req, res) => {
  const upstream = request({ port: target, path: req.url, method: req.method, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  upstream.on('error', () => res.writeHead(502).end());
  req.pipe(upstream);
}).listen(port);
