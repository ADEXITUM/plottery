import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright-core'

const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
const demo = new URL(process.argv.includes('--portable') ? '../../../../build/Plottery-demo.html' : '../../../../research/ux/try-plottery.html', import.meta.url)
try {
  const page = await browser.newPage({viewport:{width:1280,height:810}})
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => {
    if (!['file:', 'blob:', 'data:'].includes(new URL(r.url()).protocol)) errors.push(r.url())
  })
  page.setDefaultTimeout(6000)
  const el = selector => page.locator(selector)
  const click = selector => el(selector).click()
  const checkWidth = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  async function download(selector) {
    const ready = page.waitForEvent('download')
    await click(selector)
    return readFile(await (await ready).path(), 'utf8')
  }

  await page.goto(demo.href)
  assert.ok(await el('#paper path').count() > 20)
  await click('#play')
  await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Образец готов'))
  await click('#example')
  await click('[data-family=angular]')
  await el('#excerpt').fill('Мой текст для проверки')
  await click('#play')
  await click('#play')
  assert.match(await download('#save'), /Мой текст/)
  await el('#excerpt').fill('🛸')
  assert.ok(await el('#save').isDisabled())
  await click('#example')
  const original = await el('#excerpt').inputValue()
  await click('#series')
  await click('[data-days="150"]')
  await click('#activate')
  assert.match(await el('#period').innerText(), /150/)
  await click('#reset')
  await click('[data-modal=models]')
  await click('#test')
  await click('#play')

  for (const width of [360,390,790,1280]) {
    await page.setViewportSize({width,height:812})
    await checkWidth()
    await click('[href="#partners"]')
    await el('#model').fill('Тест 2')
    await checkWidth()
    await click('[data-modal=brief]')
    assert.match(await download('#briefDownload'), /Тест 2/)
    await page.keyboard.press('Escape')
    await click('nav [href="#try"]')
    await click('[data-modal=plans]')
    await checkWidth()
    await click('#stay')
    assert.equal(await el('#excerpt').inputValue(), original)
  }
  assert.deepEqual(errors, [])
  console.log('Plottery product prototype OK')
} finally {
  await browser.close()
}
