/**
 * 无服务器 P2P 信令编码
 *
 * 浏览器的 SDP + ICE 候选本身是几 KB 的文本，这里做三件事：
 * 1. 只保留数据通道必需的行（去掉音视频 / 冗余扩展）；
 * 2. 用浏览器原生 CompressionStream 做 gzip；
 * 3. Base64URL 编码，并加上可识别的版本前缀。
 *
 * 生成的口令可以直接放进 URL 的 hash、聊天消息或二维码。
 */

export const SIGNAL_VERSION = 1
export const SIGNAL_CODE_PREFIX = 'p2p1.'
export const SIGNAL_CODE_PREFIX_PATTERN = /^p2p1\./i

export type SignalKind = 'offer' | 'answer'

export interface SignalPayload {
  /** 协议版本 */
  v: number
  /** offer = 连接码，answer = 回执码 */
  k: SignalKind
  /** 精简后的 SDP（已包含全部 ICE 候选） */
  sdp: string
  /** 昵称，可选 */
  n?: string
  /**
   * 发起方使用的 STUN 地址（最多 10 个），可选。
   * 不含 TURN 账号密码；接收方可以复用这些节点收集自己的候选。
   */
  stun?: string[]
}

/** 连接码里最多附带多少个 STUN，避免口令过长、对方建连变慢 */
const MAX_SHARED_STUN = 10

function sanitizeStunList(input: readonly string[]): string[] {
  const urls: string[] = []
  for (const raw of input) {
    const url = raw.trim()
    if (!/^stuns?:[^\s]+$/i.test(url)) continue
    if (url.length > 200) continue
    if (urls.includes(url)) continue
    urls.push(url)
    if (urls.length >= MAX_SHARED_STUN) break
  }
  return urls
}

/** 数据通道 SDP 里真正需要的行，其余（音视频编解码、ssrc、extmap 等）一律丢掉 */
const SDP_KEEP_EXACT = new Set([
  'v=0',
  's=-',
  't=0 0',
  'a=end-of-candidates',
  'a=ice-lite'
])

const SDP_KEEP_PREFIXES = [
  'o=',
  'c=',
  'a=group:BUNDLE',
  'm=application',
  'a=mid:',
  'a=ice-ufrag:',
  'a=ice-pwd:',
  'a=fingerprint:',
  'a=setup:',
  'a=sctp-port:',
  'a=sctpmap:',
  'a=max-message-size:',
  'a=candidate:'
]

/**
 * ICE 候选尾部的 generation / ufrag / network-id / network-cost
 * 只影响本机的候选管理，握手时不需要，去掉可以再省几十个字符。
 */
function trimCandidate(line: string): string {
  return line
    .replace(/\s+generation\s+\d+/i, '')
    .replace(/\s+ufrag\s+\S+/i, '')
    .replace(/\s+network-id\s+\d+/i, '')
    .replace(/\s+network-cost\s+\d+/i, '')
}

/**
 * 去掉数据通道不需要的 SDP 行。
 * 如果精简后缺少关键字段（不同浏览器格式略有差异），自动回退到原始 SDP。
 */
export function slimSdp(rawSdp: string): string {
  if (!rawSdp) return ''
  const normalized = rawSdp.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const kept = lines
    .map((line) => line.trim())
    .filter((text) => {
      if (!text) return false
      if (SDP_KEEP_EXACT.has(text)) return true
      return SDP_KEEP_PREFIXES.some((prefix) => text.startsWith(prefix))
    })
    .map((text) => (text.startsWith('a=candidate:') ? trimCandidate(text) : text))

  const slim = kept.join('\r\n') + (kept.length ? '\r\n' : '')
  if (!isUsableSdp(slim)) {
    return normalized.replace(/\n/g, '\r\n')
  }
  return slim
}

/** 是否包含建立连接所需的最小字段 */
export function isUsableSdp(sdp: string): boolean {
  return (
    /(^|\n)m=application\s/.test(sdp) &&
    /(^|\n)a=ice-ufrag:\S+/.test(sdp) &&
    /(^|\n)a=ice-pwd:\S+/.test(sdp) &&
    /(^|\n)a=fingerprint:\S+/.test(sdp) &&
    /(^|\n)a=setup:\S+/.test(sdp)
  )
}

/** 各类 ICE 候选的数量，用来判断当前网络能否跨公网直连 */
export interface CandidateSummary {
  host: number
  srflx: number
  prflx: number
  relay: number
  /** 服务器反射 / 中继候选里出现的公网地址（去重） */
  publicAddresses: string[]
  /** srflx 候选的 address:port（去重） */
  srflxEndpoints: string[]
  /**
   * 同一个本地端口映射出多个公网端口时，才可能是对称 NAT。
   * 多个网卡 / 多个本地端口各自映射一次不算。
   */
  symmetric: boolean
}

/**
 * 解析 SDP 中的候选类型。
 * 只有 host 说明 STUN 没拿到公网映射，跨网络基本连不上。
 */
export function summarizeCandidates(sdp: string): CandidateSummary {
  const summary: CandidateSummary = {
    host: 0,
    srflx: 0,
    prflx: 0,
    relay: 0,
    publicAddresses: [],
    srflxEndpoints: [],
    symmetric: false
  }
  if (!sdp) return summary
  const srflxMappings = new Map<string, Set<string>>()
  for (const line of sdp.split(/\r?\n/)) {
    const text = line.trim()
    if (!text.startsWith('a=candidate:')) continue
    const parts = text.slice('a=candidate:'.length).split(/\s+/)
    const typeIndex = parts.indexOf('typ')
    if (typeIndex < 0) continue
    const type = parts[typeIndex + 1]
    if (type === 'host') summary.host += 1
    else if (type === 'srflx') summary.srflx += 1
    else if (type === 'prflx') summary.prflx += 1
    else if (type === 'relay') summary.relay += 1
    else continue

    if (type === 'srflx' || type === 'relay') {
      const address = parts[4]
      if (address && address !== '0.0.0.0' && !summary.publicAddresses.includes(address)) {
        summary.publicAddresses.push(address)
      }
      if (type === 'srflx') {
        const endpoint = `${address}:${parts[5] || ''}`
        if (address && address !== '0.0.0.0' && !summary.srflxEndpoints.includes(endpoint)) {
          summary.srflxEndpoints.push(endpoint)
        }
        const raddrIndex = parts.indexOf('raddr')
        const rportIndex = parts.indexOf('rport')
        const localAddress = raddrIndex > 0 ? parts[raddrIndex + 1] : ''
        const localPort = rportIndex > 0 ? parts[rportIndex + 1] : ''
        if (address && endpoint && localAddress && localPort && localAddress !== '0.0.0.0') {
          const local = `${localAddress}:${localPort}`
          const mappings = srflxMappings.get(local) ?? new Set<string>()
          mappings.add(endpoint)
          srflxMappings.set(local, mappings)
        }
      }
    }
  }
  summary.symmetric = Array.from(srflxMappings.values()).some((endpoints) => endpoints.size >= 2)
  return summary
}

/** 统计 SDP 中的 ICE 候选数量（用于界面提示） */
export function countIceCandidates(sdp: string): number {
  if (!sdp) return 0
  return (sdp.match(/(^|\r?\n)a=candidate:/g) || []).length
}

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const B64_LOOKUP: Record<string, number> = (() => {
  const map: Record<string, number> = {}
  for (let i = 0; i < B64_ALPHABET.length; i += 1) map[B64_ALPHABET[i]] = i
  // 兼容标准 Base64 字符
  map['+'] = 62
  map['/'] = 63
  return map
})()

/** Uint8Array -> Base64URL（无填充） */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0
    out += B64_ALPHABET[b0 >> 2]
    out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)]
    if (i + 1 < bytes.length) out += B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)]
    if (i + 2 < bytes.length) out += B64_ALPHABET[b2 & 0x3f]
  }
  return out
}

/** Base64URL / Base64 -> Uint8Array（容忍空白、填充符和标准 Base64 字符） */
export function base64UrlToBytes(input: string): Uint8Array {
  const cleaned = input.replace(/[\s=]/g, '')
  const bytes: number[] = []
  let buffer = 0
  let bits = 0

  for (const char of cleaned) {
    const value = B64_LOOKUP[char]
    if (value === undefined) {
      throw new Error('连接码包含无效字符，可能复制不完整')
    }
    buffer = (buffer << 6) | value
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }

  return new Uint8Array(bytes)
}

function utf8Encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

function isGzip(bytes: Uint8Array): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
}

async function collectStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value && value.length) {
        chunks.push(value)
        total += value.length
      }
    }
  } finally {
    reader.releaseLock()
  }

  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  return merged
}

/** 浏览器是否支持原生 gzip 压缩（不支持时退化为未压缩口令，功能仍可用） */
export function supportsSignalCompression(): boolean {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined'
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (!supportsSignalCompression()) return null
  try {
    const stream = new CompressionStream('gzip')
    const readPromise = collectStream(stream.readable)
    const writer = stream.writable.getWriter()
    await writer.write(input as unknown as BufferSource)
    await writer.close()
    return await readPromise
  } catch {
    return null
  }
}

async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  if (!supportsSignalCompression()) {
    throw new Error('当前浏览器不支持解压该连接码，请使用较新的 Chrome / Edge / Firefox / Safari')
  }
  const stream = new DecompressionStream('gzip')
  const readPromise = collectStream(stream.readable)
  const writer = stream.writable.getWriter()
  await writer.write(input as unknown as BufferSource)
  await writer.close()
  return await readPromise
}

/**
 * 把 SDP 打包成短口令。
 * 压缩失败或浏览器不支持时自动退回未压缩形式，解码端通过 gzip 魔数自动识别。
 */
export async function encodeSignal(payload: Omit<SignalPayload, 'v'>): Promise<string> {
  if (!payload.sdp) throw new Error('缺少 SDP 内容')
  const stun = payload.stun?.length ? sanitizeStunList(payload.stun) : []
  const body: SignalPayload = {
    v: SIGNAL_VERSION,
    k: payload.k,
    sdp: payload.sdp,
    ...(payload.n ? { n: payload.n } : {}),
    ...(stun.length ? { stun } : {})
  }
  const raw = utf8Encode(JSON.stringify(body))
  let packed: Uint8Array = raw
  if (raw.length > 256) {
    const compressed = await gzipBytes(raw)
    if (compressed && compressed.length < raw.length) packed = compressed
  }
  return SIGNAL_CODE_PREFIX + bytesToBase64Url(packed)
}

/** 解码短口令，校验版本与字段 */
export async function decodeSignal(code: string): Promise<SignalPayload> {
  const body = code.trim().replace(SIGNAL_CODE_PREFIX_PATTERN, '')
  if (!body) throw new Error('连接码为空')

  let bytes: Uint8Array
  try {
    bytes = base64UrlToBytes(body)
  } catch {
    throw new Error('连接码格式错误：可能复制不完整或混入了其他字符')
  }
  if (!bytes.length) throw new Error('连接码为空')

  let jsonBytes = bytes
  if (isGzip(bytes)) {
    try {
      jsonBytes = await gunzipBytes(bytes)
    } catch (error) {
      if (error instanceof Error && error.message.includes('不支持解压')) throw error
      throw new Error('连接码已损坏，请让对方重新生成')
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(utf8Decode(jsonBytes))
  } catch {
    throw new Error('连接码已损坏，请让对方重新生成')
  }

  if (!parsed || typeof parsed !== 'object') throw new Error('连接码内容无效')
  const data = parsed as Partial<SignalPayload>
  if (data.v !== SIGNAL_VERSION) {
    throw new Error('连接码版本不受支持，请双方使用同一版本的页面')
  }
  if (data.k !== 'offer' && data.k !== 'answer') throw new Error('连接码类型无效')
  if (typeof data.sdp !== 'string' || !data.sdp) throw new Error('连接码缺少 SDP 内容')
  if (data.sdp.length > 200_000) throw new Error('连接码内容异常')
  if (data.n !== undefined && typeof data.n !== 'string') throw new Error('连接码昵称异常')
  if (
    data.stun !== undefined &&
    (!Array.isArray(data.stun) || data.stun.some((item) => typeof item !== 'string'))
  ) {
    throw new Error('连接码 STUN 列表异常')
  }
  const stun = data.stun ? sanitizeStunList(data.stun) : []

  return {
    v: SIGNAL_VERSION,
    k: data.k,
    sdp: data.sdp,
    ...(data.n ? { n: data.n.slice(0, 40) } : {}),
    ...(stun.length ? { stun } : {})
  }
}

const PREFIXED_CODE_RE = /p2p1\.([A-Za-z0-9_-]+)/gi
const BARE_CODE_RE = /[A-Za-z0-9_-]{40,}/g
const LABELED_CODE_RE = /(?:^|[?&#\s"'“”‘’])(?:o|offer|answer|code|sdp)=([A-Za-z0-9_%.\-]+)/gi

function pickLongest(values: string[]): string {
  return values.reduce((longest, value) => (value.length > longest.length ? value : longest), '')
}

/**
 * 从任意文本里提取连接码。
 * 支持：纯口令、带空白的口令、完整链接、整段聊天记录、`#o=` / `?o=` 参数。
 */
export function extractSignalCode(input: string): string {
  if (!input) return ''
  const text = input.replace(/[\u200b-\u200d\ufeff\u00a0]/g, ' ').trim()
  if (!text) return ''

  const quoted = text.replace(/^[\s"'`“”‘’【】<>]+|[\s"'`“”‘’【】<>]+$/g, '')
  if (SIGNAL_CODE_PREFIX_PATTERN.test(quoted) && /^p2p1\.[A-Za-z0-9_-]+$/i.test(quoted)) {
    return SIGNAL_CODE_PREFIX + quoted.replace(SIGNAL_CODE_PREFIX_PATTERN, '')
  }

  // 前缀和正文之间被换行拆开（聊天工具自动折行时很常见）
  const noWhitespace = text.replace(/\s+/g, '')
  if (/^p2p1\.[A-Za-z0-9_-]+$/i.test(noWhitespace)) {
    return SIGNAL_CODE_PREFIX + noWhitespace.replace(SIGNAL_CODE_PREFIX_PATTERN, '')
  }

  const prefixed = Array.from(text.matchAll(PREFIXED_CODE_RE)).map(
    (match) => SIGNAL_CODE_PREFIX + match[1]
  )
  if (prefixed.length) return pickLongest(prefixed)

  const labeled = Array.from(text.matchAll(LABELED_CODE_RE)).map((match) => {
    let value = match[1]
    try {
      value = decodeURIComponent(value)
    } catch {
      // 保留原值
    }
    return value
  })
  const labeledPrefixed = labeled.filter((value) => SIGNAL_CODE_PREFIX_PATTERN.test(value))
  if (labeledPrefixed.length) return pickLongest(labeledPrefixed)
  const labeledBare = labeled.filter((value) => value.length >= 32)
  if (labeledBare.length) return pickLongest(labeledBare)

  // 用户可能把换行也一起复制进来了：仅当整段内容只由口令字符组成时才拼接
  const compact = text.replace(/\s+/g, '')
  if (compact.length >= 40 && /^[A-Za-z0-9_-]+$/.test(compact)) return compact

  const tokens = text.match(BARE_CODE_RE) || []
  return pickLongest(tokens)
}

/** 生成可直接发到微信 / QQ 的邀请链接（连接码放在 hash 里，不会发给服务器） */
export function buildInviteLink(code: string, baseUrl: string): string {
  const url = new URL(baseUrl)
  url.hash = `/p2p?o=${encodeURIComponent(code)}`
  return url.toString()
}
