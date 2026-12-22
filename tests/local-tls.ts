import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:https'
import { join } from 'node:path'

/** A short-lived certificate and a single-hop reverse proxy, strictly on this test's loopback socket. */
export function certificate(directory: string) {
  const key = join(directory, 'local.key')
  const cert = join(directory, 'local.crt')
  const fromGit = join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'usr', 'bin', 'openssl.exe')
  const openssl = process.platform === 'win32' && existsSync(fromGit) ? fromGit : 'openssl'
  execFileSync(
    openssl,
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-sha256',
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1',
      '-addext',
      'subjectAltName=IP:127.0.0.1,DNS:site.example.test',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore', windowsHide: true, timeout: 15000 },
  )
  return { key, cert }
}
export async function localTls(directory: string, upstream: () => number | undefined) {
  const { key, cert } = certificate(directory)
  const proxy = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const port = upstream()
    if (!port) {
      res.writeHead(503).end()
      return
    }
    const headers = {
      ...req.headers,
      'x-forwarded-for': '192.0.2.1',
      'x-forwarded-proto': 'https',
      connection: 'close',
    }
    const backend = request(
      { host: '127.0.0.1', port, path: req.url, method: req.method, agent: false, headers },
      (reply) => {
        // Connection handling belongs to one hop. Passing it on made browsers repeat the TLS handshake for every file.
        const received = { ...reply.headers }
        delete received.connection
        delete received['keep-alive']
        res.writeHead(reply.statusCode ?? 502, received)
        reply.pipe(res)
      },
    )
    backend.on('error', () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    req.pipe(backend)
  })
  await new Promise<void>((resolve, reject) => {
    proxy.once('error', reject)
    proxy.listen(0, '127.0.0.1', () => {
      proxy.off('error', reject)
      resolve()
    })
  })
  const address = proxy.address()
  if (!address || typeof address === 'string') throw new Error('No TLS listener.')
  const stop = () =>
    new Promise<void>((done) => {
      proxy.close(() => done())
      proxy.closeAllConnections()
    })
  return { origin: 'https://127.0.0.1:' + address.port, stop }
}
