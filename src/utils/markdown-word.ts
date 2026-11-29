import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat,
  Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
  convertMillimetersToTwip,
  type ILevelsOptions, type IParagraphOptions, type IRunOptions, type ParagraphChild,
} from 'docx'
import { a4Page, fitImageToPage } from './markdown-page'
import type { MarkdownTheme } from './markdown'

type Block = Paragraph | Table
type Flow = { indent: number; quote?: boolean }

const pxPerMm = 96 / 25.4
const pageWidth = Math.floor((a4Page.widthMm - 2 * a4Page.marginMm) * pxPerMm)
const pageHeight = Math.floor((a4Page.heightMm - 2 * a4Page.marginMm) * pxPerMm) - 24
const headings = [
  HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6,
]

const githubWordStyle = {
  text: '1F2328', heading: '1F2328', muted: '59636E', border: 'D1D9E0',
  surface: 'F6F8FA', link: '0969DA', font: 'Calibri',
}
const wordStyles: Record<MarkdownTheme, typeof githubWordStyle> = {
  github: githubWordStyle,
  'github-dark': githubWordStyle,
  forest: {
    text: '20392D', heading: '185438', muted: '4A6355', border: 'C5DAC9',
    surface: 'EAF4E8', link: '17653E', font: 'Calibri',
  },
  editorial: {
    text: '332820', heading: '4B301E', muted: '65564B', border: 'D6C6AF',
    surface: 'F0E7D8', link: '824124', font: 'Georgia',
  },
}

async function embedImage(element: HTMLImageElement, maxWidth: number) {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = element.src
  await image.decode()
  const size = fitImageToPage(image.naturalWidth, image.naturalHeight, maxWidth, pageHeight)

  // Rasterize at twice the display resolution to retain legibility in Word.
  const canvas = document.createElement('canvas')
  canvas.width = size.width * 2
  canvas.height = size.height * 2
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法读取图片。')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('无法转换图片。')
  return new ImageRun({
    type: 'png',
    data: new Uint8Array(await blob.arrayBuffer()),
    transformation: size,
    altText: { name: element.alt || '图片', description: element.alt, title: element.alt },
  })
}

export async function createWordDocument(content: HTMLElement, title: string, theme: MarkdownTheme = 'github') {
  const palette = wordStyles[theme]
  const numbering: { reference: string; levels: ILevelsOptions[] }[] = []
  const missingImages: string[] = []

  async function inlines(nodes: Iterable<Node>, maxWidth: number, style: IRunOptions = {}): Promise<ParagraphChild[]> {
    const result: ParagraphChild[] = []
    for (const node of nodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        result.push(new TextRun({ ...style, text: node.textContent?.replace(/\s+/g, ' ') }))
        continue
      }
      if (!(node instanceof HTMLElement)) continue
      switch (node.tagName) {
        case 'IMG':
          try {
            result.push(await embedImage(node as HTMLImageElement, maxWidth))
          } catch {
            const label = (node as HTMLImageElement).alt || '图片'
            missingImages.push(label)
            result.push(new TextRun({ ...style, text: `[${label}]` }))
          }
          break
        case 'BR':
          result.push(new TextRun({ break: 1 }))
          break
        case 'INPUT':
          result.push(new TextRun((node as HTMLInputElement).checked ? '☒ ' : '☐ '))
          break
        case 'A': {
          const link = (node as HTMLAnchorElement).href
          const children = await inlines(node.childNodes, maxWidth, { ...style, style: 'Hyperlink', color: palette.link })
          result.push(new ExternalHyperlink({ link, children }))
          break
        }
        default: {
          const formats: Record<string, IRunOptions> = {
            STRONG: { bold: true }, EM: { italics: true }, S: { strike: true },
            CODE: { font: 'Consolas', shading: { fill: palette.surface } },
          }
          result.push(...await inlines(node.childNodes, maxWidth, { ...style, ...formats[node.tagName] }))
        }
      }
    }
    return result
  }

  async function textParagraph(nodes: Iterable<Node>, flow: Flow, options: IParagraphOptions = {}) {
    const width = Math.max(40, pageWidth - flow.indent / 15 - (options.numbering ? 12 : 0))
    return new Paragraph({
      indent: { left: flow.indent },
      ...(flow.quote && { border: { left: { style: BorderStyle.SINGLE, size: 15, space: 6, color: palette.border } } }),
      ...options,
      children: await inlines(nodes, width, flow.quote ? { color: palette.muted } : {}),
    })
  }

  async function listBlocks(list: HTMLElement, flow: Flow): Promise<Block[]> {
    const ordered = list.tagName === 'OL'
    const reference = `markdown-list-${numbering.length}`
    numbering.push({
      reference,
      levels: [{
        level: 0,
        format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
        text: ordered ? '%1.' : '•',
        start: ordered ? (list as HTMLOListElement).start : 1,
        style: { paragraph: { indent: { left: flow.indent + 360, hanging: 240 } } },
      }],
    })

    const result: Block[] = []
    const childFlow = { ...flow, indent: flow.indent + 360 }
    for (const item of list.children) {
      const options = item.classList.contains('task-list-item') && !ordered
        ? { indent: { left: childFlow.indent } }
        : { indent: { left: childFlow.indent, hanging: 240 }, numbering: { reference, level: 0 } }
      let firstParagraph = true
      let inlineNodes: Node[] = []
      const flush = async () => {
        if (inlineNodes.length === 0 || inlineNodes.every((node) => !node.textContent?.trim() && node.nodeType === Node.TEXT_NODE)) return
        result.push(await textParagraph(inlineNodes, childFlow, firstParagraph ? options : {}))
        firstParagraph = false
        inlineNodes = []
      }
      for (const child of item.childNodes) {
        if (child instanceof HTMLElement && /^(P|UL|OL|BLOCKQUOTE|PRE|FIGURE|TABLE|HR|H[1-6])$/.test(child.tagName)) {
          await flush()
          if (firstParagraph) {
            result.push(await textParagraph(child.tagName === 'P' ? child.childNodes : [], childFlow, options))
            firstParagraph = false
            if (child.tagName === 'P') continue
          }
          result.push(...await blocks([child], childFlow))
        } else {
          inlineNodes.push(child)
        }
      }
      await flush()
      if (firstParagraph) result.push(await textParagraph([], childFlow, options))
    }
    return result
  }

  async function wordTable(table: HTMLTableElement, flow: Flow) {
    const rows: TableRow[] = []
    const tableWidth = Math.max(600, pageWidth * 15 - flow.indent)
    const columnCount = Math.max(1, ...Array.from(table.rows, (row) => row.cells.length))
    for (const row of table.rows) {
      const header = row.parentElement?.tagName === 'THEAD'
      const cells: TableCell[] = []
      for (const cell of row.cells) {
        const alignment = cell.style.textAlign === 'center' ? AlignmentType.CENTER
          : cell.style.textAlign === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT
        cells.push(new TableCell({
          ...(header && { shading: { fill: palette.surface } }),
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
          children: [new Paragraph({
            alignment,
            children: await inlines(cell.childNodes, Math.max(24, tableWidth / (15 * columnCount) - 14), { bold: header }),
          })],
        }))
      }
      rows.push(new TableRow({ tableHeader: header, children: cells }))
    }
    return new Table({
      width: { size: tableWidth, type: WidthType.DXA },
      indent: { size: flow.indent, type: WidthType.DXA },
      rows,
    })
  }

  async function blocks(elements: Iterable<Element>, flow: Flow): Promise<Block[]> {
    const result: Block[] = []
    for (const element of elements) {
      const children = element.childNodes
      switch (element.tagName) {
        case 'UL':
        case 'OL':
          result.push(...await listBlocks(element as HTMLElement, flow))
          break
        case 'TABLE':
          result.push(await wordTable(element as HTMLTableElement, flow))
          break
        case 'BLOCKQUOTE':
          result.push(...await blocks(element.children, { indent: flow.indent + 260, quote: true }))
          break
        case 'FIGURE':
          result.push(await textParagraph(children, flow, {
            alignment: AlignmentType.CENTER,
            keepLines: true,
            spacing: { before: 100, after: 100 },
          }))
          break
        case 'PRE':
          result.push(new Paragraph({
            indent: { left: flow.indent },
            shading: { fill: palette.surface },
            children: (element.textContent ?? '').replace(/\n$/, '').split('\n').map((text, index) =>
              new TextRun({ text, break: index === 0 ? 0 : 1, font: 'Consolas', size: 20 }),
            ),
          }))
          break
        case 'HR':
          result.push(new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: palette.border } },
          }))
          break
        default: {
          const heading = /^H[1-6]$/.test(element.tagName) ? headings[Number(element.tagName[1]) - 1] : undefined
          result.push(await textParagraph(children, flow, {
            ...(heading && { heading, keepNext: true, keepLines: true }),
            ...(element.childElementCount === 1 && element.firstElementChild?.tagName === 'IMG' && { keepLines: true }),
          }))
        }
      }
    }
    return result
  }

  const children = await blocks(content.children, { indent: 0 })
  const margin = convertMillimetersToTwip(a4Page.marginMm)
  const word = new Document({
    title,
    numbering: { config: numbering },
    styles: {
      default: {
        document: {
          run: { font: { ascii: palette.font, hAnsi: palette.font, eastAsia: 'Microsoft YaHei' }, size: 22, color: palette.text },
          paragraph: { spacing: { after: 100, line: 300 } },
        },
        heading1: { run: { size: 38, bold: true, font: palette.font, color: palette.heading } },
        heading2: { run: { size: 30, bold: true, font: palette.font, color: palette.heading } },
        heading3: { run: { size: 26, bold: true, font: palette.font, color: palette.heading } },
        heading4: { run: { font: palette.font, color: palette.heading } },
        heading5: { run: { font: palette.font, color: palette.heading } },
        heading6: { run: { font: palette.font, color: palette.muted } },
      },
    },
    sections: [{
      properties: { page: {
        size: { width: convertMillimetersToTwip(a4Page.widthMm), height: convertMillimetersToTwip(a4Page.heightMm) },
        margin: { top: margin, bottom: margin, left: margin, right: margin },
      } },
      children,
    }],
  })

  return { blob: await Packer.toBlob(word), missingImages }
}
