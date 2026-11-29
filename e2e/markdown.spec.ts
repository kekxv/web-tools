import { expect, test } from '@playwright/test'

test('the built-in Markdown example renders its diagrams and formulas in the browser', async ({ page }) => {
  await page.goto('/#/markdown')
  const preview = page.locator('.preview-body')
  await expect(preview).toHaveAttribute('aria-busy', 'false')
  const errors = preview.locator('.markdown-error')
  expect(await errors.evaluateAll((blocks) => blocks.map((block) => block.getAttribute('title')))).toEqual([])
  await expect(page.getByText('预览中保留了原文')).toHaveCount(0)
  await expect(preview.locator('img.markdown-diagram')).toHaveCount(2)
  await expect(preview.locator('img.markdown-math')).toHaveCount(2)
  await preview.locator('img').evaluateAll(async (images) => {
    await Promise.all(images.map((image) => (image as HTMLImageElement).decode()))
  })
})

test('document themes style the whole Markdown preview and carry into the PDF window', async ({ page }) => {
  await page.goto('/#/markdown')
  const source = page.getByRole('textbox', { name: 'Markdown' })
  const original = await source.inputValue()
  const markdown = `${original}\n\n> 引用 [链接](https://example.com)\n\n\`\`\`text\n代码\n\`\`\`\n`
  await source.fill(markdown)
  const preview = page.locator('.markdown-content')
  const theme = page.getByRole('combobox', { name: '文档主题' })
  const themeControl = page.locator('.theme-select')
  await themeControl.click()
  await page.getByRole('option', { name: 'GitHub 浅色', exact: true }).click()
  await expect(preview.locator('h1')).toHaveCSS('border-bottom-width', '1px')
  await expect(preview.locator('pre')).toHaveCSS('background-color', 'rgb(246, 248, 250)')

  await themeControl.click()
  await page.getByRole('option', { name: 'GitHub 深色', exact: true }).click()
  await expect(preview).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await expect(preview.locator('p').first()).toHaveCSS('color', 'rgb(240, 246, 252)')
  await expect(preview.locator('thead th').first()).toHaveCSS('border-top-color', 'rgb(61, 68, 77)')
  await expect(preview.locator('pre')).toHaveCSS('background-color', 'rgb(21, 27, 35)')
  await expect(preview.locator('blockquote')).toHaveCSS('color', 'rgb(145, 152, 161)')
  await expect(preview.locator('a')).toHaveCSS('color', 'rgb(88, 166, 255)')
  await expect(preview.locator('img.markdown-diagram')).toHaveCount(2)
  await expect(preview.locator('img.markdown-math')).toHaveCount(2)
  await expect(source).toHaveValue(markdown)

  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: '导出 PDF' }).click(),
  ])
  await popup.emulateMedia({ media: 'print' })
  await expect(popup.locator('.markdown-content')).toHaveCSS('background-color', 'rgb(13, 17, 23)')
  await expect(popup.locator('.markdown-figure').first()).toHaveCSS('break-inside', 'avoid')

  await theme.press('ArrowDown')
  await expect(theme).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('option', { name: '书刊', exact: true }).click()
  await expect(preview.locator('h1')).toHaveCSS('font-family', /Georgia/)
})

test('keeps short table labels and IDs on one line in preview and print', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 820 })
  await page.goto('/#/markdown')
  await page.getByRole('textbox', { name: 'Markdown' }).fill([
    '| 功能域 | 编号 | 核心需求说明 |',
    '| --- | --- | --- |',
    '| **任务调度** | FR-01 | **前置在线检查**：点击打印前自动校验调度服务、打印机与扫描仪在线及可用状态。 |',
    '| **任务调度** | FR-02 | **全链路幂等**：同一 `request_id` 仅允许执行一次物理打印与一次业务数据推送。 |',
  ].join('\n'))

  const table = page.locator('.markdown-content table')
  await expect(table.getByText('FR-01')).toBeVisible()
  const lineCount = async (text: string, scope = table) =>
    scope.getByText(text, { exact: true }).first().evaluate((node) => {
      const range = node.ownerDocument.createRange()
      range.selectNodeContents(node)
      return new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => rect.bottom)).size
    })

  expect(await lineCount('功能域')).toBe(1)
  expect(await lineCount('任务调度')).toBe(1)
  expect(await lineCount('FR-01')).toBe(1)
  expect(await lineCount('前置在线检查：点击打印前自动校验调度服务、打印机与扫描仪在线及可用状态。')).toBeGreaterThan(1)

  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: '导出 PDF' }).click(),
  ])
  await popup.emulateMedia({ media: 'print' })
  const printTable = popup.locator('.markdown-content table')
  expect(await lineCount('任务调度', printTable)).toBe(1)
  expect(await lineCount('FR-01', printTable)).toBe(1)

  await page.setViewportSize({ width: 390, height: 820 })
  await page.getByRole('button', { name: '预览', exact: true }).click()
  expect(await lineCount('FR-01')).toBe(1)
  expect(await page.locator('.preview-body').evaluate((pane) => pane.scrollWidth - pane.clientWidth)).toBe(0)
})

test('desktop preview mode expands the document and preserves the editor contents', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/markdown')
  const editor = page.getByRole('textbox', { name: 'Markdown' })
  await editor.fill('# 桌面预览\n\n保留编辑内容')
  const heading = page.getByRole('heading', { name: '桌面预览' })
  await expect(heading).toBeVisible()
  const previewPane = page.locator('.preview-pane')
  const splitWidth = await previewPane.evaluate((pane) => pane.clientWidth)
  const previewOnly = page.getByRole('button', { name: '仅预览', exact: true })
  await previewOnly.click()
  await expect(previewOnly).toHaveAttribute('aria-pressed', 'true')
  await expect(editor).toBeHidden()
  await expect(heading).toBeVisible()
  expect(await previewPane.evaluate((pane) => pane.clientWidth)).toBeGreaterThan(splitWidth)
  await expect(page.getByRole('button', { name: '导出 PDF' })).toBeEnabled()

  await page.getByRole('button', { name: '双栏', exact: true }).click()
  await expect(editor).toBeVisible()
  await expect(editor).toHaveValue('# 桌面预览\n\n保留编辑内容')
})
