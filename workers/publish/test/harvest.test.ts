// the harvest ping: a registered node asks to be read now; the ping waits in KV for the harvester, and a
// repository_dispatch (a mocked GitHub) wakes it when a dispatch token is set
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reset } from 'cloudflare:test'
import { NODES_URL, body, call, dumpKV, rig } from './helpers'

afterEach(async () => {
  vi.restoreAllMocks()
  await reset()
})

const pings = async () => Object.fromEntries(Object.entries(await dumpKV()).filter(([k]) => k.startsWith('ping:')).map(([k, v]) => [k, JSON.parse(v)]))

describe('POST /v1/harvest/<node>', () => {
  it('202 for a registered node: the ping is recorded with its time; no token is needed and no body', async () => {
    const r = rig()
    const res = await call(r, 'POST', '/v1/harvest/example-node')
    expect(res.status).toBe(202)
    expect(await body(res)).toEqual({ node: 'example-node', status: 'queued', at: '2026-12-02T09:00:00Z', dispatched: false })
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await pings()).toEqual({ 'ping:example-node': { node: 'example-node', at: '2026-12-02T09:00:00Z', count: 1 } })
    expect(r.net.dispatches).toEqual([])
  })

  it('404 unknown_node for an id that is not in the registry, or not an id at all; nothing is recorded', async () => {
    const r = rig()
    // (a path of dots is normalised away by the URL parser before it is a node at all: plain 404)
    expect((await call(r, 'POST', '/v1/harvest/..')).status).toBe(404)
    for (const node of ['nobody', 'Example-Node', 'a%2Fb', 'x'.repeat(80)]) {
      const res = await call(r, 'POST', `/v1/harvest/${node}`)
      expect(res.status, node).toBe(404)
      expect((await body(res)).error).toBe('unknown_node')
    }
    expect(await pings()).toEqual({})
    expect((await call(r, 'GET', '/v1/harvest/example-node')).status).toBe(405)
  })

  it('the registry is read from NODES_URL once and cached ten minutes; a stale copy serves when it cannot be read', async () => {
    const r = rig()
    await call(r, 'POST', '/v1/harvest/example-node', { ip: '192.0.2.1' })
    await call(r, 'POST', '/v1/harvest/example-node', { ip: '192.0.2.2' })
    expect(r.net.fetched.filter((u) => u === NODES_URL)).toHaveLength(1)
    // a node added to the registry is known after the cache ends
    r.net.nodes = [...(r.net.nodes as unknown[]), { id: 'second-node', url: 'https://example.org/second/catalog.json', kind: 'api' }]
    expect((await call(r, 'POST', '/v1/harvest/second-node', { ip: '192.0.2.3' })).status).toBe(404)
    r.clock.now = new Date('2026-12-02T09:10:01Z')
    expect((await call(r, 'POST', '/v1/harvest/second-node', { ip: '192.0.2.3' })).status).toBe(202)
    // the registry goes away: the last copy still answers
    r.net.nodesStatus = 500
    r.clock.now = new Date('2026-12-02T09:30:00Z')
    expect((await call(r, 'POST', '/v1/harvest/example-node', { ip: '192.0.2.4' })).status).toBe(202)
  })

  it('503 registry_unavailable when the registry has never been read', async () => {
    const r = rig()
    r.net.nodesStatus = 500
    const res = await call(r, 'POST', '/v1/harvest/example-node')
    expect(res.status).toBe(503)
    expect((await body(res)).error).toBe('registry_unavailable')
  })

  it('with GITHUB_DISPATCH_TOKEN and HARVEST_REPO it sends a repository_dispatch, at most one per node in five minutes; every ping is still counted', async () => {
    const r = rig({ GITHUB_DISPATCH_TOKEN: 'ghp_test_dummy', HARVEST_REPO: 'oceanmetrics/harvester' })
    const first = await body(await call(r, 'POST', '/v1/harvest/example-node', { ip: '192.0.2.1' }))
    expect(first.dispatched).toBe(true)
    expect(r.net.dispatches).toEqual([{ repo: '/repos/oceanmetrics/harvester/dispatches', auth: 'Bearer ghp_test_dummy', body: { event_type: 'harvest', client_payload: { node: 'example-node' } } }])
    const second = await call(r, 'POST', '/v1/harvest/example-node', { ip: '192.0.2.2' })
    expect(second.status).toBe(202)
    expect((await body(second)).dispatched).toBe(false)
    expect(r.net.dispatches).toHaveLength(1)
    expect((await pings())['ping:example-node'].count).toBe(2)
    r.clock.now = new Date('2026-12-02T09:05:00Z')
    expect((await body(await call(r, 'POST', '/v1/harvest/example-node', { ip: '192.0.2.3' }))).dispatched).toBe(true)
    expect(r.net.dispatches).toHaveLength(2)
  })

  it('20 pings per ip in ten minutes, then 429', async () => {
    const r = rig()
    for (let i = 0; i < 20; i++) expect((await call(r, 'POST', '/v1/harvest/example-node')).status).toBe(202)
    const over = await call(r, 'POST', '/v1/harvest/example-node')
    expect(over.status).toBe(429)
    expect(over.headers.get('retry-after')).toBeTruthy()
    expect(JSON.stringify(await dumpKV())).not.toContain('203.0.113.7')
  })
})

describe('GET /v1/harvest/pending', () => {
  it('lists the waiting pings for the holder of HARVEST_KEY and clears them', async () => {
    const r = rig({ HARVEST_KEY: 'harvest_key_dummy' })
    r.net.nodes = [{ id: 'example-node' }, { id: 'second-node' }]
    await call(r, 'POST', '/v1/harvest/second-node')
    r.clock.now = new Date('2026-12-02T09:01:00Z')
    await call(r, 'POST', '/v1/harvest/example-node')
    const res = await call(r, 'GET', '/v1/harvest/pending', { token: 'harvest_key_dummy' })
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ count: 2, pings: [
      { node: 'second-node', at: '2026-12-02T09:00:00Z', count: 1 },
      { node: 'example-node', at: '2026-12-02T09:01:00Z', count: 1 },
    ] })
    expect(await pings()).toEqual({})
    expect(await body(await call(r, 'GET', '/v1/harvest/pending', { token: 'harvest_key_dummy' }))).toEqual({ count: 0, pings: [] })
  })

  it('401 without the key or with another; 503 when HARVEST_KEY is not set; the pings stay', async () => {
    const r = rig({ HARVEST_KEY: 'harvest_key_dummy' })
    await call(r, 'POST', '/v1/harvest/example-node')
    expect((await call(r, 'GET', '/v1/harvest/pending')).status).toBe(401)
    const wrong = await call(r, 'GET', '/v1/harvest/pending', { token: 'harvest_key_wrong' })
    expect(wrong.status).toBe(401)
    expect((await body(wrong)).error).toBe('invalid_token')
    expect(Object.keys(await pings())).toEqual(['ping:example-node'])
    expect((await call(rig(), 'GET', '/v1/harvest/pending', { token: 'harvest_key_dummy' })).status).toBe(503)
  })
})
