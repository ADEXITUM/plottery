import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const url = new URL('../../../../build/Plottery-USB.html', import.meta.url).href

// No device APIs invoked. Fail before clicking if the replacement is absent.
import {serialMock} from './serial-mock.mjs'

const browser = await chromium.launch({ headless: true, channel: process.env.CHROME_CHANNEL || 'chrome' })
try {
  await Promise.all(['happy', 'wrong', 'stop', 'disconnect', 'fail', 'badPark'].map(async mode => {
    const page = await browser.newPage({ viewport: {width: 360, height: 740} })
    page.setDefaultTimeout(14000)
    page.on('pageerror', e => console.error(mode, e))
    page.on('console', m => { if (m.type() === 'error') console.error(mode, m.text().slice(0, 250)) })
    await page.addInitScript(serialMock)
    await page.goto(url)
    const click = name => page.getByRole('button', {name, exact: true}).click()
    const writes = () => page.evaluate(() => window.trial.writes)
    try {
      assert.ok(await page.evaluate(() => window.trial?.mock && window.isSecureContext))
      await page.evaluate(mode => { window.trial.wrong = mode === 'wrong' }, mode)
      await click('Выбрать USB-порт')
      if (mode !== 'wrong') {
        await click('Да, запомнить положение')
        await page.getByText('Проверить подъём', {exact:true}).waitFor()
        assert.ok((await writes()).every(x => ['?', '$I', '$$'].includes(x)))
        await click('Проверить подъём')
        if (mode === 'stop') {
          await page.waitForFunction(() => window.trial.writes.some(x => x.startsWith('G')))
          await click('Остановить')
        } else {
          if (mode === 'fail') await click('Проверить наоборот')
          await click('Да, поднялась')
          await page.locator('input').fill('2')
          await click('Нарисовать кружок')
          await page.getByText('Кружок замкнулся без нажима?').waitFor()
          if (mode === 'happy') {
            await click('Изменить касание')
            assert.equal(await page.getByText('Кружок ровный · Печатать ОК').count(), 0)
            await page.locator('input').fill('2.1')
            await click('Нарисовать кружок')
          }
          await page.evaluate(mode => { window.trial[mode] = true }, mode)
          await click('Кружок ровный · Печатать ОК')
        }
      }
      await page.waitForFunction(() => window.trial.closed)
      assert.equal(await page.locator('h1').innerText(), mode === 'happy' ? 'Печать завершена' : mode === 'stop' ? 'Проба остановлена' : 'Проба прервана')
      assert.equal(await page.evaluate(() => window.trial.baud), 115200)
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
      const commands = await writes()
      if (mode === 'badPark') assert.ok(await page.evaluate(() => window.trial.missedPark))
      if (mode === 'wrong') assert.ok(commands.every(x => !x.startsWith('G')))
      if (mode === 'stop') assert.ok(commands.includes('!') && commands.includes('\x18'))
      if (mode === 'happy') assert.ok(commands.includes('G4 P0') && commands.some(x => x.includes('Z2.1')))
      console.log(mode, 'passed')
    } catch (err) {
      console.error(mode, (await page.locator('article').innerText()).slice(0, 500), (await writes()).slice(-6))
      throw err
    }
  }))
} finally {
  await browser.close()
}
