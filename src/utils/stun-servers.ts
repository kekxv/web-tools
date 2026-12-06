/**
 * 公开 STUN 服务器清单。
 *
 * STUN 只负责让双方发现自己的公网映射，不转发任何数据。
 * 不同运营商 / 地区能连通的节点不一样，所以这里同时收录国内与国际节点，
 * 并允许用户手动补充自己的 STUN。
 */

export type StunRegion = 'cn' | 'global'

export interface StunServer {
  id: string
  label: string
  region: StunRegion
  url: string
}

export const STUN_SERVERS: StunServer[] = [
  // 国内公共节点
  { id: 'miwifi', label: '小米', region: 'cn', url: 'stun:stun.miwifi.com:3478' },
  { id: 'qq', label: '腾讯 QQ', region: 'cn', url: 'stun:stun.qq.com:3478' },
  { id: 'bilibili', label: '哔哩哔哩', region: 'cn', url: 'stun:stun.chat.bilibili.com:3478' },
  { id: 'hitv', label: '芒果 TV', region: 'cn', url: 'stun:stun.hitv.com:3478' },
  { id: 'cdnbye', label: 'CDNBye', region: 'cn', url: 'stun:stun.cdnbye.com:3478' },

  // 国际公共节点
  { id: 'cloudflare', label: 'Cloudflare', region: 'global', url: 'stun:stun.cloudflare.com:3478' },
  { id: 'nextcloud', label: 'Nextcloud', region: 'global', url: 'stun:stun.nextcloud.com:443' },
  { id: 'google', label: 'Google', region: 'global', url: 'stun:stun.l.google.com:19302' },
  { id: 'twilio', label: 'Twilio', region: 'global', url: 'stun:global.stun.twilio.com:3478' },
  { id: 'voipbuster', label: 'VoIPBuster', region: 'global', url: 'stun:stun.voipbuster.com:3478' },
  { id: 'freeswitch', label: 'FreeSWITCH', region: 'global', url: 'stun:stun.freeswitch.org:3478' },
  { id: 'sipnet', label: 'Sipnet', region: 'global', url: 'stun:stun.sipnet.net:3478' },
  { id: 'voipzoom', label: 'VoIPZoom', region: 'global', url: 'stun:stun.voipzoom.com:3478' },
  { id: 'bcs2005', label: 'BCS2005', region: 'global', url: 'stun:stun.bcs2005.net:3478' }
]

/** 默认勾选：国内优先，国际兜底 */
export const DEFAULT_STUN_IDS: string[] = [
  'miwifi',
  'qq',
  'bilibili',
  'hitv',
  'cloudflare',
  'nextcloud',
  'google'
]

export interface StunPreset {
  id: 'cn' | 'global' | 'all' | 'default'
  label: string
  ids: string[]
}

export type StunPresetId = StunPreset['id']

export const STUN_PRESETS: StunPreset[] = [
  {
    id: 'cn',
    label: '仅国内',
    ids: STUN_SERVERS.filter((server) => server.region === 'cn').map((server) => server.id)
  },
  {
    id: 'global',
    label: '仅国际',
    ids: STUN_SERVERS.filter((server) => server.region === 'global').map((server) => server.id)
  },
  { id: 'all', label: '全选', ids: STUN_SERVERS.map((server) => server.id) },
  { id: 'default', label: '恢复默认', ids: [...DEFAULT_STUN_IDS] }
]

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values))
}

/**
 * 解析手动填写的 STUN。
 * 支持每行一个、逗号 / 分号分隔，允许省略 stun: 前缀和端口：
 *   stun.example.com            -> stun:stun.example.com:3478
 *   stuns://stun.example.com:5349 -> stuns:stun.example.com:5349
 * 无法识别的协议（turn:/http://）直接忽略。
 */
export function normalizeStunUrls(input: string): string[] {
  if (!input) return []
  const urls: string[] = []
  for (const raw of input.split(/[\s,;，；]+/)) {
    const token = raw.trim()
    if (!token) continue

    const scheme = token.match(/^(stuns?):(.*)$/i)
    let prefix = 'stun'
    let rest: string
    if (scheme) {
      prefix = scheme[1].toLowerCase()
      rest = scheme[2].trim()
      // stuns://host:5349 这种写法
      rest = rest.replace(/^\/+/, '')
    } else {
      if (/^(turn|turns|https?|wss?):/i.test(token) || token.includes('://') || token.includes('/')) {
        continue
      }
      rest = token
    }
    if (!rest) continue

    // 没写端口时补默认 3478
    if (!/:\d+(\?.*)?$/.test(rest) && !rest.includes('?')) {
      rest = `${rest}:3478`
    }
    const url = `${prefix}:${rest}`
    if (!urls.includes(url)) urls.push(url)
  }
  return urls
}

/** 把勾选的公开节点与手动填写的节点合并、去重 */
export function resolveStunUrls(selectedIds: Iterable<string>, customInput = ''): string[] {
  const selected = new Set(selectedIds)
  const fromCatalog = STUN_SERVERS.filter((server) => selected.has(server.id)).map(
    (server) => server.url
  )
  return dedupe([...fromCatalog, ...normalizeStunUrls(customInput)])
}
