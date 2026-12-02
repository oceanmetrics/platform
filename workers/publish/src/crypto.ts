// hashes, tokens and the address at rest. lifted from workers/alerts/src/crypto.ts: the address is AES-GCM, found by
// HMAC; every key is derived from the one secret PUBLISH_KEY (HKDF) ----

const te = new TextEncoder()
const td = new TextDecoder()

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const x of b) s += String.fromCharCode(x)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromB64(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

export const hex = (buf: ArrayBuffer | Uint8Array) =>
  [...(buf instanceof Uint8Array ? buf : new Uint8Array(buf))].map((x) => x.toString(16).padStart(2, '0')).join('')

/** random url-safe text of `n` bytes */
export const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)))

export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', te.encode(s)))
}

/** the sha2-256 multihash of a digest, hex: `1220` + the 32 bytes (the file extension's `file:checksum`) */
export const multihash = (sha256: ArrayBuffer | Uint8Array) => `1220${hex(sha256)}`

export interface Keys {
  aes: CryptoKey
  /** the address index */
  addr: CryptoKey
  /** client ips in the rate-limit counters */
  ip: CryptoKey
}

const cache = new Map<string, Promise<Keys>>()

/** the derived keys of a PUBLISH_KEY (base64 or base64url of at least 32 bytes); cached per isolate */
export function keys(secret: string | undefined): Promise<Keys> {
  if (!secret) throw new Error('PUBLISH_KEY is not set')
  let k = cache.get(secret)
  if (!k) {
    k = derive(secret)
    cache.set(secret, k)
  }
  return k
}

async function derive(secret: string): Promise<Keys> {
  const raw = fromB64(secret.trim())
  if (raw.length < 32) throw new Error('PUBLISH_KEY must be at least 32 bytes (openssl rand -base64 32)')
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey'])
  const params = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: te.encode('om-sdm-publish'), info: te.encode(info) })
  const hmac = (info: string) => crypto.subtle.deriveKey(params(info), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'])
  const [aes, addr, ip] = await Promise.all([
    crypto.subtle.deriveKey(params('aes-gcm v1'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    hmac('address v1'), hmac('ip v1'),
  ])
  return { aes, addr, ip }
}

/** an address as it is indexed and stored: trimmed, lower case */
export const normalise = (email: string) => email.trim().toLowerCase()

export async function hmacHex(key: CryptoKey, s: string): Promise<string> {
  return hex(await crypto.subtle.sign('HMAC', key, te.encode(s)))
}

/** HMAC-SHA256 of `message` with a raw text secret, hex (the Stripe signature scheme) */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, te.encode(message)))
}

/** `v1.<iv>.<ciphertext>`: AES-GCM with a random 96-bit iv, the address's hmac as additional data */
export async function encrypt(k: Keys, plain: string, aad: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, k.aes, te.encode(plain))
  return `v1.${b64url(iv)}.${b64url(ct)}`
}

/** the plaintext, or a throw for a wrong key, a wrong hmac or a changed ciphertext */
export async function decrypt(k: Keys, enc: string, aad: string): Promise<string> {
  const [v, iv, ct] = enc.split('.')
  if (v !== 'v1' || !iv || !ct) throw new Error('unknown ciphertext format')
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv), additionalData: te.encode(aad) }, k.aes, fromB64(ct))
  return td.decode(pt)
}

/** constant-time comparison of two strings */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
