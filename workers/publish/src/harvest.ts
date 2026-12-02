// the harvest ping: POST /v1/harvest/<node> asks the community harvester to read a registered node now. the ping is
// kept in KV until the harvester collects it (GET /v1/harvest/pending, a scheduled GitHub Action), and, when a
// dispatch token is set, a repository_dispatch wakes the harvester's workflow at once ----
import { hmacHex, keys, sameText, sha256Hex } from './crypto.js'
import { DEFAULTS, TTL } from './env.js'
import type { Deps, Env, Ping } from './env.js'
import { clientIp, HttpError, isoNow, json, meter, overLimit, rateLimited } from './http.js'

const NODE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
export const GITHUB_API = 'https://api.github.com'

interface Registry { at: number; ids: string[] }

/** the ids of the registered nodes: NODES_URL (`[{ id, title, url, kind, ... }]`), cached 10 minutes; a stale copy serves when the registry cannot be read */
export async function nodeIds(env: Env, deps: Deps): Promise<string[]> {
  const cached = (await env.PUBLISH.get('nodes', 'json')) as Registry | null
  const now = deps.now().getTime()
  if (cached && now - cached.at < TTL.nodes * 1000) return cached.ids
  try {
    const res = await deps.fetch(env.NODES_URL || DEFAULTS.NODES_URL, { headers: { accept: 'application/json' } })
    if (!res.ok) throw new Error(`registry ${res.status}`)
    const doc = (await res.json()) as unknown
    const list = Array.isArray(doc) ? doc : Array.isArray((doc as { nodes?: unknown })?.nodes) ? (doc as { nodes: unknown[] }).nodes : null
    if (!list) throw new Error('registry is not a list')
    const ids = list.map((n) => (n as { id?: unknown })?.id).filter((id): id is string => typeof id === 'string' && NODE.test(id))
    await env.PUBLISH.put('nodes', JSON.stringify({ at: now, ids } satisfies Registry))
    return ids
  } catch {
    if (cached) return cached.ids
    throw new HttpError(503, 'registry_unavailable', 'the node registry cannot be read; try again later')
  }
}

/** POST /v1/harvest/<node> -> 202 */
export async function harvestPing(req: Request, env: Env, deps: Deps, node: string): Promise<Response> {
  if (!NODE.test(node)) throw new HttpError(404, 'unknown_node', 'no such node in the registry')
  const ip = clientIp(req)
  const who = env.PUBLISH_KEY ? (await hmacHex((await keys(env.PUBLISH_KEY)).ip, ip)).slice(0, 16) : (await sha256Hex(`om-publish ip ${ip}`)).slice(0, 16)
  const wait = await overLimit(env, deps, 'harvest_ip', who)
  if (wait) throw rateLimited(wait)
  if (!(await nodeIds(env, deps)).includes(node)) {
    meter(env, { action: 'harvest', outcome: 'unknown_node', status: 404 })
    throw new HttpError(404, 'unknown_node', 'no such node in the registry')
  }
  const prev = (await env.PUBLISH.get(`ping:${node}`, 'json')) as Ping | null
  const at = isoNow(deps)
  await env.PUBLISH.put(`ping:${node}`, JSON.stringify({ node, at, count: (prev?.count ?? 0) + 1 } satisfies Ping))
  // the dispatch is the costly half: at most one per node in five minutes; the ping itself is always kept
  let dispatched = false
  if (env.GITHUB_DISPATCH_TOKEN && env.HARVEST_REPO && !(await overLimit(env, deps, 'harvest', node))) dispatched = await dispatch(env, deps, node)
  meter(env, { action: 'harvest', outcome: dispatched ? 'dispatched' : 'queued', status: 202, item: node })
  return json({ node, status: 'queued', at, dispatched }, 202)
}

async function dispatch(env: Env, deps: Deps, node: string): Promise<boolean> {
  try {
    const res = await deps.fetch(`${GITHUB_API}/repos/${env.HARVEST_REPO}/dispatches`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`, accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28', 'user-agent': 'om-publish', 'content-type': 'application/json',
      },
      body: JSON.stringify({ event_type: 'harvest', client_payload: { node } }),
    })
    return res.status === 204 || res.ok
  } catch {
    return false
  }
}

/** GET /v1/harvest/pending: the pings waiting, for the holder of HARVEST_KEY; answering clears them */
export async function harvestPending(req: Request, env: Env, deps: Deps): Promise<Response> {
  if (!env.HARVEST_KEY) throw new HttpError(503, 'not_configured', 'HARVEST_KEY is not set')
  const m = /^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') ?? '')
  if (!m) throw new HttpError(401, 'missing_token', 'send the harvest key as `Authorization: Bearer <key>`')
  if (!sameText(await sha256Hex(m[1]), await sha256Hex(env.HARVEST_KEY))) throw new HttpError(401, 'invalid_token', 'not the harvest key')
  const pings: Ping[] = []
  let cursor: string | undefined
  do {
    const page = await env.PUBLISH.list({ prefix: 'ping:', cursor })
    for (const k of page.keys) {
      const p = (await env.PUBLISH.get(k.name, 'json')) as Ping | null
      if (p) pings.push(p)
      await env.PUBLISH.delete(k.name)
    }
    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)
  pings.sort((a, b) => a.at.localeCompare(b.at))
  meter(env, { action: 'harvest_pending', outcome: 'ok', status: 200, bytes: pings.length })
  return json({ count: pings.length, pings })
}
