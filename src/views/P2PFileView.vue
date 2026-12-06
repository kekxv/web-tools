<template>
  <div class="p2p-view page-container" :class="{ 'p2p-chat-mode': stage === 'connected' }">
    <div class="p2p-shell" :class="{ 'chat-mode': stage === 'connected' }">
      <header class="hero" :class="{ compact: stage === 'connected' }">
        <div class="hero-text">
          <span class="eyebrow">SERVERLESS · P2P</span>
          <h1 class="page-title">聊天 + 文件直传</h1>
          <p v-if="stage !== 'connected'" class="page-description">
            纯前端、无后端。交换一次口令完成 NAT 打洞，之后的聊天和文件都走浏览器原生的端到端加密数据通道。
          </p>
        </div>
        <div class="hero-badges">
          <span class="badge"><el-icon><Lock /></el-icon> DTLS 端到端加密</span>
          <span class="badge"><el-icon><Connection /></el-icon> 不经过服务器</span>
        </div>
      </header>

      <el-alert
        v-if="!supported"
        type="error"
        :closable="false"
        show-icon
        title="当前浏览器不支持 WebRTC 数据通道"
        description="请使用新版 Chrome / Edge / Firefox / Safari，并确保页面运行在 https 或 localhost 下。"
      />

      <template v-else>
        <el-card v-if="autoJoining" class="panel status-card" shadow="never">
          <div class="status-loading">
            <el-icon class="is-loading" :size="36"><Loading /></el-icon>
            <h2>已识别连接码</h2>
            <p>正在收集网络地址并生成回执码，通常需要 1~3 秒…</p>
          </div>
        </el-card>

        <template v-else-if="stage === 'lobby'">
          <el-card class="panel lobby-card" shadow="never">
            <el-tabs v-model="lobbyTab">
              <el-tab-pane label="我要发送" name="create">
                <div class="tab-body">
                  <label class="field-label">你的昵称（可选）</label>
                  <el-input
                    v-model="nickname"
                    maxlength="20"
                    placeholder="例如：小明"
                    class="nickname-input"
                  />
                  <el-button
                    type="primary"
                    size="large"
                    class="main-action"
                    :loading="creating"
                    @click="createInvite"
                  >
                    <el-icon v-if="!creating"><Link /></el-icon>
                    {{ creating ? '正在收集网络地址…' : '生成直连邀请' }}
                  </el-button>
                  <p class="action-hint">
                    会等待 ICE 候选收集完成（最多 2.5 秒），生成一段可发微信 / QQ 的短口令。
                  </p>
                  <ol class="steps">
                    <li><span class="step-no">1</span><div><strong>发送连接码</strong><p>把链接或口令发给对方，链接可直接点开。</p></div></li>
                    <li><span class="step-no">2</span><div><strong>收回执码</strong><p>对方打开后会生成一段回执码，发回给你。</p></div></li>
                    <li><span class="step-no">3</span><div><strong>确认配对</strong><p>粘贴回执并确认，约 1~3 秒完成直连。</p></div></li>
                  </ol>
                </div>
              </el-tab-pane>

              <el-tab-pane label="我要接收 / 粘贴连接码" name="join">
                <div class="tab-body">
                  <el-alert
                    type="info"
                    :closable="false"
                    show-icon
                    title="打不开对方发的链接？"
                    description="如果对方发的是本地 HTML 生成的链接，直接点开可能无效。把对方给的连接码、整条链接或聊天记录粘贴到这里即可。"
                  />
                  <el-input
                    v-model="joinInput"
                    type="textarea"
                    :rows="4"
                    placeholder="粘贴 p2p1.xxx 连接码，或包含连接码的完整链接 / 聊天记录"
                  />
                  <el-button
                    type="primary"
                    size="large"
                    class="main-action"
                    :loading="answering"
                    @click="joinFromInput"
                  >
                    <el-icon v-if="!answering"><Promotion /></el-icon>
                    生成回执码
                  </el-button>
                  <p class="action-hint">生成回执码后保持本页面打开，等对方确认即可开始聊天。</p>
                </div>
              </el-tab-pane>
            </el-tabs>

            <div class="stream-setting">
              <el-switch v-model="streamLargeFiles" :disabled="!streamSupported" />
              <div>
                <strong>大文件边收边存</strong>
                <span v-if="streamSupported">
                  超过 {{ streamThresholdLabel }} 的文件先选择保存位置，接收时直接写入硬盘，内存占用接近 0。
                </span>
                <span v-else>当前浏览器不支持 File System Access API，将使用内存接收。</span>
              </div>
            </div>
          </el-card>

          <div class="guide-grid">
            <div class="guide-item">
              <span class="guide-no">01</span>
              <h3>一次交换，严格一个来回</h3>
              <p>等待全量 ICE 候选收集完成后一次性打包，不需要信令服务器反复转发候选地址。</p>
            </div>
            <div class="guide-item">
              <span class="guide-no">02</span>
              <h3>口令会自动瘦身</h3>
              <p>只协商纯数据通道，再用浏览器原生 gzip + Base64URL 压缩，方便在聊天工具里转发。</p>
            </div>
            <div class="guide-item">
              <span class="guide-no">03</span>
              <h3>双向聊天 + 多文件</h3>
              <p>通道建立后双方平等，可连续互传多个文件；背压流控保证大文件传输时内存平稳。</p>
            </div>
          </div>

          <el-alert
            type="warning"
            :closable="false"
            show-icon
            title="隐私提醒"
            description="连接码包含双方网络地址与 DTLS 加密指纹。请只发送给你信任的人，不要在公开群聊或论坛里贴出。"
          />
        </template>

        <el-card v-else-if="stage === 'offer'" class="panel" shadow="never">
          <div class="panel-head">
            <div>
              <span class="section-kicker">STEP 1 / 2</span>
              <h2>把连接码发给对方</h2>
            </div>
            <el-button link @click="resetPairing(false)">取消</el-button>
          </div>

          <el-alert
            type="success"
            :closable="false"
            show-icon
            :title="`连接码已生成 · 已收集 ${iceCandidateCount} 个候选地址 · ${offerCode.length} 个字符`"
            description="推荐直接发送链接；如果聊天工具会截断链接，再发送纯文本连接码作为备用。"
          />

          <label class="field-label">推荐：直接发链接</label>
          <div class="copy-row">
            <el-input :model-value="inviteLink" readonly />
            <CopyButton
              :text="inviteLink"
              button-type="primary"
              show-label
              label="复制链接"
              success-message="链接已复制，发给对方即可"
            />
          </div>

          <label class="field-label">备用：纯文本连接码</label>
          <div class="code-box">
            <el-input v-model="offerCode" type="textarea" :rows="4" readonly />
            <CopyButton
              :text="offerCode"
              show-label
              label="复制连接码"
              success-message="连接码已复制"
            />
          </div>

          <el-divider />

          <div class="panel-head">
            <div>
              <span class="section-kicker">STEP 2 / 2</span>
              <h2>粘贴对方发回的回执码</h2>
            </div>
          </div>
          <el-input
            v-model="answerInput"
            type="textarea"
            :rows="4"
            placeholder="粘贴对方发回的 p2p1.xxx 回执码；整条链接或聊天记录也可以"
          />
          <el-button
            type="primary"
            size="large"
            class="main-action"
            :loading="confirming"
            @click="confirmAnswer"
          >
            <el-icon v-if="!confirming"><Connection /></el-icon>
            确认并建立连接
          </el-button>
          <p class="action-hint">对方需要保持页面打开；确认后若 15 秒内无法连通，会给出可操作的排查建议。</p>
        </el-card>

        <el-card v-else-if="stage === 'answer'" class="panel" shadow="never">
          <div class="panel-head">
            <div>
              <span class="section-kicker">RECEIPT</span>
              <h2>把回执码发回给发起方</h2>
            </div>
            <el-button link @click="resetPairing(false)">取消</el-button>
          </div>

          <el-alert
            type="success"
            :closable="false"
            show-icon
            title="回执已生成，只差最后一步"
            description="复制下面的回执码发回给对方，并保持本页面打开。对方确认后这里会自动进入聊天界面。"
          />

          <div class="code-box">
            <el-input v-model="answerCode" type="textarea" :rows="5" readonly />
            <CopyButton
              :text="answerCode"
              button-type="primary"
              show-label
              label="复制回执码"
              success-message="回执码已复制，发回给对方即可"
            />
          </div>

          <div class="waiting-box">
            <el-icon class="is-loading" :size="22"><Loading /></el-icon>
            <div>
              <strong>等待发起方确认…</strong>
              <p>收到 {{ iceCandidateCount }} 个候选地址。如果长时间没有反应，请让对方检查是否粘贴了正确的回执码。</p>
            </div>
          </div>

          <el-button class="reset-link" link type="danger" @click="resetPairing(false)">重置配对</el-button>
        </el-card>

        <el-card v-else-if="stage === 'connecting'" class="panel status-card" shadow="never">
          <div class="status-loading">
            <el-icon class="is-loading" :size="38"><Loading /></el-icon>
            <h2>正在打通 P2P 直连…</h2>
            <p>{{ statusText }}</p>
            <div class="connect-facts">
              <span>已收集 {{ iceCandidateCount }} 个候选地址</span>
              <span>15 秒未连通会自动提示排查方案</span>
            </div>
            <el-button @click="resetPairing(false)">取消配对</el-button>
          </div>
        </el-card>

        <el-card v-else-if="stage === 'failed'" class="panel status-card" shadow="never">
          <el-result icon="error" :title="failure?.title || '配对失败'" :sub-title="failure?.message">
            <template #extra>
              <div class="failure-hint">{{ failure?.hint }}</div>
              <el-button type="primary" @click="resetPairing(false)">重置配对后重试</el-button>
            </template>
          </el-result>
        </el-card>

        <el-card v-else class="panel chat-card" shadow="never" :body-style="{ padding: '0' }">
          <div class="chat-header">
            <div class="peer-status">
              <span class="status-dot" :class="{ online: channelOpen && !connectionLost, warn: connectionLost }"></span>
              <strong>{{ peerLabel }}</strong>
              <span class="status-sep">·</span>
              <span>{{ linkStatusText }}</span>
              <span v-if="latency !== null" class="latency">{{ latency }} ms</span>
            </div>
            <div class="chat-tools">
              <el-tag v-if="streamLargeFiles && streamSupported" size="small" type="success" effect="plain">
                大文件边收边存
              </el-tag>
              <el-tag size="small" effect="plain">分片 {{ chunkSizeLabel }}</el-tag>
              <el-button size="small" @click="resetPairing()">重置配对</el-button>
            </div>
          </div>

          <div v-if="connectionLost" class="lost-banner">
            <el-icon><WarningFilled /></el-icon>
            <span>连接已断开。聊天记录和已接收的文件仍保留在本页，重置配对可与对方重新握手。</span>
            <el-button size="small" type="primary" plain @click="resetPairing(false)">重新配对</el-button>
          </div>

          <div
            ref="messageListRef"
            class="message-list"
            @dragover.prevent="onDragOver"
            @dragleave.prevent="onDragLeave"
            @drop.prevent="onDrop"
          >
            <div v-if="!messages.length" class="empty-chat">
              <div class="empty-icon"><el-icon :size="34"><ChatDotRound /></el-icon></div>
              <h3>直连已建立</h3>
              <p>发条消息打个招呼，或把文件拖到这里开始传输。</p>
            </div>

            <div
              v-for="item in messages"
              :key="item.id"
              class="message-row"
              :class="{ mine: item.mine, system: item.kind === 'system' }"
            >
              <template v-if="item.kind === 'system'">
                <div class="system-line">{{ item.text }}</div>
              </template>
              <template v-else>
                <div class="avatar">{{ avatarText(item) }}</div>
                <div class="bubble-wrap">
                  <div class="meta">
                    {{ item.mine ? myLabel : peerLabel }} · {{ formatClock(item.ts) }}
                  </div>
                  <div v-if="item.kind === 'text'" class="bubble">{{ item.text }}</div>
                  <div v-else class="bubble file-bubble">
                    <div class="file-head">
                      <el-icon class="file-icon"><Document /></el-icon>
                      <div class="file-info">
                        <div class="file-name">{{ item.name }}</div>
                        <div class="file-sub">{{ formatBytes(item.size || 0) }} · {{ fileStatusText(item) }}</div>
                      </div>
                      <el-button
                        v-if="canCancel(item)"
                        link
                        type="danger"
                        size="small"
                        class="file-cancel"
                        @click="cancelTransfer(item)"
                      >
                        取消
                      </el-button>
                    </div>

                    <el-progress
                      v-if="isActive(item)"
                      :percentage="progressPercent(item)"
                      :show-text="false"
                      :stroke-width="6"
                      class="file-progress-bar"
                    />
                    <div v-if="item.progress && isActive(item)" class="file-progress">
                      <span>{{ formatBytes(item.progress.loaded) }} / {{ formatBytes(item.progress.total) }}</span>
                      <span>{{ formatSpeed(item.progress.speedBps) }} · 剩余 {{ formatDuration(item.progress.remainingMs) }}</span>
                    </div>

                    <div v-if="item.status === 'awaiting'" class="file-actions">
                      <el-button type="primary" size="small" @click="chooseIncomingTarget(item)">
                        选择保存位置并接收
                      </el-button>
                      <el-button size="small" @click="rejectIncoming(item)">拒绝</el-button>
                    </div>
                    <div v-if="item.status === 'done' && item.url" class="file-actions">
                      <el-button type="success" size="small" @click="saveReceived(item)">
                        <el-icon><Download /></el-icon>
                        保存文件
                      </el-button>
                    </div>
                    <div v-if="item.savedToDisk" class="file-saved">已写入你选择的本地文件</div>
                    <div v-if="item.error" class="file-error">{{ item.error }}</div>
                  </div>
                </div>
              </template>
            </div>

            <div v-if="dragging" class="drop-overlay">
              <el-icon :size="30"><UploadFilled /></el-icon>
              <strong>松开即可发送文件</strong>
            </div>
          </div>

          <div class="composer">
            <input
              ref="fileInputRef"
              type="file"
              multiple
              class="file-input"
              @change="onFileInputChange"
            />
            <el-button
              class="attach-btn"
              :disabled="composerDisabled"
              title="发送文件"
              @click="pickFiles"
            >
              <el-icon :size="20"><Paperclip /></el-icon>
            </el-button>
            <el-input
              v-model="chatInput"
              class="composer-input"
              type="textarea"
              :autosize="{ minRows: 1, maxRows: 4 }"
              resize="none"
              :disabled="composerDisabled"
              placeholder="输入消息，Enter 发送"
              @keydown="onComposerKeydown"
            />
            <el-button
              type="primary"
              class="send-btn"
              :disabled="composerDisabled || !chatInput.trim()"
              @click="sendChat"
            >
              <el-icon><Promotion /></el-icon>
            </el-button>
          </div>
        </el-card>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import CopyButton from '../components/CopyButton.vue'
import {
  buildInviteLink,
  countIceCandidates,
  decodeSignal,
  encodeSignal,
  extractSignalCode,
  slimSdp
} from '../utils/p2p-signaling'
import {
  MAX_CHAT_TEXT,
  SEND_BUFFER_HIGH_WATER,
  SEND_BUFFER_LOW_WATER,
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
  waitForDrain
} from '../utils/p2p-transfer'
import type { BufferedChannel, ControlMessage, TransferMode } from '../utils/p2p-transfer'

type Stage = 'lobby' | 'offer' | 'answer' | 'connecting' | 'connected' | 'failed'
type FileStatus = 'queued' | 'waiting' | 'awaiting' | 'sending' | 'receiving' | 'done' | 'cancelled' | 'error'

interface FileProgress {
  loaded: number
  total: number
  percent: number
  speedBps: number
  remainingMs: number | null
}

interface ChatItem {
  id: string
  kind: 'text' | 'file' | 'system'
  mine: boolean
  ts: number
  text?: string
  name?: string
  size?: number
  mime?: string
  status?: FileStatus
  progress?: FileProgress
  url?: string
  error?: string
  savedToDisk?: boolean
  startedAt?: number
  lastTick?: number
}

interface PendingIncoming {
  id: string
  meta: Extract<ControlMessage, { k: 'file-meta' }>
  item: ChatItem
}

interface IncomingFile {
  id: string
  item: ChatItem
  mode: TransferMode
  chunks: ArrayBuffer[]
  writable: FileSystemWritableFileStream | null
  writeChain: Promise<void>
  received: number
  size: number
  startedAt: number
  aborted: boolean
  failed: boolean
}

interface PendingAccept {
  id: string
  resolve: () => void
  reject: (error: Error) => void
  timer: number
}

type SaveFilePicker = (options?: {
  suggestedName?: string
  types?: Array<{ description?: string; accept: Record<string, string[]> }>
}) => Promise<FileSystemFileHandle>

const ICE_SERVERS: RTCIceServer[] = [
  // 国内公开 STUN，优先打通本地局域网与运营商公网映射
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.chat.bilibili.com:3478' },
  { urls: 'stun:stun.hitv.com:3478' },
  // 国际节点兜底
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.nextcloud.com:443' },
  { urls: 'stun:stun.l.google.com:19302' }
]

const ICE_GATHER_TIMEOUT = 2500
const CONNECT_TIMEOUT = 15000
const DISCONNECT_GRACE = 10000
const HEARTBEAT_TIMEOUT = 45000
const STREAM_THRESHOLD = 256 * 1024 * 1024
const ACCEPT_TIMEOUT = 5 * 60_000
const MAX_MESSAGES = 500

const route = useRoute()
const router = useRouter()

const supported = ref(typeof RTCPeerConnection !== 'undefined')
const stage = ref<Stage>('lobby')
const lobbyTab = ref<'create' | 'join'>('create')
const creating = ref(false)
const answering = ref(false)
const confirming = ref(false)
const autoJoining = ref(false)
const offerCode = ref('')
const answerCode = ref('')
const inviteLink = ref('')
const answerInput = ref('')
const joinInput = ref('')
const peerName = ref('')
const iceCandidateCount = ref(0)
const statusText = ref('正在穿透 NAT / 防火墙…')
const failure = ref<{ title: string; message: string; hint: string } | null>(null)
const connectionLost = ref(false)
const channelOpen = ref(false)
const connectionState = ref<RTCPeerConnectionState>('new')
const latency = ref<number | null>(null)
const messages = ref<ChatItem[]>([])
const chatInput = ref('')
const dragging = ref(false)
const messageListRef = ref<HTMLElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const chunkSize = ref(pickChunkSize())

function readStorage(key: string, fallback: string): string {
  try {
    return window.localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

const nickname = ref(readStorage('p2p:nickname', ''))
const streamLargeFiles = ref(readStorage('p2p:stream-large', '1') !== '0')

watch(nickname, (value) => {
  try {
    window.localStorage.setItem('p2p:nickname', value)
  } catch {
    // 隐私模式下可能不可写
  }
})

watch(streamLargeFiles, (value) => {
  try {
    window.localStorage.setItem('p2p:stream-large', value ? '1' : '0')
  } catch {
    // 忽略
  }
})

const saveFilePicker: SaveFilePicker | undefined = (() => {
  if (typeof window === 'undefined') return undefined
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker
  return picker ? (picker.bind(window) as SaveFilePicker) : undefined
})()

const streamSupported = ref(Boolean(saveFilePicker))
const streamThresholdLabel = formatBytes(STREAM_THRESHOLD, 0)

const myLabel = computed(() => nickname.value.trim() || '我')
const peerLabel = computed(() => peerName.value.trim() || '对方')
const chunkSizeLabel = computed(() => formatBytes(chunkSize.value, 0))
const composerDisabled = computed(() => !channelOpen.value || connectionLost.value)
const linkStatusText = computed(() => {
  if (connectionLost.value) return '连接已断开'
  if (!channelOpen.value) return '正在恢复连接…'
  if (connectionState.value !== 'connected') return '网络抖动，正在恢复…'
  return '已直连 · 端到端加密'
})

let pc: RTCPeerConnection | null = null
let dc: RTCDataChannel | null = null
let peerGeneration = 0
let connectTimer: number | undefined
let disconnectTimer: number | undefined
let pingTimer: number | undefined
let sendController: AbortController | null = null
let sendQueue: Array<{ file: File; id: string }> = []
let sending = false
let sendLoopToken = 0
let pendingAccept: PendingAccept | null = null
let pendingIncoming: PendingIncoming | null = null
let activeIncoming: IncomingFile | null = null
let autoJoinAttempted = false
let lastHeardAt = 0

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return String(error || '未知错误')
}

function ensureSupported(): boolean {
  if (!supported.value) {
    ElMessage.error('当前浏览器不支持 WebRTC，无法建立 P2P 连接')
    return false
  }
  return true
}

function findMessage(id: string): ChatItem | undefined {
  return messages.value.find((item) => item.id === id)
}

function firstChar(text: string): string {
  return Array.from(text.trim())[0] || '?'
}

function avatarText(item: ChatItem): string {
  return firstChar(item.mine ? myLabel.value : peerLabel.value)
}

function isNearBottom(): boolean {
  const element = messageListRef.value
  if (!element) return true
  return element.scrollHeight - element.scrollTop - element.clientHeight < 120
}

function scrollToBottom(force = false) {
  nextTick(() => {
    const element = messageListRef.value
    if (!element) return
    if (force || isNearBottom()) element.scrollTop = element.scrollHeight
  })
}

function trimMessages() {
  while (messages.value.length > MAX_MESSAGES) {
    const removed = messages.value.shift()
    if (removed?.url) URL.revokeObjectURL(removed.url)
  }
}

function pushMessage(item: ChatItem) {
  const stick = isNearBottom()
  messages.value.push(item)
  trimMessages()
  if (stick || item.mine) scrollToBottom(true)
}

function addSystem(text: string) {
  pushMessage({
    id: createId('sys'),
    kind: 'system',
    mine: false,
    ts: Date.now(),
    text
  })
  scrollToBottom(true)
}

function sendControl(message: ControlMessage): boolean {
  if (!dc || dc.readyState !== 'open') return false
  try {
    dc.send(serializeControl(message))
    return true
  } catch {
    return false
  }
}

function sendChat() {
  const text = chatInput.value.trim()
  if (!text || composerDisabled.value) return
  const message: ControlMessage = {
    k: 'chat',
    id: createId('msg'),
    text: text.slice(0, MAX_CHAT_TEXT),
    ts: Date.now()
  }
  if (!sendControl(message)) {
    ElMessage.warning('连接尚未就绪，消息没有发送')
    return
  }
  pushMessage({
    id: message.id,
    kind: 'text',
    mine: true,
    ts: Date.now(),
    text: message.text
  })
  chatInput.value = ''
}

function onComposerKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  sendChat()
}

function pickFiles() {
  fileInputRef.value?.click()
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  queueFiles(input.files)
  input.value = ''
}

function onDragOver() {
  if (!composerDisabled.value) dragging.value = true
}

function onDragLeave() {
  dragging.value = false
}

function onDrop(event: DragEvent) {
  dragging.value = false
  if (composerDisabled.value) return
  queueFiles(event.dataTransfer?.files)
}

function queueFiles(files: FileList | File[] | null | undefined) {
  if (!dc || dc.readyState !== 'open') {
    ElMessage.warning('连接尚未就绪，无法发送文件')
    return
  }
  const list = Array.from(files || [])
  if (!list.length) return

  for (const file of list) {
    const id = createId('file')
    const item: ChatItem = {
      id,
      kind: 'file',
      mine: true,
      ts: Date.now(),
      name: file.name,
      size: file.size,
      mime: file.type || 'application/octet-stream',
      status: 'queued',
      progress: { loaded: 0, total: file.size, percent: 0, speedBps: 0, remainingMs: null }
    }
    pushMessage(item)
    sendQueue.push({ file, id })
  }
  void processSendQueue()
}

function updateSendProgress(item: ChatItem, loaded: number, total: number, startedAt: number) {
  const now = performance.now()
  if (now - (item.lastTick || 0) < 100 && loaded < total) return
  item.lastTick = now
  item.progress = { loaded, total, ...estimateTransfer(loaded, total, now - startedAt) }
}

function waitForAccept(id: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      if (pendingAccept?.id !== id) return
      pendingAccept = null
      reject(new Error('等待对方接收超时'))
    }, ACCEPT_TIMEOUT)

    pendingAccept = {
      id,
      resolve: () => {
        clearTimeout(timer)
        if (pendingAccept?.id === id) pendingAccept = null
        resolve()
      },
      reject: (error: Error) => {
        clearTimeout(timer)
        if (pendingAccept?.id === id) pendingAccept = null
        reject(error)
      },
      timer
    }
  })
}

async function processSendQueue() {
  if (sending) return
  sending = true
  const token = ++sendLoopToken
  try {
    while (sendQueue.length) {
      if (token !== sendLoopToken) return
      const next = sendQueue.shift()!
      const item = findMessage(next.id)
      if (!item || item.status === 'cancelled') continue
      await sendOneFile(next.file, next.id)
      if (token !== sendLoopToken) return
      if (!dc || dc.readyState !== 'open') break
    }
  } finally {
    if (token === sendLoopToken) sending = false
  }
}

async function sendOneFile(file: File, id: string) {
  const item = findMessage(id)
  if (!item) return
  if (!dc || dc.readyState !== 'open') {
    item.status = 'cancelled'
    item.error = '连接已断开'
    return
  }

  const meta: ControlMessage = {
    k: 'file-meta',
    id,
    name: file.name,
    size: file.size,
    mime: file.type || 'application/octet-stream',
    ts: Date.now()
  }
  if (!sendControl(meta)) {
    item.status = 'error'
    item.error = '无法发送文件信息'
    return
  }
  item.status = 'waiting'

  try {
    await waitForAccept(id)
  } catch (error) {
    item.status = 'cancelled'
    item.error = errorMessage(error)
    sendControl({ k: 'file-cancel', id })
    return
  }

  const channel = dc
  if (!channel || channel.readyState !== 'open') {
    item.status = 'cancelled'
    item.error = '连接已断开'
    return
  }

  const size = pickChunkSize(pc?.sctp?.maxMessageSize)
  chunkSize.value = size
  const controller = new AbortController()
  sendController = controller
  const startedAt = performance.now()
  item.status = 'sending'
  item.startedAt = startedAt
  let offset = 0

  try {
    while (offset < file.size) {
      if (controller.signal.aborted) throw new TransferAbortedError()
      if (channel.readyState !== 'open') throw new Error('连接已断开')
      await waitForDrain(channel as unknown as BufferedChannel, {
        highWaterMark: SEND_BUFFER_HIGH_WATER,
        lowWaterMark: SEND_BUFFER_LOW_WATER,
        signal: controller.signal
      })
      if (controller.signal.aborted) throw new TransferAbortedError()
      const end = Math.min(offset + size, file.size)
      const buffer = await file.slice(offset, end).arrayBuffer()
      if (controller.signal.aborted) throw new TransferAbortedError()
      if (channel.readyState !== 'open') throw new Error('连接已断开')
      channel.send(buffer)
      offset = end
      updateSendProgress(item, offset, file.size, startedAt)
    }

    sendControl({ k: 'file-end', id })
    item.status = 'done'
    item.progress = {
      loaded: file.size,
      total: file.size,
      percent: 100,
      speedBps: item.progress?.speedBps || 0,
      remainingMs: 0
    }
  } catch (error) {
    if (error instanceof TransferAbortedError) {
      sendControl({ k: 'file-cancel', id })
      item.status = 'cancelled'
    } else {
      item.status = 'error'
      item.error = errorMessage(error)
      sendControl({ k: 'file-error', id, message: item.error })
    }
  } finally {
    if (sendController === controller) sendController = null
  }
}

function fileStatusText(item: ChatItem): string {
  if (item.mine) {
    switch (item.status) {
      case 'queued':
        return '排队中'
      case 'waiting':
        return '等待对方接收…'
      case 'sending':
        return '发送中'
      case 'done':
        return '已发送'
      case 'cancelled':
        return '已取消'
      case 'error':
        return '发送失败'
      default:
        return '准备发送'
    }
  }
  switch (item.status) {
    case 'awaiting':
      return '等待你选择保存位置'
    case 'receiving':
      return '接收中'
    case 'done':
      return item.savedToDisk ? '已保存到硬盘' : '已接收'
    case 'cancelled':
      return '已取消'
    case 'error':
      return '接收失败'
    default:
      return '等待接收'
  }
}

function isActive(item: ChatItem): boolean {
  return ['queued', 'waiting', 'sending', 'receiving'].includes(item.status || '')
}

function canCancel(item: ChatItem): boolean {
  return ['queued', 'waiting', 'awaiting', 'sending', 'receiving'].includes(item.status || '')
}

function progressPercent(item: ChatItem): number {
  return Math.round(item.progress?.percent || 0)
}

function triggerDownload(url: string, name: string) {
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = sanitizeFileName(name)
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    link.remove()
    ElMessage.success(`已接收「${name}」，若浏览器拦截了下载，请点消息里的“保存文件”`)
  } catch {
    ElMessage.info('文件已接收，请点消息里的“保存文件”按钮')
  }
}

function saveReceived(item: ChatItem) {
  if (!item.url) return
  triggerDownload(item.url, item.name || 'received-file')
}

function updateReceiveProgress(incoming: IncomingFile) {
  const now = performance.now()
  const item = incoming.item
  if (now - (item.lastTick || 0) < 100 && incoming.received < incoming.size) return
  item.lastTick = now
  item.progress = {
    loaded: incoming.received,
    total: incoming.size,
    ...estimateTransfer(incoming.received, incoming.size, now - incoming.startedAt)
  }
}

function startIncoming(
  meta: Extract<ControlMessage, { k: 'file-meta' }>,
  mode: TransferMode,
  writable: FileSystemWritableFileStream | null = null
) {
  const item = findMessage(meta.id)
  if (!item) {
    sendControl({ k: 'file-reject', id: meta.id, reason: '接收端状态异常，请重发' })
    return
  }
  activeIncoming = {
    id: meta.id,
    item,
    mode,
    chunks: [],
    writable,
    writeChain: Promise.resolve(),
    received: 0,
    size: meta.size,
    startedAt: performance.now(),
    aborted: false,
    failed: false
  }
  item.status = 'receiving'
  item.error = undefined
  item.progress = { loaded: 0, total: meta.size, percent: 0, speedBps: 0, remainingMs: null }
  sendControl({ k: 'file-accept', id: meta.id, mode })
}

function onIncomingMeta(meta: Extract<ControlMessage, { k: 'file-meta' }>) {
  const item: ChatItem = {
    id: meta.id,
    kind: 'file',
    mine: false,
    ts: Date.now(),
    name: sanitizeFileName(meta.name),
    size: meta.size,
    mime: meta.mime,
    status: 'awaiting',
    progress: { loaded: 0, total: meta.size, percent: 0, speedBps: 0, remainingMs: null }
  }
  pushMessage(item)

  const wantsStream =
    streamLargeFiles.value && streamSupported.value && meta.size >= STREAM_THRESHOLD

  if (wantsStream) {
    pendingIncoming = { id: meta.id, meta, item }
    ElMessage.warning(`对方要发送 ${formatBytes(meta.size)} 的大文件，请先选择保存位置`)
    scrollToBottom(true)
    return
  }

  if (meta.size > 512 * 1024 * 1024 && !streamSupported.value) {
    ElMessage.warning('文件较大且当前浏览器不支持边收边存，可能因内存不足中断')
  }
  startIncoming(meta, 'memory')
  scrollToBottom(true)
}

async function chooseIncomingTarget(item: ChatItem) {
  const pending = pendingIncoming
  if (!pending || pending.id !== item.id) {
    ElMessage.info('该文件已失效，请让对方重新发送')
    return
  }
  if (!saveFilePicker) {
    pendingIncoming = null
    startIncoming(pending.meta, 'memory')
    return
  }

  try {
    const handle = await saveFilePicker({ suggestedName: sanitizeFileName(pending.meta.name) })
    const writable = await handle.createWritable()
    if (pendingIncoming !== pending) {
      await writable.abort().catch(() => undefined)
      return
    }
    pendingIncoming = null
    startIncoming(pending.meta, 'stream', writable)
  } catch (error) {
    if ((error as DOMException)?.name === 'AbortError') return
    ElMessage.error('无法创建本地文件，已改为内存接收')
    pendingIncoming = null
    startIncoming(pending.meta, 'memory')
  }
}

function rejectIncoming(item: ChatItem) {
  const pending = pendingIncoming
  if (!pending || pending.id !== item.id) return
  pendingIncoming = null
  sendControl({ k: 'file-reject', id: item.id, reason: '对方拒绝了接收' })
  item.status = 'cancelled'
  item.error = '已拒绝接收'
}

async function abortIncoming(
  reason = '传输已中断',
  status: 'cancelled' | 'error' = 'cancelled'
) {
  const incoming = activeIncoming
  if (!incoming) return
  activeIncoming = null
  incoming.aborted = true
  try {
    if (incoming.writable) {
      await incoming.writeChain.catch(() => undefined)
      await incoming.writable.abort()
    }
  } catch {
    // 关闭写入流失败不影响界面状态
  }
  incoming.chunks.length = 0
  incoming.item.status = status
  incoming.item.error = reason
  incoming.item.progress = undefined
}

function handleBinary(buffer: ArrayBuffer) {
  const incoming = activeIncoming
  if (!incoming || incoming.aborted) return
  incoming.received += buffer.byteLength

  if (incoming.mode === 'stream' && incoming.writable) {
    incoming.writeChain = incoming.writeChain
      .then(async () => {
        if (incoming.aborted || !incoming.writable) return
        await incoming.writable.write(new Uint8Array(buffer))
      })
      .catch(() => {
        if (incoming.aborted || incoming.failed) return
        incoming.failed = true
        sendControl({ k: 'file-error', id: incoming.id, message: '写入本地文件失败' })
        void abortIncoming('写入本地文件失败，请重试或改用内存接收', 'error')
      })
  } else {
    incoming.chunks.push(buffer)
  }
  updateReceiveProgress(incoming)
}

async function finishIncoming() {
  const incoming = activeIncoming
  if (!incoming) return
  activeIncoming = null
  const item = incoming.item
  item.lastTick = performance.now()

  if (incoming.received !== incoming.size) {
    try {
      if (incoming.writable) {
        await incoming.writeChain.catch(() => undefined)
        await incoming.writable.abort()
      }
    } catch {
      // 忽略
    }
    incoming.chunks.length = 0
    item.status = 'error'
    item.error = `文件不完整：收到 ${formatBytes(incoming.received)} / ${formatBytes(incoming.size)}`
    sendControl({ k: 'file-error', id: incoming.id, message: '接收到的文件大小不一致' })
    scrollToBottom(true)
    return
  }

  if (incoming.mode === 'stream' && incoming.writable) {
    try {
      await incoming.writeChain
      if (incoming.failed) throw new Error('写入失败')
      await incoming.writable.close()
      item.status = 'done'
      item.savedToDisk = true
      item.progress = {
        loaded: incoming.received,
        total: incoming.size || incoming.received,
        percent: 100,
        speedBps: item.progress?.speedBps || 0,
        remainingMs: 0
      }
      ElMessage.success(`已保存「${item.name}」`)
    } catch {
      item.status = 'error'
      item.error = '保存到本地失败，文件可能不完整'
      sendControl({ k: 'file-error', id: incoming.id, message: '对方保存到本地失败' })
    }
  } else {
    const blob = new Blob(incoming.chunks, { type: item.mime || 'application/octet-stream' })
    incoming.chunks.length = 0
    const url = URL.createObjectURL(blob)
    item.url = url
    item.status = 'done'
    item.progress = {
      loaded: incoming.received,
      total: incoming.size || incoming.received,
      percent: 100,
      speedBps: item.progress?.speedBps || 0,
      remainingMs: 0
    }
    triggerDownload(url, item.name || 'received-file')
  }
  scrollToBottom(true)
}

function cancelTransfer(item: ChatItem) {
  if (!item.mine) {
    if (item.status === 'awaiting') {
      rejectIncoming(item)
      return
    }
    sendControl({ k: 'file-cancel', id: item.id })
    void abortIncoming('已取消接收')
    return
  }

  if (item.status === 'queued') {
    sendQueue = sendQueue.filter((entry) => entry.id !== item.id)
    item.status = 'cancelled'
    item.error = '已取消发送'
    return
  }
  if (item.status === 'waiting') {
    pendingAccept?.reject(new TransferAbortedError('已取消发送'))
    item.status = 'cancelled'
    item.error = '已取消发送'
    return
  }
  if (item.status === 'sending') {
    sendController?.abort()
  }
}

function abortAllTransfers(reason: string) {
  for (const item of messages.value) {
    if (
      item.kind === 'file' &&
      item.status &&
      ['queued', 'waiting', 'awaiting', 'sending', 'receiving'].includes(item.status)
    ) {
      item.status = 'cancelled'
      item.error = item.error || reason
    }
  }
  sendQueue = []
  pendingIncoming = null
  const pending = pendingAccept
  pendingAccept = null
  pending?.reject(new TransferAbortedError(reason))
  if (activeIncoming) void abortIncoming(reason)
}

function hasActiveTransfer(): boolean {
  if (activeIncoming || pendingIncoming || pendingAccept || sending || sendQueue.length) {
    return true
  }
  return messages.value.some(
    (item) =>
      item.kind === 'file' &&
      ['queued', 'waiting', 'awaiting', 'sending', 'receiving'].includes(item.status || '')
  )
}

async function handleControl(message: ControlMessage) {
  switch (message.k) {
    case 'hello':
      peerName.value = message.name || '对方'
      break
    case 'chat':
      pushMessage({
        id: message.id,
        kind: 'text',
        mine: false,
        ts: Date.now(),
        text: message.text
      })
      break
    case 'ping':
      sendControl({ k: 'pong', ts: message.ts })
      break
    case 'pong':
      latency.value = Math.max(0, Date.now() - message.ts)
      break
    case 'bye':
      if (stage.value === 'connected') {
        connectionLost.value = true
        channelOpen.value = false
        abortAllTransfers('对方已离开')
        closePeer()
      } else if (stage.value !== 'failed') {
        failWith('对方已取消', '对方关闭了页面或取消了本次配对。', '请让对方重新生成连接码后再试。')
      }
      break
    case 'file-meta':
      onIncomingMeta(message)
      break
    case 'file-accept':
      if (pendingAccept?.id === message.id) pendingAccept.resolve()
      break
    case 'file-reject':
      if (pendingAccept?.id === message.id) {
        pendingAccept.reject(new Error(message.reason || '对方拒绝接收文件'))
      }
      break
    case 'file-cancel': {
      if (activeIncoming?.id === message.id) {
        await abortIncoming('对方取消了发送')
        break
      }
      const outgoing = findMessage(message.id)
      if (outgoing?.mine && outgoing.status === 'waiting') {
        pendingAccept?.reject(new Error('对方取消了接收'))
      } else if (outgoing?.mine && outgoing.status === 'sending') {
        outgoing.error = '对方取消了接收'
        sendController?.abort()
      } else if (outgoing && !outgoing.mine && outgoing.status === 'awaiting') {
        // 对方在“选择保存位置”阶段就取消了
        if (pendingIncoming?.id === message.id) pendingIncoming = null
        outgoing.status = 'cancelled'
        outgoing.error = '对方取消了发送'
      }
      break
    }
    case 'file-error': {
      if (activeIncoming?.id === message.id) {
        await abortIncoming(message.message || '对方接收失败', 'error')
        break
      }
      const failed = findMessage(message.id)
      if (failed?.mine && failed.status === 'done') {
        failed.status = 'error'
        failed.error = `对方保存失败：${message.message}`
      } else if (failed && !failed.mine && failed.status === 'awaiting') {
        if (pendingIncoming?.id === message.id) pendingIncoming = null
        failed.status = 'error'
        failed.error = message.message || '对方发送失败'
      }
      break
    }
    case 'file-end':
      if (activeIncoming?.id === message.id) await finishIncoming()
      break
    default:
      break
  }
}

function onDataMessage(event: MessageEvent) {
  lastHeardAt = Date.now()
  const data = event.data
  if (typeof data === 'string') {
    const message = parseControl(data)
    if (message) void handleControl(message)
    return
  }
  if (data instanceof ArrayBuffer) {
    handleBinary(data)
    return
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    void data.arrayBuffer().then(handleBinary)
  }
}

function waitForIceGathering(peer: RTCPeerConnection, timeoutMs: number): Promise<void> {
  if (peer.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise<void>((resolve) => {
    let finished = false
    let timer: number | undefined
    const onChange = () => {
      if (peer.iceGatheringState === 'complete') finish()
    }
    const finish = () => {
      if (finished) return
      finished = true
      if (timer !== undefined) clearTimeout(timer)
      peer.removeEventListener('icegatheringstatechange', onChange)
      resolve()
    }
    peer.addEventListener('icegatheringstatechange', onChange)
    timer = window.setTimeout(finish, timeoutMs)
  })
}

function createPeer(): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceTransportPolicy: 'all',
    bundlePolicy: 'balanced',
    iceCandidatePoolSize: 0
  })
}

function clearConnectTimer() {
  if (connectTimer === undefined) return
  clearTimeout(connectTimer)
  connectTimer = undefined
}

function clearDisconnectTimer() {
  if (disconnectTimer === undefined) return
  clearTimeout(disconnectTimer)
  disconnectTimer = undefined
}

function startWatchdog() {
  if (connectTimer !== undefined) return
  if (stage.value === 'connected' || stage.value === 'failed') return
  connectTimer = window.setTimeout(() => {
    connectTimer = undefined
    if (stage.value === 'connected' || stage.value === 'failed' || !pc) return
    failWith(
      'P2P 直连超时',
      '15 秒内没有建立连接。常见原因是对称型 NAT、公司 / 校园网防火墙拦截了 UDP 直连。',
      '建议双方连接同一 Wi-Fi，或一方切换手机热点后重新生成连接码；如果仍然失败，说明当前网络环境限制了 P2P，只能改用其他传输方式。'
    )
  }, CONNECT_TIMEOUT)
}

function startDisconnectTimer() {
  if (disconnectTimer !== undefined) return
  disconnectTimer = window.setTimeout(() => {
    disconnectTimer = undefined
    const healthy = dc?.readyState === 'open' && pc?.connectionState === 'connected'
    if (healthy) return
    if (stage.value === 'connected') {
      channelOpen.value = false
      connectionLost.value = true
    } else if (stage.value !== 'failed') {
      failWith(
        '连接中断',
        '握手过程中网络连接断开。',
        '请确认双方网络稳定后重置配对，重新交换一次连接码与回执码。'
      )
    }
  }, DISCONNECT_GRACE)
}

function stopHeartbeat() {
  if (pingTimer === undefined) return
  clearInterval(pingTimer)
  pingTimer = undefined
}

function startHeartbeat() {
  stopHeartbeat()
  sendControl({ k: 'ping', ts: Date.now() })
  pingTimer = window.setInterval(() => {
    if (!dc || dc.readyState !== 'open') return
    if (lastHeardAt && Date.now() - lastHeardAt > HEARTBEAT_TIMEOUT) {
      connectionLost.value = true
      channelOpen.value = false
      abortAllTransfers('连接已超时')
      closePeer()
      ElMessage.warning('与对方的连接已超时，请重新配对')
      return
    }
    sendControl({ k: 'ping', ts: Date.now() })
  }, 15000)
}

function onDcOpen(generation: number) {
  if (generation !== peerGeneration) return
  channelOpen.value = true
  connectionLost.value = false
  lastHeardAt = Date.now()
  connectionState.value = 'connected'
  clearConnectTimer()
  clearDisconnectTimer()
  stage.value = 'connected'
  if (route.query.o) void router.replace({ path: '/p2p' })
  chunkSize.value = pickChunkSize(pc?.sctp?.maxMessageSize)
  addSystem('已建立端到端加密直连，可以开始聊天和传文件。')
  sendControl({ k: 'hello', name: nickname.value.trim() || '匿名' })
  startHeartbeat()
  scrollToBottom(true)
}

function onDcClose(generation: number) {
  if (generation !== peerGeneration) return
  channelOpen.value = false
  stopHeartbeat()
  clearConnectTimer()
  clearDisconnectTimer()
  if (stage.value === 'connected') {
    abortAllTransfers('连接已断开')
    connectionLost.value = true
  } else if (stage.value !== 'failed') {
    abortAllTransfers('连接未建立')
    failWith(
      '连接未能建立',
      '数据通道在握手阶段被关闭。',
      '请重置配对后重试；如果反复失败，建议双方切换到同一 Wi-Fi 或手机热点。'
    )
  }
}

function attachDcHandlers(channel: RTCDataChannel, generation: number) {
  channel.binaryType = 'arraybuffer'
  channel.onopen = () => onDcOpen(generation)
  channel.onclose = () => onDcClose(generation)
  channel.onerror = () => {
    if (generation === peerGeneration) {
      console.warn('[p2p] data channel error')
    }
  }
  channel.onmessage = (event) => {
    if (generation === peerGeneration) onDataMessage(event)
  }
}

function attachPcHandlers(peer: RTCPeerConnection, generation: number) {
  peer.onicecandidate = (event) => {
    if (generation !== peerGeneration) return
    if (event.candidate) iceCandidateCount.value += 1
  }

  peer.ondatachannel = (event) => {
    if (generation !== peerGeneration) return
    dc = event.channel
    attachDcHandlers(event.channel, generation)
  }

  peer.onconnectionstatechange = () => {
    if (generation !== peerGeneration) return
    const state = peer.connectionState
    connectionState.value = state
    if (state === 'connected') {
      clearConnectTimer()
      clearDisconnectTimer()
      statusText.value = '加密通道已连通，正在打开数据通道…'
    } else if (state === 'failed') {
      if (stage.value === 'connected') {
        // 已经聊过天：保留聊天记录，只提示断线，避免直接跳走
        connectionLost.value = true
        channelOpen.value = false
        abortAllTransfers('连接已断开')
        closePeer()
      } else {
        failWith(
          'P2P 直连失败',
          '双方网络无法建立直连，常见于对称型 NAT、公司严格内网防火墙或校园网隔离。',
          '建议双方连接同一 Wi-Fi，或一方切换手机热点后点击“重置配对”重试；仍失败则说明当前网络限制了 P2P。'
        )
      }
    } else if (state === 'disconnected') {
      if (stage.value === 'connected') startDisconnectTimer()
      else startWatchdog()
    } else if (state === 'connecting') {
      statusText.value = '正在穿透 NAT / 防火墙…'
      if (stage.value === 'answer' || stage.value === 'connecting') startWatchdog()
    }
  }
}

function failWith(title: string, message: string, hint: string) {
  stage.value = 'failed'
  failure.value = { title, message, hint }
  connectionLost.value = false
  channelOpen.value = false
  autoJoining.value = false
  abortAllTransfers(message)
  closePeer()
}

function closePeer() {
  peerGeneration += 1
  stopHeartbeat()
  clearConnectTimer()
  clearDisconnectTimer()
  channelOpen.value = false

  const channel = dc
  const peer = pc
  dc = null
  pc = null

  sendQueue = []
  sendLoopToken += 1
  sending = false
  sendController?.abort()
  sendController = null

  const pending = pendingAccept
  pendingAccept = null
  pending?.reject(new TransferAbortedError('连接已关闭'))
  pendingIncoming = null
  if (activeIncoming) void abortIncoming('连接已关闭')

  try {
    channel?.close()
  } catch {
    // 忽略
  }
  try {
    peer?.close()
  } catch {
    // 忽略
  }
}

function revokeMessageUrls() {
  for (const item of messages.value) {
    if (item.url) URL.revokeObjectURL(item.url)
  }
}

async function resetPairing(ask = true) {
  if (ask && (stage.value === 'connected' || hasActiveTransfer())) {
    try {
      await ElMessageBox.confirm('当前连接或正在进行的传输会中断，确定重置配对吗？', '重置配对', {
        type: 'warning',
        confirmButtonText: '重置',
        cancelButtonText: '继续传输'
      })
    } catch {
      return
    }
  }

  const shouldClearQuery = Boolean(route.query.o)
  stage.value = 'lobby'
  failure.value = null
  connectionLost.value = false
  autoJoining.value = false
  abortAllTransfers('配对已重置')
  closePeer()
  revokeMessageUrls()
  messages.value = []
  connectionState.value = 'new'
  latency.value = null
  chunkSize.value = pickChunkSize()
  offerCode.value = ''
  answerCode.value = ''
  inviteLink.value = ''
  answerInput.value = ''
  joinInput.value = ''
  peerName.value = ''
  iceCandidateCount.value = 0
  statusText.value = '正在穿透 NAT / 防火墙…'
  if (shouldClearQuery) void router.replace({ path: '/p2p' })
}

async function createInvite() {
  if (!ensureSupported()) return
  creating.value = true
  try {
    closePeer()
    messages.value = []
    peerGeneration += 1
    const generation = peerGeneration
    const peer = createPeer()
    pc = peer
    connectionState.value = 'new'
    attachPcHandlers(peer, generation)

    const channel = peer.createDataChannel('p2p-data', { ordered: true })
    dc = channel
    attachDcHandlers(channel, generation)

    const offer = await peer.createOffer()
    await peer.setLocalDescription(offer)
    statusText.value = '正在收集 ICE 候选地址…'
    await waitForIceGathering(peer, ICE_GATHER_TIMEOUT)

    const sdp = slimSdp(peer.localDescription?.sdp || '')
    if (!sdp) throw new Error('浏览器没有生成本地 SDP')
    iceCandidateCount.value = countIceCandidates(sdp)
    if (!iceCandidateCount.value) {
      ElMessage.warning('没有收集到可用的 ICE 候选地址，可能只能在同一局域网内连接')
    }

    const code = await encodeSignal({
      k: 'offer',
      sdp,
      n: nickname.value.trim() || undefined
    })
    offerCode.value = code
    inviteLink.value = buildInviteLink(code, window.location.href)
    stage.value = 'offer'
  } catch (error) {
    closePeer()
    stage.value = 'lobby'
    ElMessage.error(`生成连接码失败：${errorMessage(error)}`)
  } finally {
    creating.value = false
  }
}

async function handleJoin(raw: string) {
  if (!ensureSupported()) return
  answering.value = true
  try {
    const code = extractSignalCode(raw)
    if (!code) throw new Error('没有识别到有效连接码，请检查是否复制完整')
    const signal = await decodeSignal(code)
    if (signal.k !== 'offer') {
      throw new Error('这是回执码，不是连接码。回执码应该发回给发起方。')
    }

    closePeer()
    peerGeneration += 1
    const generation = peerGeneration
    const peer = createPeer()
    pc = peer
    connectionState.value = 'new'
    attachPcHandlers(peer, generation)

    await peer.setRemoteDescription({ type: 'offer', sdp: signal.sdp })
    peerName.value = signal.n || ''

    const answer = await peer.createAnswer()
    await peer.setLocalDescription(answer)
    statusText.value = '正在收集 ICE 候选地址…'
    await waitForIceGathering(peer, ICE_GATHER_TIMEOUT)

    const sdp = slimSdp(peer.localDescription?.sdp || '')
    if (!sdp) throw new Error('浏览器没有生成本地 SDP')
    iceCandidateCount.value = countIceCandidates(sdp)

    answerCode.value = await encodeSignal({
      k: 'answer',
      sdp,
      n: nickname.value.trim() || undefined
    })
    stage.value = 'answer'
  } catch (error) {
    closePeer()
    failure.value = {
      title: '无法生成回执码',
      message: errorMessage(error),
      hint: '请确认复制的是完整的连接码。如果连接码已过期，请让对方重新生成后重试。'
    }
    stage.value = 'failed'
  } finally {
    answering.value = false
  }
}

async function joinFromInput() {
  if (!joinInput.value.trim()) {
    ElMessage.warning('请先粘贴连接码')
    return
  }
  await handleJoin(joinInput.value)
}

async function confirmAnswer() {
  if (!pc) {
    ElMessage.error('配对已失效，请重新生成连接码')
    return
  }
  confirming.value = true
  try {
    const code = extractSignalCode(answerInput.value)
    if (!code) throw new Error('没有识别到有效回执码')
    const signal = await decodeSignal(code)
    if (signal.k !== 'answer') {
      throw new Error('这是连接码，不是回执码。请粘贴对方发回的回执码。')
    }
    if (signal.n) peerName.value = signal.n
    await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp })
    stage.value = 'connecting'
    statusText.value = '正在穿透 NAT / 防火墙…'
    startWatchdog()
  } catch (error) {
    ElMessage.error(`配对失败：${errorMessage(error)}`)
  } finally {
    confirming.value = false
  }
}

function sendBye() {
  if (!dc || dc.readyState !== 'open') return
  try {
    dc.send(serializeControl({ k: 'bye' }))
  } catch {
    // 页面正在关闭，发不出去也无妨，对方还有心跳超时兜底
  }
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!hasActiveTransfer()) return
  event.preventDefault()
  event.returnValue = ''
}

function onPageHide(event: PageTransitionEvent) {
  // 进入 bfcache 时页面可能被恢复，不能提前告诉对方“我走了”
  if (event.persisted) return
  sendBye()
}

onMounted(async () => {
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('pagehide', onPageHide)
  if (!supported.value) return

  const query = route.query.o
  const queryCode = Array.isArray(query) ? query[0] : query
  const code = extractSignalCode(queryCode || '') || extractSignalCode(window.location.hash)
  if (!code || autoJoinAttempted) return

  autoJoinAttempted = true
  autoJoining.value = true
  joinInput.value = code
  try {
    await handleJoin(code)
  } finally {
    autoJoining.value = false
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener('pagehide', onPageHide)
  sendBye()
  abortAllTransfers('页面已关闭')
  closePeer()
  revokeMessageUrls()
})
</script>

<style scoped>
.p2p-view {
  --p2p-primary: #409eff;
  --p2p-border: #ebeef5;
  --p2p-muted: #909399;
}

.p2p-shell {
  max-width: 980px;
  margin: 0 auto;
}

.hero {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding: 22px 26px;
  margin-bottom: 16px;
  border: 1px solid #e6f0fd;
  border-radius: 16px;
  background: linear-gradient(135deg, #f0f7ff 0%, #ffffff 62%);
}

.hero.compact {
  padding: 14px 22px;
  align-items: center;
}

.hero-text {
  min-width: 0;
}

.eyebrow {
  display: inline-block;
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: var(--p2p-primary);
}

.hero .page-title {
  margin-bottom: 6px;
}

.hero .page-description {
  margin-bottom: 0;
  font-size: 13px;
  line-height: 1.7;
  max-width: 620px;
}

.hero-badges {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 99px;
  background: #ecf5ff;
  color: #337ecc;
  font-size: 12px;
  white-space: nowrap;
}

.panel {
  margin-bottom: 16px;
  border-radius: 14px;
  border-color: var(--p2p-border);
}

.panel h2 {
  margin: 2px 0 0;
  font-size: 18px;
  color: #303133;
}

.section-kicker {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--p2p-primary);
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.field-label {
  display: block;
  margin: 16px 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: #303133;
}

.main-action {
  width: 100%;
  height: 44px;
  margin-top: 14px;
  border-radius: 10px;
  font-size: 15px;
}

.action-hint {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.65;
  color: var(--p2p-muted);
}

.nickname-input {
  max-width: 300px;
}

.tab-body {
  padding-top: 4px;
}

.tab-body :deep(.el-alert) {
  margin-bottom: 14px;
}

.steps {
  list-style: none;
  margin: 20px 0 0;
  padding: 0;
  display: grid;
  gap: 12px;
}

.steps li {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.step-no {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #ecf5ff;
  color: var(--p2p-primary);
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 700;
}

.steps strong {
  font-size: 13px;
  color: #303133;
}

.steps p {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--p2p-muted);
}

.stream-setting {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin-top: 20px;
  padding-top: 14px;
  border-top: 1px dashed #e4e7ed;
  font-size: 12px;
  line-height: 1.6;
  color: #606266;
}

.stream-setting strong {
  display: block;
  margin-bottom: 2px;
  font-size: 13px;
  color: #303133;
}

.guide-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin: 16px 0;
}

.guide-item {
  padding: 16px;
  border: 1px solid var(--p2p-border);
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03);
}

.guide-no {
  display: block;
  margin-bottom: 6px;
  font-size: 22px;
  font-weight: 700;
  color: #d9ecff;
}

.guide-item h3 {
  margin: 0 0 6px;
  font-size: 14px;
  color: #303133;
}

.guide-item p {
  margin: 0;
  font-size: 12px;
  line-height: 1.65;
  color: var(--p2p-muted);
}

.copy-row {
  display: flex;
  gap: 8px;
  align-items: stretch;
  flex-wrap: wrap;
}

.copy-row .el-input {
  flex: 1;
  min-width: 220px;
}

.code-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  background: #f7f9fc;
}

.code-box :deep(textarea) {
  font-family: 'Monaco', 'Menlo', 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.5;
  color: #606266;
  background: #fff;
}

.status-card {
  text-align: center;
}

.status-loading {
  padding: 36px 20px;
}

.status-loading h2 {
  margin: 16px 0 8px;
  font-size: 19px;
  color: #303133;
}

.status-loading p {
  margin: 0 0 16px;
  font-size: 13px;
  color: #606266;
}

.connect-facts {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 18px;
  font-size: 12px;
  color: var(--p2p-muted);
}

.waiting-box {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  margin-top: 16px;
  padding: 14px 16px;
  border: 1px solid #e1f3d8;
  border-radius: 10px;
  background: #f0f9eb;
  color: #529b2e;
  text-align: left;
}

.waiting-box strong {
  display: block;
  margin-bottom: 3px;
  font-size: 13px;
}

.waiting-box p {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: #6b8f4e;
}

.reset-link {
  margin-top: 10px;
}

.failure-hint {
  max-width: 580px;
  margin: 0 auto 18px;
  padding: 12px 14px;
  border-radius: 10px;
  background: #fef0f0;
  color: #b25252;
  font-size: 13px;
  line-height: 1.7;
  text-align: left;
}

/* ========== 聊天界面 ========== */
.p2p-view.p2p-chat-mode {
  height: calc(100vh - 60px);
  overflow: hidden;
}

.chat-mode {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.chat-mode .hero {
  flex-shrink: 0;
}

.chat-card {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 250px);
  min-height: 480px;
  overflow: hidden;
}

.chat-mode .chat-card {
  flex: 1;
  height: auto;
  min-height: 0;
}

.chat-card :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.chat-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--p2p-border);
  background: #fff;
  flex-shrink: 0;
}

.peer-status {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 13px;
  color: #606266;
}

.peer-status strong {
  color: #303133;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #c0c4cc;
  flex-shrink: 0;
}

.status-dot.online {
  background: #67c23a;
  box-shadow: 0 0 0 3px rgba(103, 194, 58, 0.16);
}

.status-dot.warn {
  background: #e6a23c;
  box-shadow: 0 0 0 3px rgba(230, 162, 60, 0.16);
}

.status-sep {
  color: #c0c4cc;
}

.latency {
  padding: 1px 6px;
  border-radius: 99px;
  background: #f4f4f5;
  color: #909399;
  font-size: 11px;
}

.chat-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.lost-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  background: #fdf6ec;
  border-bottom: 1px solid #faecd8;
  color: #b88230;
  font-size: 12px;
  flex-shrink: 0;
}

.lost-banner span {
  flex: 1;
  line-height: 1.5;
}

.message-list {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 16px;
  background-color: #f7f9fc;
  background-image: radial-gradient(#dbe7f5 0.7px, transparent 0.7px);
  background-size: 18px 18px;
  -webkit-overflow-scrolling: touch;
}

.empty-chat {
  height: 100%;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--p2p-muted);
  text-align: center;
}

.empty-icon {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: #ecf5ff;
  color: var(--p2p-primary);
  margin-bottom: 12px;
}

.empty-chat h3 {
  margin: 0 0 6px;
  font-size: 16px;
  color: #303133;
}

.empty-chat p {
  margin: 0;
  font-size: 12px;
}

.message-row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  margin-bottom: 16px;
}

.message-row.mine {
  flex-direction: row-reverse;
}

.message-row.system {
  justify-content: center;
  margin-bottom: 12px;
}

.avatar {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: #e8f3ff;
  color: #337ecc;
  font-size: 13px;
  font-weight: 600;
  user-select: none;
}

.mine .avatar {
  background: var(--p2p-primary);
  color: #fff;
}

.bubble-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-width: min(78%, 560px);
  min-width: 0;
}

.mine .bubble-wrap {
  align-items: flex-end;
}

.meta {
  padding: 0 2px;
  font-size: 11px;
  color: #a8abb2;
}

.bubble {
  padding: 9px 12px;
  border: 1px solid var(--p2p-border);
  border-radius: 12px;
  background: #fff;
  color: #303133;
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.mine .bubble {
  background: var(--p2p-primary);
  border-color: var(--p2p-primary);
  color: #fff;
}

.system-line {
  max-width: 90%;
  padding: 3px 12px;
  border-radius: 99px;
  background: rgba(144, 147, 153, 0.12);
  color: #909399;
  font-size: 11px;
  line-height: 1.6;
  text-align: center;
}

.file-bubble {
  width: 100%;
  min-width: 260px;
}

.file-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.file-icon {
  flex-shrink: 0;
  font-size: 26px;
  color: var(--p2p-primary);
}

.mine .file-icon {
  color: rgba(255, 255, 255, 0.9);
}

.file-info {
  flex: 1;
  min-width: 0;
}

.file-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
}

.file-sub {
  margin-top: 2px;
  font-size: 11px;
  color: var(--p2p-muted);
}

.mine .file-sub {
  color: rgba(255, 255, 255, 0.78);
}

.mine .file-cancel {
  color: #ffe3e3;
}

.file-progress-bar {
  margin-top: 10px;
}

.file-bubble :deep(.el-progress-bar__outer) {
  background-color: #eef1f6;
}

.mine .file-bubble :deep(.el-progress-bar__outer) {
  background-color: rgba(255, 255, 255, 0.28);
}

.mine .file-bubble :deep(.el-progress-bar__inner) {
  background-color: #fff;
}

.file-progress {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: 5px;
  font-size: 11px;
  color: var(--p2p-muted);
}

.mine .file-progress {
  color: rgba(255, 255, 255, 0.8);
}

.file-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.file-saved {
  margin-top: 8px;
  font-size: 11px;
  color: #529b2e;
}

.mine .file-saved {
  color: #f0f9eb;
}

.file-error {
  margin-top: 8px;
  font-size: 11px;
  color: #f56c6c;
}

.mine .file-error {
  color: #ffe3e3;
}

.drop-overlay {
  position: absolute;
  inset: 10px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 2px dashed var(--p2p-primary);
  border-radius: 14px;
  background: rgba(64, 158, 255, 0.08);
  color: var(--p2p-primary);
  font-size: 14px;
  pointer-events: none;
}

.file-input {
  display: none;
}

.composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--p2p-border);
  background: #fff;
  flex-shrink: 0;
}

.attach-btn,
.send-btn {
  height: 38px;
  flex-shrink: 0;
  border-radius: 10px;
}

.attach-btn {
  width: 38px;
  padding: 0;
  font-size: 17px;
}

.send-btn {
  padding: 0 16px;
}

.mine .file-bubble :deep(.el-button.is-link) {
  color: #fff;
}

.composer-input {
  flex: 1;
  min-width: 0;
}

.composer-input :deep(.el-textarea__inner) {
  padding: 9px 11px;
  border-radius: 10px;
  box-shadow: none;
}

@media screen and (max-width: 768px) {
  .hero {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding: 16px;
  }

  .hero.compact {
    padding: 12px 16px;
  }

  .hero-badges {
    flex-direction: row;
    flex-wrap: wrap;
  }

  .hero .page-description {
    font-size: 12px;
  }

  .nickname-input {
    max-width: 100%;
  }

  .guide-grid {
    grid-template-columns: 1fr;
  }

  .p2p-view.p2p-chat-mode {
    height: calc(100vh - 48px);
  }

  .chat-card {
    height: calc(100vh - 230px);
    min-height: 400px;
  }

  .chat-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
  }

  .chat-tools {
    width: 100%;
    justify-content: flex-start;
  }

  .message-list {
    padding: 12px 10px;
  }

  .bubble-wrap {
    max-width: 84%;
  }

  .avatar {
    width: 28px;
    height: 28px;
    font-size: 12px;
  }

  .file-bubble {
    min-width: 0;
  }

  .file-name {
    max-width: 46vw;
  }

  .composer {
    padding: 8px;
  }

  .send-btn {
    padding: 0 12px;
  }

  .copy-row .el-input {
    min-width: 0;
  }
}
</style>
