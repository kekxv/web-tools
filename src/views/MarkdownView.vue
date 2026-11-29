<template>
  <section class="markdown-workspace" aria-label="Markdown 工作区">
    <div class="markdown-toolbar">
      <div class="toolbar-group">
        <input ref="fileInput" type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" hidden @change="openFile" />
        <el-button :icon="FolderOpened" @click="fileInput?.click()">打开文件</el-button>
        <el-button :icon="Document" @click="loadExample">载入示例</el-button>
      </div>
      <div class="toolbar-group view-controls">
        <div class="theme-control">
          <label for="markdown-theme">文档主题</label>
          <el-select id="markdown-theme" v-model="theme" aria-label="文档主题" class="theme-select" popper-class="markdown-theme-menu">
            <template #label="{ label, value }">
              <span class="theme-option"><span class="theme-swatch" :data-theme="value" aria-hidden="true"></span>{{ label }}</span>
            </template>
            <el-option v-for="(style, key) in markdownThemes" :key="key" :label="style.label" :value="key">
              <span class="theme-option"><span class="theme-swatch" :data-theme="key" aria-hidden="true"></span>{{ style.label }}</span>
            </el-option>
          </el-select>
        </div>
        <div class="pane-switch desktop-switch" role="group" aria-label="桌面布局">
          <button type="button" :aria-pressed="!desktopPreviewOnly" @click="desktopPreviewOnly = false">
            <el-icon aria-hidden="true"><Grid /></el-icon>双栏
          </button>
          <button type="button" :aria-pressed="desktopPreviewOnly" @click="desktopPreviewOnly = true">
            <el-icon aria-hidden="true"><View /></el-icon>仅预览
          </button>
        </div>
      </div>
      <div class="toolbar-group export-controls">
        <el-button :icon="Download" :disabled="!canExport" :loading="exporting === 'word'" @click="exportWord">导出 Word</el-button>
        <el-button type="primary" :icon="Printer" :disabled="!canExport" :loading="exporting === 'pdf'" @click="exportPdf">导出 PDF</el-button>
      </div>
    </div>

    <p v-if="errorMessage" class="markdown-notice error" role="alert">{{ errorMessage }}</p>
    <p v-else-if="preview?.issues.length && !rendering" class="markdown-notice" role="status">
      有 {{ preview.issues.length }} 处公式或图表无法渲染，预览中保留了原文。
    </p>

    <div class="pane-switch mobile-tabs" role="group" aria-label="切换编辑和预览">
      <button type="button" :aria-pressed="activePane === 'editor'" @click="activePane = 'editor'">编辑</button>
      <button type="button" :aria-pressed="activePane === 'preview'" @click="activePane = 'preview'">预览</button>
    </div>

    <div class="markdown-panes" :data-active="activePane" :class="{ 'desktop-preview-only': desktopPreviewOnly }">
      <div class="markdown-pane editor-pane">
        <div class="pane-bar">
          <label for="markdown-source"><el-icon aria-hidden="true"><EditPen /></el-icon>Markdown</label>
          <span v-if="fileName" class="file-name" :title="fileName">{{ fileName }}</span>
        </div>
        <textarea id="markdown-source" v-model="source" placeholder="输入或粘贴 Markdown…" spellcheck="false"></textarea>
      </div>
      <div class="markdown-pane preview-pane">
        <div class="pane-bar">
          <span class="pane-label"><el-icon aria-hidden="true"><View /></el-icon>实时预览</span>
          <span v-if="rendering" role="status">渲染中…</span>
        </div>
        <div class="preview-body" :aria-busy="rendering">
          <p v-if="!source.trim()" class="empty-preview">输入 Markdown 后在这里查看效果。</p>
          <div v-show="source.trim()" ref="previewHost" class="preview-document"></div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { Document, Download, EditPen, FolderOpened, Grid, Printer, View } from '@element-plus/icons-vue'
import { markdownThemes, renderMarkdown, type MarkdownPreview, type MarkdownTheme } from '../utils/markdown'
import { printMarkdown } from '../utils/markdown-pdf'
import '../assets/markdown-content.css'

const example = [
  '# 项目进度',
  '',
  '跟踪任务、绘制流程图，并用公式说明指标。',
  '',
  '## 任务清单',
  '',
  '- [x] 整理需求',
  '- [ ] 完成测试',
  '',
  '| 模块 | 已完成 | 计划 |',
  '| :--- | ---: | ---: |',
  '| 编辑器 | 8 | 10 |',
  '| 导出 | 6 | 10 |',
  '',
  '## 发布流程',
  '',
  '```mermaid',
  'flowchart LR',
  '  A[提交草稿] --> B{审核通过？}',
  '  B -->|是| C[发布]',
  '  B -->|否| D[修订]',
  '  D --> B',
  '```',
  '',
  '## 每周完成量',
  '',
  '```mermaid',
  'xychart-beta',
  '  x-axis ["第 1 周", "第 2 周", "第 3 周", "第 4 周"]',
  '  y-axis "任务数" 0 --> 10',
  '  bar [3, 7, 5, 9]',
  '```',
  '',
  '## 完成率',
  '',
  String.raw`行内公式如 $n = 20$，也可以单独展示计算过程。`,
  '',
  '$$',
  String.raw`r = \frac{8 + 6}{20} \times 100\% = 70\%`,
  '$$',
].join('\n')

const source = ref(example)
const theme = ref<MarkdownTheme>('github')
const fileName = ref('')
const preview = shallowRef<MarkdownPreview>()
const previewHost = ref<HTMLElement>()
const fileInput = ref<HTMLInputElement>()
const rendering = ref(true)
const exporting = ref<'word' | 'pdf'>()
const activePane = ref<'editor' | 'preview'>('editor')
const desktopPreviewOnly = ref(false)
const errorMessage = ref('')
const canExport = computed(() => !!source.value.trim() && !!preview.value && !rendering.value && !exporting.value)

let revision = 0
let timer: ReturnType<typeof setTimeout> | undefined

watch([source, theme], ([value, selectedTheme]) => {
  const current = ++revision
  clearTimeout(timer)
  errorMessage.value = ''
  rendering.value = true
  timer = setTimeout(async () => {
    try {
      const rendered = await renderMarkdown(value, selectedTheme)
      if (current !== revision) return
      preview.value = rendered
      previewHost.value?.replaceChildren(rendered.content)
    } catch {
      if (current !== revision) return
      preview.value = undefined
      previewHost.value?.replaceChildren()
      errorMessage.value = 'Markdown 渲染失败，请修改内容后重试。'
    } finally {
      if (current === revision) rendering.value = false
    }
  }, 180)
}, { immediate: true, flush: 'sync' })

onBeforeUnmount(() => {
  revision++
  clearTimeout(timer)
})

async function openFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const previousSource = source.value
  try {
    const value = await file.text()
    if (source.value !== previousSource) return
    source.value = value
    fileName.value = file.name
    activePane.value = 'editor'
    desktopPreviewOnly.value = false
    errorMessage.value = ''
  } catch {
    errorMessage.value = '无法读取文件，请重新选择。'
  }
}

function loadExample() {
  source.value = example
  fileName.value = ''
  activePane.value = 'editor'
  desktopPreviewOnly.value = false
  errorMessage.value = ''
}

function documentTitle(content: HTMLElement) {
  const title = fileName.value.replace(/\.[^.]+$/, '') || content.querySelector('h1')?.textContent || 'Markdown 文档'
  return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 100) || 'Markdown 文档'
}

async function exportWord() {
  const content = preview.value?.content
  if (!canExport.value || !content) return
  const title = documentTitle(content)
  const selectedTheme = theme.value
  exporting.value = 'word'
  errorMessage.value = ''
  try {
    const { createWordDocument } = await import('../utils/markdown-word')
    const { blob, missingImages } = await createWordDocument(content, title, selectedTheme)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${title}.docx`
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    if (missingImages.length) {
      errorMessage.value = `Word 已下载。有 ${missingImages.length} 张图片无法嵌入，文档中保留了图片说明。`
    }
  } catch {
    errorMessage.value = 'Word 导出失败，请重试。'
  } finally {
    exporting.value = undefined
  }
}

async function exportPdf() {
  const content = preview.value?.content
  if (!canExport.value || !content) return
  exporting.value = 'pdf'
  errorMessage.value = ''
  try {
    await printMarkdown(content, documentTitle(content))
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : 'PDF 导出失败，请重试。'
  } finally {
    exporting.value = undefined
  }
}
</script>

<style scoped>
.markdown-workspace {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  gap: 14px;
  padding: clamp(12px, 2vw, 28px);
  max-width: 1640px;
  margin: 0 auto;
  color: #182239;
}

.markdown-toolbar, .toolbar-group, .pane-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.markdown-toolbar {
  justify-content: space-between;
  gap: 12px 18px;
  padding: 12px;
  background: #fff;
  border: 1px solid #e0e7ef;
  border-radius: 14px;
  box-shadow: 0 2px 8px #2035520a;
}

.toolbar-group .el-button {
  margin: 0;
  border-radius: 8px;
}

.theme-control {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #475569;
  font-size: 13px;
}

.theme-select { width: 146px; }

.theme-select :deep(.el-select__wrapper) {
  border-radius: 8px;
  min-height: 34px;
  background: #f8fafc;
}

:global(.markdown-theme-menu .el-select-dropdown__item) {
  height: 36px;
  display: flex;
  align-items: center;
}

.theme-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.theme-swatch {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  border: 1px solid #0002;
  border-radius: 50%;
  background: linear-gradient(135deg, #f6f8fa 50%, #0969da 50%);
}

.theme-swatch[data-theme='github-dark'] { background: linear-gradient(135deg, #0d1117 50%, #58a6ff 50%); }
.theme-swatch[data-theme='forest'] { background: linear-gradient(135deg, #eaf4e8 50%, #17653e 50%); }
.theme-swatch[data-theme='editorial'] { background: linear-gradient(135deg, #fcf8ee 50%, #824124 50%); }

.pane-switch {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background: #edf2f7;
}

.pane-switch button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 0;
  border-radius: 6px;
  min-height: 29px;
  padding: 3px 9px;
  background: transparent;
  color: #475569;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

.pane-switch button:hover { color: #154b85; }
.pane-switch button:focus-visible { outline: 2px solid #409eff; outline-offset: 1px; }

.pane-switch button[aria-pressed='true'] {
  background: #fff;
  color: #154b85;
  box-shadow: 0 1px 4px #20355220;
}

.markdown-panes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
}

.markdown-pane {
  min-width: 0;
  background: #fff;
  border: 1px solid #e0e7ef;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: 0 4px 18px #20355209;
}

.pane-bar {
  justify-content: space-between;
  min-height: 45px;
  padding: 8px 14px;
  background: #f8fafc;
  border-bottom: 1px solid #e0e7ef;
  font-size: 13px;
  font-weight: 600;
}

.pane-bar label, .pane-label { display: inline-flex; align-items: center; gap: 7px; }
.pane-bar span:nth-child(2) { color: #536478; font-size: 12px; font-weight: 400; }
.file-name { max-width: 60%; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.markdown-pane textarea, .preview-body { height: max(400px, calc(100dvh - 210px)); width: 100%; }
.markdown-pane textarea {
  display: block;
  resize: none;
  border: 0;
  padding: 16px;
  color: #182239;
  background: #fcfdff;
  tab-size: 2;
  font: 14px/1.7 'IBM Plex Mono', Consolas, monospace;
}
.markdown-pane textarea:focus-visible { outline: 2px solid #409eff; outline-offset: -2px; }
.preview-body { overflow: auto; background: #eef3f9; }
.preview-document { min-height: 100%; display: grid; }
.preview-document :deep(.markdown-content), .empty-preview { min-width: 0; padding: clamp(14px, 2.5vw, 34px); }
.empty-preview { margin: 0; color: #536478; }
.markdown-notice { margin: 0; padding: 8px 12px; color: #70421a; background: #fff3df; border-radius: 6px; font-size: 14px; }
.markdown-notice.error { color: #8f2828; background: #fff1f0; }
.mobile-tabs { display: none; }

@media (min-width: 769px) {
  .desktop-preview-only { grid-template-columns: minmax(0, 1fr); }
  .desktop-preview-only .editor-pane { display: none; }
  .desktop-preview-only .preview-document :deep(.markdown-content) {
    width: min(100%, 920px);
    margin-inline: auto;
    padding: clamp(24px, 4vw, 52px);
  }
}

@media (max-width: 768px) {
  .markdown-panes { display: block; }
  .mobile-tabs { display: flex; gap: 8px; }
  .mobile-tabs button { flex: 1; min-height: 34px; }
  .desktop-switch { display: none; }
  .markdown-toolbar { row-gap: 10px; }
  [data-active='editor'] .preview-pane, [data-active='preview'] .editor-pane { display: none; }
  .markdown-pane textarea, .preview-body { height: max(350px, calc(100dvh - 220px)); }
}
</style>
