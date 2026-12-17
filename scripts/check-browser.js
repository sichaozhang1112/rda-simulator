import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import scenes from '../src/scenes.json' with { type: 'json' }

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.clock.install({ time: 0 })
  const installed = Object.keys(scenes).filter(id => existsSync(new URL(`../public/streetworld/${id}/rig.json`, import.meta.url))).sort()
  const scene = installed.includes('0131') ? '0131' : installed[0]
  await page.goto(`http://127.0.0.1:${process.env.RDA_PORT ?? 5175}/`)
  const start = page.locator('#start:enabled')
  const warning = page.locator('#boundary')
  await start.waitFor()
  await page.clock.pauseAt(60_000)

  // One animation frame per jump, never more than 12 physics steps.
  async function advance(ms) {
    for (let left = ms; left > 0; left -= 100) {
      await page.clock.fastForward(Math.min(100, left))
    }
  }

  async function checkDrive() {
    const labels = ['Front Left', 'Front', 'Front Right', 'Rear Left', 'Rear', 'Rear Right']
    assert.deepEqual(await page.locator('#labels span:visible').allTextContents(), labels)
    assert.equal(await page.locator('body > :visible:not(#world,#labels,#controls,#drive-actions)').count(), 0)
    const canvas = await page.locator('#world').boundingBox()
    const controls = await page.locator('#controls').boundingBox()
    const gear = await page.locator('#gear').boundingBox()
    const speed = await page.locator('.speed div').boundingBox()
    const actions = await page.locator('#drive-actions').boundingBox()
    const { width, height } = page.viewportSize()
    assert.deepEqual(await page.locator('#drive-actions > button:visible').allTextContents(), ['Main menu', 'Replay'])
    assert.equal(await page.locator('#manual-mode').getAttribute('aria-pressed'), 'true')
    assert.ok(await page.locator('#wheel').isVisible() && await page.locator('#brush').isHidden())
    assert.ok(actions.x >= 0 && actions.x + actions.width <= width)
    assert.ok(actions.y >= 0 && actions.y + actions.height <= canvas.y + 0.1)
    assert.ok(controls.y >= canvas.y + canvas.height && controls.x >= 0)
    assert.ok(controls.y + controls.height <= height)
    assert.ok(speed.x >= gear.x + gear.width && speed.x + speed.width <= width)
    assert.match(await value('.speed div'), /\d+\.\d\s+km\/h$/)
  }

  async function checkWarning() {
    const box = await warning.boundingBox()
    const button = await page.locator('#main-menu').boundingBox()
    const camera = await page.locator('#world').boundingBox()
    assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= page.viewportSize().width)
    assert.ok(box.y + box.height <= camera.y)
    assert.ok(box.x + box.width <= button.x || box.y + box.height <= button.y)
  }

  const value = selector => page.locator(selector).innerText()
  async function inspectReplay() {
    await page.locator('#replay').click()
    const slider = page.locator('#review input')
    await slider.waitFor()
    await page.locator('#review .play').click()
    await advance(500)
    assert.ok(Number(await slider.inputValue()) > 0)
    await page.locator('#review .play').click()
    assert.equal(await value('#review .play'), 'Play')
    await slider.press('Home')
    assert.equal(await value('.telemetry b'), 'P')
    await slider.press('End')
    return value('.telemetry b')
  }

  async function report(button = '#export') {
    assert.ok(await page.locator(button).isVisible(), 'The drive should be ready to export')
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator(button).click(),
    ])
    return JSON.parse(await readFile(await download.path(), 'utf8'))
  }

  assert.deepEqual(await page.locator('#location option').evaluateAll(options => options.map(o => o.value)), installed)
  assert.equal(await page.locator('#delay').inputValue(), '100')
  assert.equal(await page.locator('.modes input').count(), 2)
  assert.ok(await page.locator(scene ? 'input[value="street"]' : 'input[value="free"]').isChecked())
  assert.equal(await page.locator('#exercise').isHidden(), Boolean(scene))
  if (!scene) console.log('No local StreetWorld assets. Running the driving checks on the simulated road.')
  await start.click()
  await checkDrive()
  assert.equal(await value('#gear .engaged'), 'P')
  await page.keyboard.press('KeyD')
  await page.keyboard.down('ArrowUp')
  await page.keyboard.down('ArrowLeft')
  await advance(100)
  assert.equal(await value('#gear .engaged'), 'P')
  assert.equal(await value('#angle'), '0°')
  assert.equal(await value('#throttle'), '0%')
  assert.equal(await value('#speed'), '0.0')
  await advance(500)
  assert.equal(await value('#gear .engaged'), 'D')
  assert.equal(await value('#throttle'), '100%')
  await page.keyboard.up('ArrowUp')
  await page.keyboard.down('ArrowDown')
  await advance(200)
  const display = await page.evaluate(() => ({
    speed: document.querySelector('#speed').value,
    wheel: parseFloat(document.querySelector('#wheel').style.transform.slice(7)),
    angle: document.querySelector('#angle').value,
    pads: ['brake', 'throttle'].map(id => ({
      percent: document.getElementById(id).value,
      travel: document.getElementById(id + '-pad').transform.baseVal.getItem(0).matrix.f,
    })),
  }))
  await page.keyboard.up('ArrowLeft')
  await advance(900)
  await page.keyboard.up('ArrowDown')
  await advance(150)
  assert.equal(await value('#speed'), '0.0')
  await page.keyboard.press('Escape')
  const drive = await report()
  assert.equal(drive.scene, scene ?? 'synthetic')
  const sample = drive.trajectory.find(f => f.ticks === 96)
  assert.ok(sample.speed > 0)
  assert.equal(display.speed, (sample.speed * 3.6).toFixed(1))
  assert.ok(Math.abs(display.wheel - sample.wheel * 180 / Math.PI) < 0.001)
  assert.equal(display.angle, Math.round(display.wheel) + '°')
  for (const [i, depth] of [sample.brake, sample.throttle].entries()) {
    assert.ok(depth > 0 && depth < 1)
    assert.equal(display.pads[i].percent, Math.round(depth * 100) + '%')
    assert.ok(Math.abs(display.pads[i].travel - depth * 28) < 1e-4)
  }
  assert.ok(drive.trajectory.every(frame => frame.actors.length))
  if (scene) assert.ok(drive.trajectory.every(frame => Number.isFinite(frame.followerTime)))
  assert.ok(drive.result.x < 0 && drive.result.z < 0 && drive.result.yaw < 0)
  assert.equal(drive.result.speed, 0)
  assert.equal('gap' in drive.result, !scene)
  assert.ok(drive.inputs.every(i => Math.abs(i.appliedMs - i.ms - 100) < 0.001))
  assert.equal(await inspectReplay(), 'D')
  if (scene) {
    assert.equal(await value('.legend .capture'), 'Recorded path')
    assert.equal(await value('.legend .warning'), 'Map edge')
    // A short run must still let the driver zoom out to both opposite map edges.
    for (let i = 0; i < 7; i++) await page.locator('.zoom-out').click()
    const visibleEdges = await page.locator('#review canvas').evaluate(canvas => {
      const { width, height } = canvas
      const column = canvas.getContext('2d').getImageData(width / 2 - 100, 0, 1, height).data
      const rows = []
      for (let y = 0; y < height; y++) {
        const [r, g, b] = column.subarray(y * 4, y * 4 + 3)
        if (r > g && g > b && r - b > 80) rows.push(y)
      }
      return rows.at(-1) - rows[0] > height / 2
    })
    assert.ok(visibleEdges)
  }
  await page.locator('#drive').click()

  // Leave with a held pedal and a turn still in transit. Save the last completed step.
  await page.setViewportSize({ width: 375, height: 667 })
  await start.click()
  await checkDrive()
  await page.keyboard.press('KeyR')
  await page.keyboard.down('ArrowUp')
  await advance(scene ? 2600 : 850)
  if (scene) {
    assert.ok(await warning.isHidden(), 'Leaving the recorded path must not warn')
    await page.clock.fastForward(21100)
    await checkWarning()
    assert.equal(await warning.innerText(), '0.7 m to map edge')
  }
  const reverseSpeed = await value('#speed')
  await page.keyboard.down('ArrowRight')
  await page.locator('#main-menu').click()
  assert.ok(await start.isVisible())
  assert.ok(await warning.isHidden())
  await page.keyboard.up('ArrowRight')
  await page.keyboard.up('ArrowUp')
  assert.equal(await inspectReplay(), 'R')
  const saved = await report('#download')
  if (scene) {
    assert.ok(saved.collisions.some(hit => hit.type === 'vehicle'))
    assert.ok(saved.result.z > 59, 'Contact with the following vehicle must not stop exploration')
  }
  assert.ok(saved.result.z > 0 && Number(reverseSpeed) > 0)
  assert.equal(reverseSpeed, (saved.result.speed * 3.6).toFixed(1))
  assert.equal(saved.result.status, 'ended')
  assert.equal(saved.inputs.at(-1).cancelled, true)
  assert.equal(saved.trajectory.at(-1).time, saved.result.time)
  await page.locator('#drive').click()

  // An empty drive must neither open the previous route automatically nor replace it.
  await start.click()
  await advance(250)
  assert.equal(await value('#gear .engaged'), 'P')
  assert.equal(await value('#throttle'), '0%')
  await page.locator('#drive-replay').click()
  assert.match(await value('#result p'), /Nothing to replay from this drive/)
  assert.equal(await inspectReplay(), 'R')
  assert.equal((await report('#download')).startedAt, saved.startedAt)
  await page.locator('#drive').click()
  await page.setViewportSize({ width: 1600, height: 900 })

  await start.click()
  await page.keyboard.press('KeyD')
  await page.keyboard.down('ArrowUp')
  await advance(1200)
  await page.locator('#drive-replay').click()
  await page.keyboard.up('ArrowUp')
  await page.locator('#review input').waitFor()
  assert.equal(await value('.telemetry b'), 'D')
  const current = await report('#download')
  assert.equal(current.result.status, 'ended')
  assert.ok(current.trajectory.at(-1).z < 0)
  assert.notEqual(current.startedAt, saved.startedAt)
  await page.locator('#drive').click()
  if (scene) {
    await start.click()
    await page.locator('#auto-mode').click()
    await advance(300)
    await page.evaluate(() => window.rda.guide({ camera: 1, mode: 'park', points: [[0.5, 0.8]] }))
    await advance(1300)
    await page.locator('#drive-replay').click()
    await page.locator('.plan-details:visible').waitFor()
    const street = await report('#download')
    const perception = street.trajectory.at(-1).autonomy
    assert.ok(perception.bev.objects.length && perception.bev.objects.length < street.trajectory.at(-1).actors.length)
    if (scene === '0131') {
      assert.ok(street.trajectory.some(f => f.autonomy?.bev.edges.length), 'Parking exit should yield street edges')
      assert.ok(street.trajectory.some(f => f.autonomy?.bev.stops.length), 'The exit stripe should be visible ahead')
    }
    assert.equal(perception.guide.mode, 'park')
    assert.ok(street.result.speed > 0 && !street.collisions.length)
    await page.locator('#drive').click()
  }
  await page.locator('#setup').getByText('Simulated road', { exact: true }).click()
  assert.ok(await page.locator('#location').isHidden())
  assert.equal(await page.locator('#exercise:visible').inputValue(), 'free')
  // The same drive can alternate between camera guidance and manual input.
  // A keyboard event in transit must not override a new plan.
  await start.click()
  await advance(200)
  await page.keyboard.press('KeyR')
  await page.locator('#auto-mode').click()
  assert.ok(await page.locator('#wheel').isHidden())
  assert.deepEqual(await page.locator('#brush [data-mode]').allTextContents(), ['Drive', 'Park'])
  await page.locator('[data-mode="park"]').click()
  const box = await page.locator('#world').boundingBox()
  const x = box.x + box.width / 2
  await page.mouse.click(x, box.y + box.height * 0.05)
  await advance(150)
  assert.equal(await value('#gear .engaged'), 'P')
  await page.mouse.click(x, box.y + box.height * 0.29)
  await advance(1200)
  assert.equal(await value('#gear .engaged'), 'D')
  assert.ok(await page.locator('#ink').isVisible())
  await advance(5800)
  assert.equal(await value('#gear .engaged'), 'P')
  assert.equal(await value('#speed'), '0.0')
  await page.locator('[data-mode="drive"]').click()
  await page.mouse.move(x, box.y + box.height * 0.41)
  await page.mouse.down()
  await page.mouse.move(x + 8, box.y + box.height * 0.27, { steps: 9 })
  await page.mouse.up()
  await advance(1300)
  assert.ok(Number(await value('#speed')) > 0)
  await page.locator('#stop-guide').click()
  await advance(1800)
  assert.equal(await value('#gear .engaged'), 'P')
  await page.locator('#manual-mode').click()
  await checkDrive()
  await advance(200)
  await page.locator('#auto-mode').click()
  await page.evaluate(() => window.rda.guide({ camera: 1, mode: 'drive', points: [[0.5, 0.58]] }))
  await advance(500)
  await page.locator('#drive-replay').click()
  await page.locator('.plan-details:visible').waitFor()
  const guided = await report('#download')
  const guides = guided.inputs.filter(input => input.code === 'Guide')
  assert.deepEqual(guides.map(input => input.guide.mode), ['park', 'drive', 'drive'])
  assert.ok(guides[1].guide.points.length > 1 && guided.inputs[0].cancelled)
  assert.ok(guided.trajectory.some(f => f.autonomy?.path.length > 1 && f.autonomy.bev.edges.length && f.throttle > 0))
  assert.equal(await value('.intent'), 'Drive · Point')
  await page.locator('#review input').press('Home')
  assert.ok(await page.locator('.route-details').isVisible())
  await page.locator('#review input').press('End')
  assert.ok(await page.locator('.plan-details').isVisible())
  await page.locator('#drive').click()
  // A small right turn approaches the shoulder. The bend brings the road back under the car.
  await start.click()
  await checkDrive()
  await page.keyboard.press('KeyD')
  await page.keyboard.down('ArrowUp')
  await page.keyboard.down('ArrowRight')
  await advance(480)
  await page.keyboard.up('ArrowRight')
  await advance(4020)
  await checkWarning()
  assert.equal(await warning.innerText(), 'Approaching simulation boundary')
  await advance(2800)
  await checkDrive()
  assert.ok(await warning.isHidden())
  await page.keyboard.up('ArrowUp')
  await page.locator('#main-menu').click()
  await page.locator('#delay').fill('0')
  await start.click()
  await page.keyboard.press('KeyR')
  await page.keyboard.down('ArrowUp')
  await advance(600)
  await page.keyboard.up('ArrowUp')
  await page.keyboard.press('Escape')
  const reverse = await report()
  assert.equal(reverse.delayMs, 0)
  assert.equal(reverse.result.mode, 'free')
  assert.equal(reverse.inputs[0].appliedMs, 0)
  assert.ok(reverse.result.gear === 'R' && reverse.result.z > 0)
  await page.locator('#back').click()
  await page.locator('#delay').fill('100')
  await page.locator('#exercise').selectOption('challenge')

  // Without blur handling, the still-pressed accelerator leaves the lane by 7 s.
  await start.click()
  await page.keyboard.press('KeyD')
  await page.keyboard.down('ArrowUp')
  await advance(500)
  await checkDrive()
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await advance(7000)
  await checkDrive()
  await page.keyboard.up('ArrowUp')
  await page.keyboard.press('Backspace')
  assert.ok(await start.isVisible())
  assert.equal(await inspectReplay(), 'D')
  await page.locator('#drive').click()

  await start.click()
  await page.keyboard.press('KeyD')
  await page.keyboard.down('ArrowUp')
  await advance(6700)
  await checkWarning()
  await advance(800)
  assert.ok(await warning.isHidden())
  await page.keyboard.up('ArrowUp')
  const failed = await report()
  assert.equal(failed.result.status, 'failed')
  assert.ok(failed.result.offset <= -1.8)
  assert.ok(failed.inputs.some(input => input.code === 'ArrowUp' && input.pressed))
  await page.locator('#retry').click()
  await checkDrive()
  await page.keyboard.press('Backspace')
  await start.click()

  // Replay keyboard events at fixed times, without consulting the simulator.
  const events = [
    [0, 'KeyD', true], [0, 'ArrowUp', true],
    [5000, 'ArrowRight', true], [5600, 'ArrowRight', false],
    [7000, 'ArrowRight', true], [7650, 'ArrowRight', false],
    [8700, 'ArrowRight', true], [9400, 'ArrowRight', false],
    [11800, 'ArrowUp', false], [11800, 'ArrowDown', true],
  ]
  let elapsed = 0
  for (const [ms, code, pressed] of events) {
    await advance(ms - elapsed)
    elapsed = ms
    await page.keyboard[pressed ? 'down' : 'up'](code)
  }
  await advance(3200)
  await page.keyboard.up('ArrowDown')
  const { result, inputs, trajectory } = await report()
  assert.equal(result.status, 'passed')
  assert.equal(result.mode, 'challenge')
  assert.ok(result.speed === 0 && result.gap > 0 && result.gap <= 4)
  assert.deepEqual(inputs.slice(0, events.length).map(i => [i.tick, i.code, i.pressed]),
    events.map(([ms, code, pressed]) => [ms * 120 / 1000, code, pressed]))
  assert.ok(trajectory.some(p => p.speed > 0 && p.throttle > 0 && p.steer > 0))
  assert.ok(trajectory.some(p => p.brake > 0 && p.speed === 0))
  assert.ok(trajectory.every((p, i) =>
    [p.ticks, p.x, p.z, p.speed, p.steer, p.brake, p.throttle].every(Number.isFinite)
    && (!i || p.ticks > trajectory[i - 1].ticks)))
  for (const input of inputs) assert.ok(Math.abs(input.appliedMs - input.ms - 100) < 0.001)
  await page.keyboard.up('KeyD')
  await page.locator('#retry').click()
  await advance(150)
  await page.keyboard.press('Backspace')
  // An empty reset must not overwrite the successful drive. Verify IndexedDB recovery.
  await page.clock.resume()
  await page.reload()
  await start.waitFor()
  await page.locator('#replay').click()
  await page.locator('#review input').waitFor()
  assert.equal(await value('.events'), 'No detected collisions')
  assert.equal(await page.locator('.legend .capture, .legend .warning').count(), 0)
  assert.equal(await value('.telemetry b'), 'D')
  assert.equal(Number(await page.locator('#review input').getAttribute('max')), result.time)
  // Switching must replace the cameras, scene assets and replay identity together.
  for (const id of installed) {
    if (id === scene) continue
    await page.locator('#drive').click()
    await page.locator('#location').selectOption(id)
    await start.waitFor()
    assert.ok(await page.locator('[value="street"]').isChecked())
    await start.click()
    await checkDrive()
    await page.keyboard.press('KeyD')
    await page.keyboard.down('ArrowUp')
    await page.waitForFunction(() => Number(document.querySelector('#speed').value) > 2)
    await page.keyboard.up('ArrowUp')
    await page.locator('#drive-replay').click()
    await page.locator('#review input').waitFor()
    assert.equal(await value('#review h1'), `${scenes[id].city} · ${id}`)
    assert.equal(await value('.legend .capture'), 'Recorded path')
    assert.equal((await report('#download')).scene, id)
  }
  assert.deepEqual(errors, [])
  console.log('Browser checks passed. Stop clearance %s m, %d samples.', result.gap.toFixed(2), trajectory.length)
} finally {
  await browser.close()
}
