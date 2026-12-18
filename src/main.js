import { PCFSoftShadowMap, PerspectiveCamera, WebGLRenderer } from 'three'
import { createScene } from './scene/scenery.js'
import { createRig, poseRig } from './scene/cameras.js'
import { readStreetSurface } from './scene/verges.js'
import { advance, bindings, clearControls, command, createDrive, release, report, hasDrivingData, guideDrive, setAuto } from './simulation/drive.js'
import { cameraViewport, createBrush, guideFromView } from './brush.js'
import { mapClearance, nearBoundary } from './simulation/boundary.js'
import { openHistory, saveHistory } from './replay/history.js'
import { mountReview } from './replay/review.js'
import catalog from './scenes.json'

const $ = selector => document.querySelector(selector)
const canvas = $('#world')
const boundary = $('#boundary')
const defaultWarning = boundary.textContent
const labels = $('#labels')
const review = $('#review')
const panel = $('main')
const setup = $('#setup')
const result = $('#result')
const locationSelect = $('#location')
const exercise = $('#exercise')
const rigs = Object.keys(import.meta.glob('../public/streetworld/*/rig.json'))
const scenes = Object.keys(catalog).filter(id => rigs.includes(`../public/streetworld/${id}/rig.json`)).sort()
const requested = new URLSearchParams(location.search).get('scene') ?? '0131'
for (const id of scenes) {
  const { city, name } = catalog[id]
  locationSelect.add(new Option(`${city} · ${name} / ${id}`, id))
}
if (scenes.length) {
  locationSelect.value = scenes.includes(requested) ? requested : scenes[0]
} else {
  setup.elements.mode.value = 'free'
  $('[value="street"]').parentElement.hidden = true
}
const cover = new PerspectiveCamera(47, 1, 0.18, 540)
cover.position.set(-3.9, 1.55, 16)
cover.lookAt(-7.55, 1.3, 0)

let renderer, simulated, street, run
let started, frameId, lastRecord, closeReview
const brush = createBrush(canvas, submit, () => submit(null), auto => {
  if (!syncDrive()) return
  const { rig } = run.meta ? street : simulated
  setAuto(run, auto ? rig : null)
  brush.draw(rig, run.pilot?.frame)
})

function syncDrive() {
  if (labels.hidden) return false
  advance(run, performance.now() - started)
  if (run.car.status === 'running') return true
  finish()
  return false
}

function submit(guide) {
  if (syncDrive()) guideDrive(run, guide)
}

// Same image-space input as a human brush stroke. No world state or
// actuator commands are exposed to an external driver.
window.rda = {
  guide(stroke) {
    if (labels.hidden || !run.pilot) throw new Error('Select Auto during a drive')
    submit(guideFromView(run.pilot.rig, stroke))
  },
  stop() {
    if (labels.hidden || !run.pilot) throw new Error('Select Auto during a drive')
    submit(null)
  },
}

function selectedMode() {
  return setup.elements.mode.value === 'street' ? 'street' : exercise.value
}

function brief() {
  const mode = selectedMode()
  locationSelect.hidden = mode !== 'street'
  exercise.hidden = mode === 'street'
  $('#brief').textContent = {
    street: 'Explore the full StreetWorld map. Contacts are logged. Only leaving the map ends the drive automatically. Views may be incomplete away from the recorded route.',
    free: 'Yield at the four-way stop. Park by the right curb or cross the junction to enter the lot on your right. Hold the brake for one second with the car fully inside a space.',
    challenge: 'Follow the bend and stop within 4 m of the white line. Hold the brake for one second. Keep the vehicle center in your lane, avoid contact and finish within 90 seconds.',
  }[mode]
}
setup.onchange = event => {
  if (event.target.name !== 'mode' && event.target !== exercise) return
  brief()
  reset()
}
brief()

function resize() {
  const scale = Math.min(devicePixelRatio, 1920 / canvas.clientWidth, 1.5)
  renderer.setSize(Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale), false)
  cover.aspect = canvas.clientWidth / canvas.clientHeight
  cover.updateProjectionMatrix()
}

function showControls({ gear, wheel, brake, throttle, speed }) {
  $('#speed').value = (speed * 3.6).toFixed(1)
  const degrees = wheel * 180 / Math.PI
  const angle = Math.round(degrees)
  $('#wheel').style.transform = `rotate(${degrees}deg)`
  $('#angle').value = (angle > 0 ? '+' : '') + angle + '°'
  for (const [id, value] of [['#brake', brake], ['#throttle', throttle]]) {
    const percent = Math.round(value * 100) + '%'
    $(id).value = percent
    $(id + ' + div i').style.width = value * 100 + '%'
    $(id + '-pad').setAttribute('transform', `translate(0 ${value * 28}) scale(1 ${1 - value * 0.2})`)
  }
  for (const badge of $('#gear').children) badge.classList.toggle('engaged', badge.textContent === gear)
}

function draw() {
  if (!run || !review.hidden) return
  const real = run.car.mode === 'street'
  const { scene, rig } = real ? street : simulated
  if (!real) {
    simulated.updateCars(run.traffic)
    if (!simulated.shadowReady) {
      renderer.shadowMap.needsUpdate = true
      simulated.shadowReady = true
    }
  }
  const w = canvas.width, h = canvas.height
  renderer.setScissorTest(false)
  renderer.setViewport(0, 0, w, h)
  renderer.clear()
  if (!real && !panel.hidden && !setup.hidden) {
    renderer.render(scene, cover)
    return
  }
  // One pose and world update per frame, before any of the six draws.
  poseRig(rig, run.car)
  if (real) street.update(run.car.time, run.follower)
  if (!panel.hidden) {
    renderer.render(scene, rig.children[1])
    return
  }
  boundary.hidden = !nearBoundary(run)
  if (!boundary.hidden) {
    const message = real
      ? `${mapClearance(run.car).toFixed(1)} m to map edge`
      : defaultWarning
    if (boundary.textContent !== message) boundary.textContent = message
  }
  showControls(run.car)
  renderer.setScissorTest(true)
  rig.children.forEach((camera, i) => {
    const { x, y, width, height } = cameraViewport(w, h, i)
    renderer.setViewport(x, y, width, height)
    renderer.setScissor(x, y, width, height)
    renderer.render(scene, camera)
  })
  if (real && run.pilot && (!run.pilot.surface || run.car.time - run.pilot.surface.time >= 0.1)) {
    run.pilot.surface = { time: run.car.time, ...readStreetSurface(canvas, rig, cameraViewport) }
  }
  brush.draw(rig, run.pilot?.frame)
}

function show(page) {
  cancelAnimationFrame(frameId)
  brush.reset()
  boundary.hidden = true
  panel.hidden = !page
  $('header').hidden = !page
  labels.hidden = $('#controls').hidden = $('#drive-actions').hidden = Boolean(page)
  setup.hidden = page !== setup
  result.hidden = page !== result
  $('footer').hidden = page !== setup
  canvas.classList.toggle('driving', !page)
  resize()
  draw()
}

function storageError(error) {
  console.error(error)
  $('#storage-error').hidden = false
}

function archive() {
  clearControls(run)
  if (!hasDrivingData(run)) return
  lastRecord = report(run)
  saveHistory(lastRecord).catch(storageError)
}

function finish() {
  const car = run.car
  archive()
  $('#result small').textContent = car.mode === 'street' ? 'Real scenes' : exercise.selectedOptions[0].textContent
  $('#result h1').textContent = { passed: 'Parked', failed: 'Drive failed', ended: 'Drive ended' }[car.status]
  $('#result p').textContent = car.reason
  const stats = [['Duration', car.time.toFixed(2) + ' s'], ['Delay', run.delayMs + ' ms'], ['Contacts', run.collisions.length]]
  if (car.mode === 'challenge') stats.push(['To line', car.gap.toFixed(2) + ' m'])
  $('dl').innerHTML = stats.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')
  show(result)
}

function frame() {
  advance(run, performance.now() - started)
  if (run.car.status !== 'running') return finish()
  draw()
  frameId = requestAnimationFrame(frame)
}

function start() {
  run = createDrive(selectedMode(), $('#delay').valueAsNumber, street)
  show(null)
  run.startedAt = new Date().toISOString()
  started = performance.now()
  frameId = requestAnimationFrame(frame)
}

function reset() {
  run = createDrive(selectedMode(), $('#delay').valueAsNumber, street)
  show(setup)
}

function endDrive(destination) {
  if (!syncDrive()) return
  run.car.status = 'ended'
  run.car.reason = 'You ended this drive.'
  if (destination === 'result') return finish()
  if (destination === 'replay' && !hasDrivingData(run)) {
    run.car.reason = 'Nothing to replay from this drive. No controls took effect and no contacts were detected.'
    if (lastRecord) run.car.reason += ' The Replay tab still holds your previous drive.'
    return finish()
  }
  archive()
  reset()
  if (destination === 'replay') openReview()
}

function input(event) {
  const code = event.code
  if (labels.hidden) return
  if (event.type === 'keydown' && (event.metaKey || event.ctrlKey || event.altKey)) return
  if (!(code in bindings) && code !== 'Escape' && code !== 'Backspace') return
  event.preventDefault()
  if (event.repeat) return
  if (code === 'Escape' || code === 'Backspace') {
    if (event.type === 'keydown') endDrive(code === 'Escape' ? 'result' : 'menu')
    return
  }
  const ms = performance.now() - started
  advance(run, ms)
  if (run.car.status !== 'running') return finish()
  command(run, code, event.type === 'keydown', ms)
}

function download(data) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  link.download = `rda-${data.result.mode}-${Date.now()}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

$('#export').onclick = () => download(report(run))
$('#download').onclick = () => download(lastRecord)

function tab(replay) {
  $('#drive').setAttribute('aria-pressed', String(!replay))
  $('#replay').setAttribute('aria-pressed', String(replay))
  $('#download').hidden = !replay || !lastRecord
  canvas.hidden = panel.hidden = replay
  review.hidden = !replay
}

async function openReview() {
  if (!review.hidden) return
  tab(true)
  let map
  if (lastRecord && lastRecord.scene !== 'synthetic' && lastRecord.trajectory.some(frame => !frame.autonomy)) {
    const id = lastRecord.scene
    const base = `${import.meta.env.BASE_URL}streetworld/${id}/`
    try {
      map = await (await fetch(base + 'map.json')).json()
      map.image = base + 'structures.png'
    } catch (error) {
      console.error(error)
      if (!lastRecord.trajectory.some(frame => frame.autonomy)) {
        review.textContent = 'Map unavailable. Check the local scene files.'
        return
      }
      map = {}
    }
    try {
      const meta = street?.id === id ? street.meta : await (await fetch(base + 'rig.json')).json()
      map.track = meta.track
    } catch (error) {
      console.error(error)
    }
  }
  if (!review.hidden) closeReview = mountReview(review, lastRecord && { ...lastRecord, map })
}

function openDrive() {
  closeReview?.()
  closeReview = null
  tab(false)
  reset()
}

async function loadLocation() {
  $('#start').disabled = $('#replay').disabled = $('#drive').disabled = true
  $('#start').textContent = 'Loading scene…'
  locationSelect.disabled = true
  for (const option of setup.elements.mode) option.disabled = true
  run = null
  street?.dispose()
  street = null
  try {
    if (scenes.length) {
      const { createStreet } = await import('./scene/street.js')
      street = await createStreet(renderer, locationSelect.value)
    }
  } catch (error) {
    console.error(error)
    setup.elements.mode.value = 'free'
    $('[value="street"]').parentElement.append(' (unavailable)')
  }
  for (const option of setup.elements.mode) option.disabled = option.value === 'street' && !street
  locationSelect.disabled = false
  brief()
  reset()
  $('#start').textContent = 'Start drive'
  $('#start').disabled = $('#replay').disabled = $('#drive').disabled = false
}

async function init() {
  renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.autoClear = false
  renderer.setClearColor(0x080a0b)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  for (const option of setup.elements.mode) option.disabled = true
  locationSelect.disabled = true
  $('#replay').disabled = $('#drive').disabled = true
  lastRecord = await openHistory().catch(storageError)
  simulated = await createScene(createDrive('free', 100).traffic)
  simulated.rig = createRig()
  locationSelect.onchange = loadLocation
  await loadLocation()
  setup.onsubmit = event => { event.preventDefault(); start() }
  $('#replay').onclick = openReview
  $('#drive').onclick = openDrive
  $('#main-menu').onclick = () => endDrive('menu')
  $('#drive-replay').onclick = () => endDrive('replay')
  $('#retry').onclick = start
  $('#back').onclick = reset
  window.addEventListener('keydown', input)
  window.addEventListener('keyup', input)
  window.addEventListener('blur', () => {
    if (labels.hidden) return
    advance(run, performance.now() - started)
    release(run)
  })
  window.addEventListener('pagehide', () => {
    if (labels.hidden) return
    advance(run, performance.now() - started)
    archive()
  })
  window.addEventListener('resize', () => {
    if (review.hidden) { resize(); draw() }
  })
}

init().catch(error => {
  console.error(error)
  $('#start').textContent = 'Check WebGL and the local server'
})
