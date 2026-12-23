import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request as httpRequest } from 'node:http'
import { createWebHost, type WebHost, type WebHostOptions } from '../src/app.ts'

export const PASSWORD = 'correct horse battery staple'
export const KEY = `sk-${'a'.repeat(24)}`

export function makeFixtureSpa(root: string): string {
  const spa = join(root, 'spa')
  mkdirSync(join(spa, '_nuxt'), { recursive: true })
  writeFileSync(join(spa, '200.html'), [
    '<!doctype html><html><head><title>BiliMind</title>',
    '<script>window.__NUXT__.config={"public":{"apiBase":"/api"}}</script>',
    '</head><body><div id="__nuxt"></div><script type="module" src="/_nuxt/app.js"></script></body></html>',
  ].join(''))
  writeFileSync(join(spa, '_nuxt', 'app.js'), 'console.log("bilimind")\n')
  return spa
}

export interface Running {
  host: WebHost
  dir: string
  dataDir: string
  spaDir: string
  base: string
  close(): Promise<void>
  cleanup(): Promise<void>
}

export async function startHost(overrides: Partial<WebHostOptions> & { dir?: string } = {}): Promise<Running> {
  const { dir: given, ...rest } = overrides
  const dir = given ?? mkdtempSync(join(tmpdir(), 'bm-web-'))
  const dataDir = join(dir, 'data')
  const spaDir = existsSync(join(dir, 'spa', '200.html')) ? join(dir, 'spa') : makeFixtureSpa(dir)
  const host = createWebHost({
    dataDir,
    spaDir,
    host: '127.0.0.1',
    port: 0,
    userName: 'Ada',
    password: PASSWORD,
    seedStarter: false,
    version: '1.1.0',
    accessLog: false,
    warn: () => undefined,
    ...rest,
  })
  await host.listen()
  return {
    host,
    dir,
    dataDir,
    spaDir,
    base: host.url,
    close: () => host.close(),
    cleanup: async () => { await host.close(); rmSync(dir, { recursive: true, force: true }) },
  }
}

export interface ApiResult {
  status: number
  headers: Headers
  text: string
  json: any
}

export async function call(base: string, method: string, path: string, options: { token?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  let body: BodyInit | undefined
  if (options.body instanceof FormData || options.body instanceof Uint8Array || typeof options.body === 'string') body = options.body as BodyInit
  else if (options.body !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(options.body) }
  const response = await fetch(`${base}${path}`, { method, headers, body })
  const text = await response.text()
  let json: any = null
  try { json = text ? JSON.parse(text) : null } catch { /* file bytes or empty */ }
  return { status: response.status, headers: response.headers, text, json }
}

export async function login(base: string, password = PASSWORD): Promise<string> {
  const res = await call(base, 'POST', '/api/auth/login', { body: { password } })
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.text}`)
  return res.json.token as string
}

export function parseEvents(text: string): { event: string; data: any }[] {
  return text.split('\n\n').filter((block) => block.trim()).map((block) => ({
    event: block.match(/^event: (.*)$/m)?.[1] ?? '',
    data: JSON.parse(block.match(/^data: (.*)$/m)?.[1] ?? 'null'),
  }))
}

/** A raw request, for paths the WHATWG URL parser would normalise before sending. */
export function rawGet(base: string, path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  const url = new URL(base)
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: url.hostname, port: url.port, path, method: 'GET', headers }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end()
  })
}

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake png body for the upload test')])
