import {
  CHUNK_MAX,
  CHUNK_MIN,
  DRAIN_TIMEOUT_MS,
  MAX_CHAT_TEXT,
  TransferAbortedError,
  createId,
  estimateTransfer,
  formatBytes,
  formatClock,
  formatDuration,
  formatSpeed,
  parseControl,
  pickChunkSize,
  sanitizeFileName,
  serializeControl,
  validateControl,
  waitForDrain
} from '../utils/p2p-transfer'
import type { BufferedChannel, ControlMessage } from '../utils/p2p-transfer'

function makeChannel(amount: number): BufferedChannel & {
  trigger: () => void
  listeners: Set<() => void>
} {
  const listeners = new Set<() => void>()
  return {
    bufferedAmount: amount,
    bufferedAmountLowThreshold: 0,
    listeners,
    addEventListener(_type, listener) {
      listeners.add(listener)
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener)
    },
    trigger() {
      for (const listener of Array.from(listeners)) listener()
    }
  }
}

describe('P2P 传输工具', () => {
  describe('分片大小', () => {
    it('应该限制在 16KB ~ 32KB', () => {
      expect(pickChunkSize()).toBe(CHUNK_MIN)
      expect(pickChunkSize(262144)).toBe(CHUNK_MAX)
      expect(pickChunkSize(65536)).toBe(CHUNK_MAX)
      expect(pickChunkSize(Number.NaN)).toBe(CHUNK_MIN)
    })

    it('单包上限很小时应该留出安全余量', () => {
      expect(pickChunkSize(16384)).toBe(15360)
      expect(pickChunkSize(4096)).toBe(3072)
    })
  })

  describe('格式化', () => {
    it('formatBytes', () => {
      expect(formatBytes(0)).toBe('0 B')
      expect(formatBytes(1023)).toBe('1023 B')
      expect(formatBytes(1024)).toBe('1.0 KB')
      expect(formatBytes(1536 * 1024)).toBe('1.5 MB')
      expect(formatBytes(256 * 1024 * 1024)).toBe('256 MB')
      expect(formatBytes(Number.NaN)).toBe('--')
    })

    it('formatSpeed', () => {
      expect(formatSpeed(0)).toBe('--')
      expect(formatSpeed(1024)).toBe('1.0 KB/s')
      expect(formatSpeed(2 * 1024 * 1024)).toBe('2.0 MB/s')
    })

    it('formatDuration', () => {
      expect(formatDuration(null)).toBe('--')
      expect(formatDuration(500)).toBe('不到 1 秒')
      expect(formatDuration(1500)).toBe('2 秒')
      expect(formatDuration(90000)).toBe('1 分 30 秒')
      expect(formatDuration(120000)).toBe('2 分钟')
      expect(formatDuration(3600000)).toBe('1 小时')
      expect(formatDuration(3900000)).toBe('1 小时 5 分')
    })

    it('formatClock', () => {
      const timestamp = new Date(2024, 0, 2, 9, 5).getTime()
      expect(formatClock(timestamp)).toBe('09:05')
    })
  })

  describe('文件名清洗', () => {
    it('应该去掉路径与控制字符', () => {
      expect(sanitizeFileName('../../etc/passwd')).toBe('passwd')
      expect(sanitizeFileName('a<b>c:d?.txt')).toBe('a_b_c_d_.txt')
      expect(sanitizeFileName('..hidden')).toBe('hidden')
      expect(sanitizeFileName('')).toBe('received-file')
      expect(sanitizeFileName('   ')).toBe('received-file')
      expect(sanitizeFileName('x'.repeat(300))).toHaveLength(180)
    })
  })

  describe('控制消息', () => {
    it('应该能解析合法消息', () => {
      const chat: ControlMessage = { k: 'chat', id: 'm1', text: '你好', ts: 1000 }
      expect(parseControl(serializeControl(chat))).toEqual(chat)

      const meta: ControlMessage = {
        k: 'file-meta',
        id: 'f1',
        name: 'a.bin',
        size: 123,
        mime: 'application/octet-stream',
        ts: 1000
      }
      expect(parseControl(serializeControl(meta))).toEqual(meta)

      expect(parseControl(JSON.stringify({ k: 'ping', ts: 1 }))).toEqual({ k: 'ping', ts: 1 })
      expect(parseControl(JSON.stringify({ k: 'bye' }))).toEqual({ k: 'bye' })
    })

    it('应该拒绝非法与超长消息', () => {
      expect(parseControl('')).toBeNull()
      expect(parseControl('not json')).toBeNull()
      expect(parseControl('{}')).toBeNull()
      expect(parseControl(JSON.stringify({ k: 'unknown' }))).toBeNull()
      expect(parseControl(JSON.stringify({ k: 'chat', id: 'm1', text: 'x', ts: -1 }))).toBeNull()
      expect(
        parseControl(
          JSON.stringify({ k: 'chat', id: 'm1', text: 'x'.repeat(MAX_CHAT_TEXT + 1), ts: 1 })
        )
      ).toBeNull()
      expect(
        parseControl(
          JSON.stringify({
            k: 'file-meta',
            id: 'f1',
            name: 'a.bin',
            size: -1,
            mime: 'x',
            ts: 1
          })
        )
      ).toBeNull()
      expect(validateControl(null)).toBeNull()
    })
  })

  describe('进度估算', () => {
    it('应该计算百分比、速度与剩余时间', () => {
      const stats = estimateTransfer(50, 100, 1000)
      expect(stats.percent).toBe(50)
      expect(stats.speedBps).toBe(50)
      expect(stats.remainingMs).toBe(1000)
    })

    it('处理 0 字节与刚开始的情况', () => {
      expect(estimateTransfer(0, 0, 1000).percent).toBe(0)
      expect(estimateTransfer(0, 100, 100).speedBps).toBe(0)
      expect(estimateTransfer(100, 100, 1000)).toEqual({
        percent: 100,
        speedBps: 100,
        remainingMs: 0
      })
    })

    it('已传字节超过总量时应该收敛到 100%', () => {
      expect(estimateTransfer(200, 100, 1000).percent).toBe(100)
    })
  })

  describe('背压等待', () => {
    it('缓冲区低于高水位时立即返回', async () => {
      const channel = makeChannel(0)
      await expect(waitForDrain(channel, { highWaterMark: 100, lowWaterMark: 10 })).resolves.toBeUndefined()
    })

    it('降到低水位后应该继续', async () => {
      const channel = makeChannel(1000)
      const promise = waitForDrain(channel, {
        highWaterMark: 100,
        lowWaterMark: 10,
        timeoutMs: 5000
      })

      channel.bufferedAmount = 50
      channel.trigger()
      let settled = false
      void promise.then(() => {
        settled = true
      })
      await Promise.resolve()
      expect(settled).toBe(false)

      channel.bufferedAmount = 5
      channel.trigger()
      await expect(promise).resolves.toBeUndefined()
      expect(channel.bufferedAmountLowThreshold).toBe(10)
      expect(channel.listeners.size).toBe(0)
    })

    it('取消时应该抛出 TransferAbortedError', async () => {
      const channel = makeChannel(1000)
      const controller = new AbortController()
      const promise = waitForDrain(channel, {
        highWaterMark: 100,
        lowWaterMark: 10,
        signal: controller.signal
      })
      controller.abort()
      await expect(promise).rejects.toBeInstanceOf(TransferAbortedError)
    })

    it('超时后应该报错', async () => {
      vi.useFakeTimers()
      try {
        const channel = makeChannel(1000)
        const promise = waitForDrain(channel, {
          highWaterMark: 100,
          lowWaterMark: 10,
          timeoutMs: DRAIN_TIMEOUT_MS
        })
        const assertion = expect(promise).rejects.toThrow(/缓冲区/)
        await vi.advanceTimersByTimeAsync(DRAIN_TIMEOUT_MS + 1000)
        await assertion
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('ID 生成', () => {
    it('应该带上前缀且不重复', () => {
      const ids = new Set(Array.from({ length: 50 }, () => createId('file')))
      expect(ids.size).toBe(50)
      for (const id of ids) expect(id.startsWith('file-')).toBe(true)
    })
  })
})
