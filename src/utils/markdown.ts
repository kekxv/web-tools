import MarkdownIt from 'markdown-it'
import { tasklist } from '@mdit/plugin-tasklist'
import { tex } from '@mdit/plugin-tex'

const markdown = new MarkdownIt({ html: false, linkify: true })
markdown.use(tasklist, { label: false })
markdown.use(tex, {
  delimiters: 'all',
  mathFence: true,
  render(source, display) {
    const tag = display ? 'figure' : 'span'
    return `<${tag} data-markdown-math="${display}" class="${display ? 'markdown-figure' : ''}"><code>${markdown.utils.escapeHtml(source.trim())}</code></${tag}>`
  },
})

const defaultFence = markdown.renderer.rules.fence!
markdown.renderer.rules.fence = (tokens, index, options, env, renderer) => {
  const token = tokens[index]
  if (token.info.trim().split(/\s+/)[0].toLowerCase() === 'mermaid') {
    return `<figure class="markdown-figure" data-markdown-diagram><code>${markdown.utils.escapeHtml(token.content.trim())}</code></figure>\n`
  }
  return defaultFence(tokens, index, options, env, renderer)
}

export interface MarkdownPreview {
  content: HTMLElement
  issues: string[]
}
export const markdownThemes = {
  github: { label: 'GitHub 浅色', diagram: 'default' },
  'github-dark': { label: 'GitHub 深色', diagram: 'dark' },
  forest: { label: '森林', diagram: 'forest' },
  editorial: { label: '书刊', diagram: 'neutral' },
} as const

export type MarkdownTheme = keyof typeof markdownThemes

let diagramId = 0
let mermaidModule: Promise<typeof import('mermaid')['default']> | undefined
let diagramQueue: Promise<unknown> = Promise.resolve()

function renderDiagram(source: string, theme: MarkdownTheme) {
  if (/^\s*---(?:\r?\n|$)|%%\s*\{/.test(source)) {
    throw new Error('请直接使用 Mermaid 图表语法，移除头部配置或初始化指令。')
  }
  // Mermaid's configuration is global. Keep each theme setting and render together.
  const render = diagramQueue.then(async () => {
    mermaidModule ??= import('mermaid').then(({ default: mermaid }) => mermaid).catch((error) => {
      mermaidModule = undefined
      throw error
    })
    const mermaid = await mermaidModule
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      suppressErrorRendering: true,
      htmlLabels: false,
      theme: markdownThemes[theme].diagram,
    })
    const mount = document.createElement('div')
    mount.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none'
    document.body.append(mount)
    try {
      const { svg } = await mermaid.render(`markdown-mermaid-${++diagramId}`, source, mount)
      return svg
    } finally {
      mount.remove()
    }
  })
  diagramQueue = render.catch(() => {})
  return render
}

function svgImage(markup: string, alt: string, background?: string) {
  const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement
  if (svg.localName !== 'svg') throw new Error('无法生成 SVG。')
  const [viewX, viewY, viewWidth, viewHeight] = (svg.getAttribute('viewBox') ?? '').trim().split(/[,\s]+/).map(Number)
  const width = svg.hasAttribute('viewBox') && !/^\d+$/.test(svg.getAttribute('width') ?? '')
    ? Math.ceil(viewWidth)
    : Number(svg.getAttribute('width'))
  const height = svg.hasAttribute('viewBox') && !/^\d+$/.test(svg.getAttribute('height') ?? '')
    ? Math.ceil(viewHeight)
    : Number(svg.getAttribute('height'))
  if (!(width > 0 && height > 0)) throw new Error('无法确定图像尺寸。')

  // Load generated SVGs as images so their styles and links stay isolated from the host page.
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.removeAttribute('style')
  svg.setAttribute('color', '#182239')
  if (background) {
    const rect = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'rect')
    rect.setAttribute('x', String(viewX || 0))
    rect.setAttribute('y', String(viewY || 0))
    rect.setAttribute('width', String(viewWidth || width))
    rect.setAttribute('height', String(viewHeight || height))
    rect.setAttribute('fill', background)
    svg.prepend(rect)
  }
  const image = document.createElement('img')
  image.width = width
  image.height = height
  image.alt = alt
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`
  return image
}

export async function renderMarkdown(source: string, theme: MarkdownTheme = 'github'): Promise<MarkdownPreview> {
  const content = document.createElement('article')
  content.className = 'markdown-content'
  content.dataset.markdownTheme = theme
  content.innerHTML = markdown.render(source)
  for (const table of content.querySelectorAll('table')) {
    // Reserve room for short labels without letting a wide table fill every column with unbreakable text.
    const compactLength = Math.min(14, Math.floor(48 / (table.rows[0]?.cells.length || 1)))
    for (const cell of table.querySelectorAll('th, td')) {
      const text = cell.textContent?.trim() ?? ''
      if (text.replace(/[^\u0000-\u00ff]/gu, 'aa').length <= compactLength) {
        cell.classList.add('markdown-table-compact')
      }
    }
  }
  const blocks = [...content.querySelectorAll<HTMLElement>('[data-markdown-diagram], [data-markdown-math]')]
  const issues: string[] = []
  for (const block of blocks) {
    const source = block.textContent ?? ''
    const isMath = block.hasAttribute('data-markdown-math')
    try {
      const formula = isMath ? await import('./markdown-math') : undefined
      const svg = formula
        ? formula.renderFormula(source, block.dataset.markdownMath === 'true')
        : await renderDiagram(source, theme)
      const image = svgImage(svg, isMath ? source : 'Mermaid 图表', !isMath && theme === 'github-dark' ? '#0d1117' : undefined)
      image.className = isMath ? 'markdown-math' : 'markdown-diagram'
      block.replaceChildren(image)
      block.removeAttribute('data-markdown-math')
      block.removeAttribute('data-markdown-diagram')
      continue
    } catch (error) {
      const message = isMath ? '公式无法渲染' : 'Mermaid 图表无法渲染'
      block.classList.add('markdown-error')
      block.title = error instanceof Error ? error.message : message
      block.prepend(`${message}：`)
      issues.push(message)
    }
  }
  return { content, issues }
}
