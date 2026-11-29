import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../utils/markdown'
import { fitImageToPage } from '../utils/markdown-page'

describe('Markdown rendering', () => {
  it('renders tables, task lists and formatted text while treating raw HTML as text', async () => {
    const { content } = await renderMarkdown(
      '# 标题\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] **完成**\n\n<script>ignored</script>',
    )
    expect(content.querySelector('h1')?.textContent).toBe('标题')
    expect(content.querySelector('tbody td')?.textContent).toBe('1')
    expect(content.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true)
    expect(content.querySelector('strong')?.textContent).toBe('完成')
    expect(content.querySelector('script')).toBeNull()
    expect(content.textContent).toContain('<script>ignored</script>')
  })

  it('renders inline and display math and keeps math inside code fences as text', async () => {
    const { content, issues } = await renderMarkdown(
      '面积 $x^2$。\n\n$$\n\\frac{1}{2}\n$$\n\n```text\n$x^2$\n```',
    )
    expect(issues).toEqual([])
    expect(content.querySelector('p img.markdown-math')?.getAttribute('alt')).toBe('x^2')
    expect(content.querySelector('figure img.markdown-math')?.getAttribute('alt')).toBe('\\frac{1}{2}')
    expect(content.querySelector('pre code')?.textContent).toBe('$x^2$\n')
  })

  it('keeps an invalid formula visible and renders the rest of the document', async () => {
    const { content, issues } = await renderMarkdown('坏公式 $\\notARealCommand$\n\n下一段')
    expect(issues).toHaveLength(1)
    expect(content.textContent).toContain('下一段')
    expect(content.querySelector('.markdown-error code')?.textContent).toBe('\\notARealCommand')
  })
})

describe('printable image size', () => {
  it('fits tall and wide drawings into one page without changing their proportions', () => {
    expect(fitImageToPage(600, 2400, 650, 960)).toEqual({ width: 240, height: 960 })
    expect(fitImageToPage(1300, 120, 650, 960)).toEqual({ width: 650, height: 60 })
    expect(fitImageToPage(100, 80, 650, 960)).toEqual({ width: 100, height: 80 })
  })
})

it('generates a Word package from the rendered document', async () => {
  const { createWordDocument } = await import('../utils/markdown-word')
  const { content } = await renderMarkdown('# 试验\n\n> **引用**\n\n3. 首项\n4. 第二项\n\n| A | B |\n|---|---|\n| C | D |')
  const { blob, missingImages } = await createWordDocument(content, '试验')
  expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  expect(blob.size).toBeGreaterThan(1000)
  expect(missingImages).toEqual([])
})
