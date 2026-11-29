import contentStyles from '../assets/markdown-content.css?raw'
import { a4Page } from './markdown-page'

export async function printMarkdown(content: HTMLElement, title: string) {
  const preview = window.open('', '_blank')
  if (!preview) throw new Error('浏览器拦截了打印窗口，请允许弹出窗口后重试。')
  preview.opener = null

  const doc = preview.document
  doc.documentElement.lang = 'zh-CN'
  doc.title = title
  const base = doc.createElement('base')
  base.href = document.baseURI
  doc.head.append(base)

  const styles = doc.createElement('style')
  const { heightMm, marginMm } = a4Page
  styles.textContent = `${contentStyles}
    @page { size: A4; margin: ${marginMm}mm; }
    body { margin: 0; color: #182239; font: 14px/1.65 system-ui, sans-serif; }
    @media screen {
      body { margin: 28px auto; padding: 0 20px; max-width: 176mm; }
      button { cursor: pointer; margin-bottom: 20px; padding: 8px 16px; }
    }
    @media print {
      .markdown-print-button { display: none; }
      .markdown-content { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      .markdown-content h1, .markdown-content h2, .markdown-content h3,
      .markdown-content h4, .markdown-content h5, .markdown-content h6 { break-after: avoid; }
      .markdown-content p, .markdown-content li { orphans: 3; widows: 3; }
      .markdown-content .markdown-figure, .markdown-content tr { break-inside: avoid; }
      .markdown-content img { max-height: ${heightMm - 2 * marginMm - 8}mm; width: auto; object-fit: contain; }
      .markdown-content thead { display: table-header-group; }
    }`
  doc.head.append(styles)

  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'markdown-print-button'
  button.textContent = '打印 / 另存为 PDF'
  button.disabled = true
  button.addEventListener('click', () => preview.print())
  const documentContent = doc.importNode(content, true)
  doc.body.replaceChildren(button, documentContent)

  // Wait for both generated figures and Markdown images before getting the print layout.
  let timeout: number | undefined
  await Promise.race([
    Promise.allSettled([...documentContent.querySelectorAll('img')].map((image) => image.decode())),
    new Promise<void>((resolve) => { timeout = window.setTimeout(resolve, 8000) }),
  ])
  window.clearTimeout(timeout)
  if (preview.closed) return
  button.disabled = false
  preview.focus()
  preview.print()
}
