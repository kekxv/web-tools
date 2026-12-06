/**
 * P2P 数据通道传输协议与纯逻辑工具
 *
 * 设计要点：
 * - 文本消息承载控制指令与聊天内容；
 * - 文件切片只发 ArrayBuffer，按序到达，接收端按当前文件的偏移量顺序拼接；
 * - 发送前检查 bufferedAmount，超过高水位就暂停读取文件，避免浏览器内存爆掉。
 */

export const CHUNK_MIN = 16 * 1024
export const CHUNK_MAX = 32 * 1024
export const SEND_BUFFER_HIGH_WATER = 2 * 1024 * 1024
export const SEND_BUFFER_LOW_WATER = 512 * 1024
export const DRAIN_TIMEOUT_MS = 60_000
export const MAX_CHAT_TEXT = 20_000

export type TransferMode = 'memory' | 'stream'

export type ControlMessage =
  | { k: 'hello'; name: string }
  | { k: 'chat'; id: string; text: string; ts: number }
  | { k: 'ping'; ts: number }
  | { k: 'pong'; ts: number }
  | { k: 'file-meta'; id: string; name: string; size: number; mime: string; ts: number }
  | { k: 'file-accept'; id: string; mode: TransferMode }
  | { k: 'file-reject'; id: string; reason?: string }
  | { k: 'file-end'; id: string }
  | { k: 'file-cancel'; id: string }
  | { k: 'file-error'; id: string; message: string }
  | { k: 'bye' }

const CONTROL_KINDS = new Set([
  'hello',
  'chat',
  'ping',
  'pong',
  'file-meta',
  'file-accept',
  'file-reject',
  'file-end',
  'file-cancel',
  'file-error',
  'bye'
])

function isNonEmptyString(value: unknown, max = 4096): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 120
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** 校验并规范化控制消息，任何异常输入都返回 null，避免恶意/损坏消息影响界面 */
export function validateControl(value: unknown): ControlMessage | null {
  if (!value || typeof value !== 'object') return null
  const data = value as Record<string, unknown>
  if (typeof data.k !== 'string' || !CONTROL_KINDS.has(data.k)) return null

  switch (data.k) {
    case 'hello':
      return { k: 'hello', name: typeof data.name === 'string' ? data.name.slice(0, 40) : '对方' }
    case 'chat': {
      if (!isId(data.id) || !isNonEmptyString(data.text, MAX_CHAT_TEXT) || !isTimestamp(data.ts)) {
        return null
      }
      return { k: 'chat', id: data.id, text: data.text, ts: data.ts }
    }
    case 'ping':
    case 'pong':
      return isTimestamp(data.ts) ? { k: data.k, ts: data.ts } : null
    case 'file-meta': {
      if (
        !isId(data.id) ||
        !isNonEmptyString(data.name, 512) ||
        typeof data.size !== 'number' ||
        !Number.isFinite(data.size) ||
        data.size < 0 ||
        typeof data.mime !== 'string'
      ) {
        return null
      }
      return {
        k: 'file-meta',
        id: data.id,
        name: data.name,
        size: Math.floor(data.size),
        mime: data.mime.slice(0, 160),
        ts: isTimestamp(data.ts) ? data.ts : Date.now()
      }
    }
    case 'file-accept':
      if (!isId(data.id) || (data.mode !== 'memory' && data.mode !== 'stream')) return null
      return { k: 'file-accept', id: data.id, mode: data.mode }
    case 'file-reject':
      if (!isId(data.id)) return null
      return {
        k: 'file-reject',
        id: data.id,
        ...(typeof data.reason === 'string' ? { reason: data.reason.slice(0, 200) } : {})
      }
    case 'file-end':
    case 'file-cancel':
      return isId(data.id) ? { k: data.k, id: data.id } : null
    case 'file-error':
      if (!isId(data.id) || typeof data.message !== 'string') return null
      return { k: 'file-error', id: data.id, message: data.message.slice(0, 300) }
    case 'bye':
      return { k: 'bye' }
    default:
      return null
  }
}

/** 解析对端发来的文本帧，失败时返回 null */
export function parseControl(raw: string): ControlMessage | null {
  if (!raw || raw.length > 200_000) return null
  try {
    return validateControl(JSON.parse(raw))
  } catch {
    return null
  }
}

export function serializeControl(message: ControlMessage): string {
  return JSON.stringify(message)
}

/**
 * 根据 SCTP 单包上限挑选分片大小：16KB ~ 32KB。
 * 留 1KB 余量，避免不同浏览器对 maxMessageSize 的解释差异导致 send() 抛错。
 */
export function pickChunkSize(maxMessageSize?: number): number {
  if (!maxMessageSize || !Number.isFinite(maxMessageSize) || maxMessageSize <= 0) {
    return CHUNK_MIN
  }
  const safe = Math.floor(maxMessageSize) - 1024
  if (safe <= 0) return 1024
  if (safe < CHUNK_MIN) return safe
  return Math.min(CHUNK_MAX, safe)
}

export class TransferAbortedError extends Error {
  constructor(message = '传输已取消') {
    super(message)
    this.name = 'TransferAbortedError'
  }
}

export interface BufferedChannel {
  bufferedAmount: number
  bufferedAmountLowThreshold: number
  addEventListener(type: 'bufferedamountlow', listener: () => void): void
  removeEventListener(type: 'bufferedamountlow', listener: () => void): void
}

export interface DrainOptions {
  highWaterMark?: number
  lowWaterMark?: number
  timeoutMs?: number
  signal?: AbortSignal
}

/**
 * 背压等待：缓冲区高于高水位时挂起，降到低水位后继续读文件。
 * 同时监听 bufferedamountlow 事件与轮询，避免个别浏览器事件丢失导致卡死。
 */
export function waitForDrain(
  channel: BufferedChannel,
  options: DrainOptions = {}
): Promise<void> {
  const high = options.highWaterMark ?? SEND_BUFFER_HIGH_WATER
  const low = Math.min(options.lowWaterMark ?? SEND_BUFFER_LOW_WATER, high)
  const timeoutMs = options.timeoutMs ?? DRAIN_TIMEOUT_MS

  if (options.signal?.aborted) return Promise.reject(new TransferAbortedError())
  if (channel.bufferedAmount <= high) return Promise.resolve()

  return new Promise<void>((resolve, reject) => {
    let settled = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined

    const cleanup = () => {
      if (timeout !== undefined) clearTimeout(timeout)
      if (poll !== undefined) clearInterval(poll)
      channel.removeEventListener('bufferedamountlow', check)
      options.signal?.removeEventListener('abort', onAbort)
    }

    const settle = (action: () => void) => {
      if (settled) return
      settled = true
      cleanup()
      action()
    }

    function check() {
      if (channel.bufferedAmount <= low) settle(resolve)
    }

    function onAbort() {
      settle(() => reject(new TransferAbortedError()))
    }

    channel.bufferedAmountLowThreshold = low
    channel.addEventListener('bufferedamountlow', check)
    options.signal?.addEventListener('abort', onAbort)

    timeout = setTimeout(() => {
      settle(() =>
        reject(new Error('发送缓冲区长时间未清空，连接可能已阻塞，请重置配对后重试'))
      )
    }, timeoutMs)
    poll = setInterval(check, 200)
    check()
  })
}

export interface TransferStats {
  percent: number
  speedBps: number
  remainingMs: number | null
}

/** 根据已传输字节与耗时估算进度、速度和剩余时间 */
export function estimateTransfer(
  loaded: number,
  total: number,
  elapsedMs: number
): TransferStats {
  const safeTotal = Math.max(0, total)
  const safeLoaded = Math.max(0, Math.min(loaded, safeTotal || loaded))
  const percent = safeTotal > 0 ? Math.min(100, (safeLoaded / safeTotal) * 100) : 0
  const elapsedSeconds = Math.max(0, elapsedMs) / 1000
  const speedBps = elapsedSeconds > 0.15 ? safeLoaded / elapsedSeconds : 0
  const remainingBytes = Math.max(0, safeTotal - safeLoaded)
  const remainingMs =
    speedBps > 0 && remainingBytes > 0 ? Math.round((remainingBytes / speedBps) * 1000) : remainingBytes === 0 ? 0 : null
  return { percent, speedBps, remainingMs }
}

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '--'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = value >= 100 ? 0 : decimals
  return `${value.toFixed(digits)} ${SIZE_UNITS[unit]}`
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '--'
  return `${formatBytes(bytesPerSecond)}/s`
}

export function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '--'
  if (ms < 1000) return '不到 1 秒'
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 60) return `${totalSeconds} 秒`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) return seconds ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  return restMinutes ? `${hours} 小时 ${restMinutes} 分` : `${hours} 小时`
}

/** 清洗文件名：去掉路径分隔符、控制字符与浏览器不允许的符号 */
export function sanitizeFileName(name: string): string {
  const base = (name || '').split(/[\\/]/).pop() || ''
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return (cleaned || 'received-file').slice(0, 180)
}

export function formatClock(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return ''
  const date = new Date(timestamp)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

let fallbackCounter = 0

/** 生成消息 / 文件 ID（优先使用 crypto.randomUUID） */
export function createId(prefix = 'id'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`
    }
  } catch {
    // 某些非安全上下文没有 crypto.randomUUID，走降级
  }
  fallbackCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${fallbackCounter}-${Math.random()
    .toString(36)
    .slice(2, 8)}`
}
