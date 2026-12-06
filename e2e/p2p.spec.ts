import { expect, test } from '@playwright/test'

test('两端手动交换口令后可以互相聊天和传文件', async ({ browser }) => {
  const context = await browser.newContext()
  const alice = await context.newPage()
  const bob = await context.newPage()

  await alice.goto('/#/p2p')
  await alice.locator('.nickname-input input').fill('Alice')
  await alice.getByRole('button', { name: /生成直连邀请/ }).click()

  await expect(alice.locator('.code-box textarea')).toBeVisible({ timeout: 15000 })
  const invite = await alice.locator('.copy-row input').inputValue()
  expect(invite).toContain('#/p2p?o=')

  await bob.goto(invite)
  await expect(bob.locator('.code-box textarea')).toBeVisible({ timeout: 20000 })
  const answer = await bob.locator('.code-box textarea').inputValue()

  await alice
    .locator('textarea[placeholder^="粘贴对方发回的"]')
    .fill(answer)
  await alice.getByRole('button', { name: /确认并建立连接/ }).click()

  await expect(alice.locator('.composer')).toBeVisible({ timeout: 20000 })
  await expect(bob.locator('.composer')).toBeVisible({ timeout: 20000 })

  await alice.locator('.composer-input textarea').fill('hello from alice')
  await alice.keyboard.press('Enter')
  await expect(bob.locator('.bubble', { hasText: 'hello from alice' })).toBeVisible({
    timeout: 10000
  })

  // Alice -> Bob，300KB 会切成多个分片
  await alice.locator('input[type=file]').setInputFiles({
    name: 'report.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.alloc(300 * 1024, 7)
  })
  const bobFile = bob.locator('.file-bubble', { hasText: 'report.bin' })
  await expect(bobFile.getByText('已接收')).toBeVisible({ timeout: 30000 })
  await expect(bobFile.getByRole('button', { name: /保存文件/ })).toBeVisible()
  await expect(alice.locator('.file-bubble', { hasText: 'report.bin' })).toContainText('已发送', {
    timeout: 30000
  })

  // Bob -> Alice，验证通道双向平等
  await bob.locator('.composer-input textarea').fill('reply from bob')
  await bob.keyboard.press('Enter')
  await expect(alice.locator('.bubble', { hasText: 'reply from bob' })).toBeVisible({
    timeout: 10000
  })

  // 对方关页后应保留聊天界面并给出断线提示，可一键重新配对
  await bob.close()
  await expect(alice.locator('.lost-banner')).toBeVisible({ timeout: 15000 })
  await alice.locator('.lost-banner').getByRole('button', { name: '重新配对' }).click()
  await expect(alice.locator('.nickname-input input')).toBeVisible({ timeout: 5000 })

  await context.close()
})
