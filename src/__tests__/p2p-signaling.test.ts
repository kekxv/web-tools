import {
  SIGNAL_CODE_PREFIX,
  SIGNAL_VERSION,
  base64UrlToBytes,
  buildInviteLink,
  bytesToBase64Url,
  countIceCandidates,
  decodeSignal,
  encodeSignal,
  extractSignalCode,
  isUsableSdp,
  slimSdp,
  summarizeCandidates,
  supportsSignalCompression
} from '../utils/p2p-signaling'

const SAMPLE_SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'a=extmap-allow-mixed',
  'a=msid-semantic: WMS',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:2225947419 1 udp 2113937151 192.168.1.23 51820 typ host generation 0 network-cost 999',
  'a=candidate:842163049 1 udp 1677729535 203.0.113.42 62000 typ srflx raddr 192.168.1.23 rport 51820 generation 0 network-cost 999',
  'a=ice-ufrag:F7aB',
  'a=ice-pwd:x1y2z3a4b5c6d7e8f9g0h1i2k3l4',
  'a=ice-options:trickle',
  'a=fingerprint:sha-256 AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89:AB:CD:EF:01:23:45:67:89',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=max-message-size:262144',
  ''
].join('\r\n')

describe('P2P 信令编码', () => {
  describe('候选统计', () => {
    it('区分局域网、公网与中继候选', () => {
      const sdp = [
        'a=candidate:1 1 udp 2113937151 192.168.1.23 51820 typ host generation 0',
        'a=candidate:2 1 udp 1677729535 203.0.113.42 62000 typ srflx raddr 192.168.1.23 rport 51820',
        'a=candidate:3 1 udp 1677729535 203.0.113.42 62000 typ srflx raddr 192.168.1.23 rport 51820',
        'a=candidate:4 1 udp 41885439 198.51.100.9 49152 typ relay raddr 203.0.113.42 rport 62000',
        'a=end-of-candidates'
      ].join('\r\n')
      expect(summarizeCandidates(sdp)).toEqual({
        host: 1,
        srflx: 2,
        prflx: 0,
        relay: 1,
        publicAddresses: ['203.0.113.42', '198.51.100.9'],
        srflxEndpoints: ['203.0.113.42:62000'],
        symmetric: false
      })
    })

    it('同一个本地端口映射到多个公网端口时才算对称 NAT', () => {
      const sdp = [
        'a=candidate:1 1 udp 1677729535 203.0.113.42 62000 typ srflx raddr 192.168.1.23 rport 51820',
        'a=candidate:2 1 udp 1677729535 203.0.113.42 62001 typ srflx raddr 192.168.1.23 rport 51820'
      ].join('\r\n')
      const summary = summarizeCandidates(sdp)
      expect(summary.srflxEndpoints).toEqual(['203.0.113.42:62000', '203.0.113.42:62001'])
      expect(summary.symmetric).toBe(true)
    })

    it('多个本地端口或网卡各自映射一次不算对称 NAT', () => {
      const sdp = [
        'a=candidate:1 1 udp 1677729535 203.0.113.42 62000 typ srflx raddr 192.168.1.23 rport 51820',
        'a=candidate:2 1 udp 1677729535 203.0.113.42 62001 typ srflx raddr 192.168.1.23 rport 51821',
        'a=candidate:3 1 udp 1677729535 203.0.113.43 62002 typ srflx raddr 10.0.0.8 rport 51820'
      ].join('\r\n')
      expect(summarizeCandidates(sdp).symmetric).toBe(false)
    })

    it('缺少 raddr/rport 时不误判对称 NAT', () => {
      const sdp = [
        'a=candidate:1 1 udp 1677729535 203.0.113.42 62000 typ srflx',
        'a=candidate:2 1 udp 1677729535 203.0.113.42 62001 typ srflx'
      ].join('\r\n')
      expect(summarizeCandidates(sdp).symmetric).toBe(false)
    })

    it('只有局域网候选时公网地址为空', () => {
      const sdp = 'a=candidate:1 1 udp 2113937151 192.168.1.23 51820 typ host'
      const summary = summarizeCandidates(sdp)
      expect(summary.host).toBe(1)
      expect(summary.publicAddresses).toEqual([])
      expect(summarizeCandidates('')).toEqual({
        host: 0,
        srflx: 0,
        prflx: 0,
        relay: 0,
        publicAddresses: [],
        srflxEndpoints: [],
        symmetric: false
      })
    })
  })

  describe('Base64URL', () => {
    it('应该能往返编码各种长度的字节', () => {
      for (const length of [1, 2, 3, 4, 5, 17, 256]) {
        const bytes = new Uint8Array(length)
        for (let i = 0; i < length; i += 1) bytes[i] = (i * 37 + 11) % 256
        const encoded = bytesToBase64Url(bytes)
        expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
        expect(Array.from(base64UrlToBytes(encoded))).toEqual(Array.from(bytes))
      }
    })

    it('应该兼容标准 Base64 的 + / 与补位符', () => {
      const bytes = new Uint8Array([0xfb, 0xff, 0xbf])
      const standard = btoa(String.fromCharCode(...bytes))
      expect(Array.from(base64UrlToBytes(standard))).toEqual(Array.from(bytes))
    })

    it('遇到非法字符应该报错', () => {
      expect(() => base64UrlToBytes('p2p1.@@@')).toThrow()
    })
  })

  describe('SDP 瘦身', () => {
    it('应该保留数据通道必要字段并去掉音视频扩展', () => {
      const slim = slimSdp(SAMPLE_SDP)
      expect(slim).toContain('m=application')
      expect(slim).toContain('a=ice-ufrag:F7aB')
      expect(slim).toContain('a=fingerprint:sha-256')
      expect(slim).toContain('a=setup:actpass')
      expect(slim).toContain('a=sctp-port:5000')
      expect(slim).toContain('a=candidate:')
      expect(slim).not.toContain('extmap-allow-mixed')
      expect(slim).not.toContain('msid-semantic')
      expect(slim).not.toContain('generation 0')
      expect(slim).not.toContain('network-cost')
      expect(slim).toContain('raddr 192.168.1.23 rport 51820')
      expect(slim.split('\r\n').filter(Boolean).length).toBeLessThan(
        SAMPLE_SDP.split('\r\n').filter(Boolean).length
      )
      expect(isUsableSdp(slim)).toBe(true)
      expect(countIceCandidates(slim)).toBe(2)
    })

    it('缺少关键字段时应该回退到原始 SDP', () => {
      const audioOnly = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendrecv\r\n'
      const slim = slimSdp(audioOnly)
      expect(slim).toContain('m=audio')
      expect(slim).toContain('a=sendrecv')
    })
  })

  describe('口令生成与解析', () => {
    it('应该生成带版本前缀的口令并能完整还原 SDP', async () => {
      const sdp = slimSdp(SAMPLE_SDP)
      const code = await encodeSignal({ k: 'offer', sdp, n: '小明' })
      expect(code.startsWith(SIGNAL_CODE_PREFIX)).toBe(true)
      expect(code).toMatch(/^p2p1\.[A-Za-z0-9_-]+$/)

      const decoded = await decodeSignal(code)
      expect(decoded.v).toBe(SIGNAL_VERSION)
      expect(decoded.k).toBe('offer')
      expect(decoded.n).toBe('小明')
      expect(decoded.sdp).toBe(sdp)
    })

    it('支持压缩时应该用 gzip 并显著缩短口令', async () => {
      if (!supportsSignalCompression()) return
      const sdp = slimSdp(SAMPLE_SDP)
      const code = await encodeSignal({ k: 'answer', sdp })
      const bytes = base64UrlToBytes(code.slice(SIGNAL_CODE_PREFIX.length))
      expect(bytes[0]).toBe(0x1f)
      expect(bytes[1]).toBe(0x8b)

      const naive = new TextEncoder().encode(JSON.stringify({ v: 1, k: 'answer', sdp }))
      expect(code.length).toBeLessThan(bytesToBase64Url(naive).length)
    })

    it('应该附带 STUN 列表，过滤 TURN 并限制最多 10 个', async () => {
      const sdp = slimSdp(SAMPLE_SDP)
      const stuns = Array.from(
        { length: 12 },
        (_, index) => `stun:stun${index}.example.com:3478`
      )
      const code = await encodeSignal({
        k: 'offer',
        sdp,
        stun: [...stuns, 'turn:turn.example.com:3478']
      })
      const decoded = await decodeSignal(code)
      expect(decoded.stun).toEqual(stuns.slice(0, 10))
    })

    it('应该拒绝 STUN 字段格式异常的口令', async () => {
      const badStun = new TextEncoder().encode(
        JSON.stringify({ v: 1, k: 'offer', sdp: 'm=application 9 UDP/DTLS/SCTP x', stun: 'bad' })
      )
      await expect(
        decodeSignal(SIGNAL_CODE_PREFIX + bytesToBase64Url(badStun))
      ).rejects.toThrow(/STUN/)
    })

    it('不含前缀的口令也能解析', async () => {
      const code = await encodeSignal({ k: 'offer', sdp: slimSdp(SAMPLE_SDP) })
      const body = code.slice(SIGNAL_CODE_PREFIX.length)
      const decoded = await decodeSignal(body)
      expect(decoded.k).toBe('offer')
    })

    it('应该拒绝损坏或版本不符的口令', async () => {
      await expect(decodeSignal('p2p1.@@@@')).rejects.toThrow()
      const wrongVersion = new TextEncoder().encode(
        JSON.stringify({ v: 99, k: 'offer', sdp: 'm=application 9 UDP/DTLS/SCTP x\r\n' })
      )
      await expect(decodeSignal(SIGNAL_CODE_PREFIX + bytesToBase64Url(wrongVersion))).rejects.toThrow(
        /版本/
      )
      const missingSdp = new TextEncoder().encode(JSON.stringify({ v: 1, k: 'offer' }))
      await expect(
        decodeSignal(SIGNAL_CODE_PREFIX + bytesToBase64Url(missingSdp))
      ).rejects.toThrow(/SDP/)
    })
  })

  describe('从文本中提取连接码', () => {
    let code = ''

    beforeAll(async () => {
      code = await encodeSignal({ k: 'offer', sdp: slimSdp(SAMPLE_SDP), n: 'A' })
    })

    it('支持纯口令', () => {
      expect(extractSignalCode(code)).toBe(code)
    })

    it('支持带换行、空格、引号的口令', () => {
      expect(extractSignalCode(`\n  “${code}”  \n`)).toBe(code)
      const body = code.slice(SIGNAL_CODE_PREFIX.length)
      expect(extractSignalCode(`${SIGNAL_CODE_PREFIX}\n${body}`)).toBe(code)
    })

    it('支持完整链接', () => {
      const link = buildInviteLink(code, 'https://example.com/web-tools/')
      expect(link).toBe(`https://example.com/web-tools/#/p2p?o=${code}`)
      expect(extractSignalCode(link)).toBe(code)
      expect(extractSignalCode(`请点开：${link} 谢谢`)).toBe(code)
    })

    it('支持整段聊天记录和 hash 参数', () => {
      const chat = `小明 10:21\n连接码：${code}\n复制这段发给对方`
      expect(extractSignalCode(chat)).toBe(code)
      expect(extractSignalCode(`#/p2p?o=${code}`)).toBe(code)
      expect(extractSignalCode(`https://example.com/#o=${code}`)).toBe(code)
    })

    it('没有有效口令时返回空字符串', () => {
      expect(extractSignalCode('')).toBe('')
      expect(extractSignalCode('今天天气不错，晚上一起吃饭吗？')).toBe('')
      expect(extractSignalCode('https://example.com/#/p2p')).toBe('')
    })

    it('应该自动去掉空格与换行拼接出的口令', () => {
      const wrapped = `${code.slice(0, 40)}\n${code.slice(40)}`
      expect(extractSignalCode(wrapped)).toBe(code)
    })
  })
})
