import {
  DEFAULT_STUN_IDS,
  STUN_PRESETS,
  STUN_SERVERS,
  normalizeStunUrls,
  resolveStunUrls
} from '../utils/stun-servers'

describe('stun server catalog', () => {
  it('has unique ids and urls', () => {
    const ids = STUN_SERVERS.map((server) => server.id)
    const urls = STUN_SERVERS.map((server) => server.url)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('collects both domestic and international servers', () => {
    expect(STUN_SERVERS.some((server) => server.region === 'cn')).toBe(true)
    expect(STUN_SERVERS.some((server) => server.region === 'global')).toBe(true)
  })

  it('uses valid stun urls', () => {
    for (const server of STUN_SERVERS) {
      expect(server.url).toMatch(/^stuns?:[^\s]+:\d+$/)
    }
  })

  it('defaults point at existing servers', () => {
    expect(DEFAULT_STUN_IDS.length).toBeGreaterThan(0)
    for (const id of DEFAULT_STUN_IDS) {
      expect(STUN_SERVERS.some((server) => server.id === id)).toBe(true)
    }
  })

  it('presets only contain known ids', () => {
    const known = new Set(STUN_SERVERS.map((server) => server.id))
    for (const preset of STUN_PRESETS) {
      expect(preset.ids.length).toBeGreaterThan(0)
      for (const id of preset.ids) expect(known.has(id)).toBe(true)
    }
    expect(STUN_PRESETS.find((preset) => preset.id === 'all')?.ids).toHaveLength(STUN_SERVERS.length)
  })
})

describe('normalizeStunUrls', () => {
  it('splits lines and commas, adds scheme and default port', () => {
    expect(normalizeStunUrls('stun:a.example.com:3478, b.example.com\nc.example.com:3479')).toEqual([
      'stun:a.example.com:3478',
      'stun:b.example.com:3478',
      'stun:c.example.com:3479'
    ])
  })

  it('supports stuns and url-like input', () => {
    expect(normalizeStunUrls('stuns://stun.example.com:5349')).toEqual([
      'stuns:stun.example.com:5349'
    ])
  })

  it('dedupes the same address', () => {
    expect(normalizeStunUrls('stun:a.com a.com:3478 stun:a.com:3478')).toEqual(['stun:a.com:3478'])
  })

  it('ignores unsupported schemes and junk', () => {
    expect(
      normalizeStunUrls('turn:turn.example.com:3478 https://stun.example.com:3478 foo/bar')
    ).toEqual([])
  })

  it('returns an empty list for blank input', () => {
    expect(normalizeStunUrls('  \n ')).toEqual([])
  })

  it('keeps ipv6 addresses', () => {
    expect(normalizeStunUrls('[2001:db8::1]')).toEqual(['stun:[2001:db8::1]:3478'])
    expect(normalizeStunUrls('[2001:db8::1]:3479')).toEqual(['stun:[2001:db8::1]:3479'])
  })
})

describe('resolveStunUrls', () => {
  it('merges selected catalog entries and custom input in order', () => {
    expect(resolveStunUrls(['miwifi', 'nope'], 'stun:custom.example.com')).toEqual([
      'stun:stun.miwifi.com:3478',
      'stun:custom.example.com:3478'
    ])
  })

  it('dedupes custom input against the catalog', () => {
    expect(resolveStunUrls(['cloudflare'], 'stun:stun.cloudflare.com:3478')).toEqual([
      'stun:stun.cloudflare.com:3478'
    ])
  })

  it('returns custom only when nothing is selected', () => {
    expect(resolveStunUrls([], 'custom.example.com:3479')).toEqual([
      'stun:custom.example.com:3479'
    ])
  })
})
