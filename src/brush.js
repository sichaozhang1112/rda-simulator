import { Vector3 } from 'three'
import { groundPoint } from './scene/cameras.js'

// Render, pick and overlay the same physical pixels, including the two-pixel gutters.
export function cameraViewport(w, h, i) {
  const width = Math.floor((w - 4) / 3)
  const height = Math.floor((h - 2) / 2)
  return { x: i % 3 * (width + 2), y: i < 3 ? height + 2 : 0, width, height }
}

function ground(camera, pixel) {
  if (!Array.isArray(pixel) || pixel.length !== 2 || !pixel.every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return
  const point = groundPoint(camera, ...pixel)
  const { x, z } = camera.parent.position
  if (point && Math.hypot(point[0] - x, point[1] - z) <= 128) return point
}

export function guideFromView(rig, { camera, mode, points }) {
  if (!Number.isInteger(camera) || !rig.children[camera] || !['drive', 'park'].includes(mode)
    || !Array.isArray(points) || !points.length) throw new RangeError('Invalid camera, guide mode or stroke')
  const path = points.map(pixel => ground(rig.children[camera], pixel))
  if (path.includes(undefined)) throw new RangeError('Choose ground within 128 m')
  return { mode, points: path }
}

function paint(ctx, camera, width, height, points, guide) {
  if (!points?.length) return
  const previous = new Vector3(), p = new Vector3(), pixel = new Vector3()
  const near = -camera.near
  const color = guide ? '#65dffc' : '#d6fa71'
  function vertex(point, start) {
    pixel.copy(point).applyMatrix4(camera.projectionMatrix)
    pixel.x *= width / 2
    pixel.y *= -height / 2
    if (start) ctx.moveTo(pixel.x, pixel.y)
    else ctx.lineTo(pixel.x, pixel.y)
  }
  ctx.beginPath()
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i]
    p.set(x, 0, z).applyMatrix4(camera.matrixWorldInverse)
    // Clip before perspective division so a path behind us never mirrors into view.
    if (i && (previous.z > near) !== (p.z > near)) {
      previous.lerp(p, (near - previous.z) / (p.z - previous.z))
      vertex(previous, p.z <= near)
    }
    if (p.z <= near) vertex(p, !i)
    previous.copy(p)
  }
  ctx.setLineDash(guide ? [6, 7] : [])
  ctx.strokeStyle = '#071217bf'
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = 2.5
  ctx.stroke()
  if (!guide || p.z > near) return
  ctx.setLineDash([])
  ctx.fillStyle = '#071217b0'
  ctx.beginPath()
  ctx.arc(pixel.x, pixel.y, 7, 0, 2 * Math.PI)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(pixel.x, pixel.y, 2, 0, 2 * Math.PI)
  ctx.fillStyle = color
  ctx.fill()
}

export function createBrush(canvas, submit, stop, changeMode) {
  const manual = document.querySelector('#manual-mode')
  const auto = document.querySelector('#auto-mode')
  const controls = document.querySelector('#controls')
  const brush = document.querySelector('#brush')
  const ink = document.querySelector('#ink')
  const ctx = ink.getContext('2d')
  const buttons = document.querySelectorAll('#brush [data-mode]')
  const status = document.querySelector('#guide-status')
  const detail = document.querySelector('#guide-detail')
  const key = document.querySelector('#guide-key')
  let rig, mode = 'drive', stroke, warning, active

  manual.onclick = () => { if (rig) changeMode(false) }
  auto.onclick = () => { if (!rig) changeMode(true) }
  function dashboard(automatic) {
    manual.setAttribute('aria-pressed', String(!automatic))
    auto.setAttribute('aria-pressed', String(automatic))
    controls.classList.toggle('auto', automatic)
    canvas.classList.toggle('guiding', automatic)
    brush.hidden = !automatic
  }
  function reset() {
    dashboard(false)
    rig = stroke = active = null
    ink.hidden = true
    select('drive')
  }

  function select(next) {
    mode = next
    warning = ''
    for (const button of buttons) button.setAttribute('aria-pressed', String(mode === button.dataset.mode))
  }
  for (const button of buttons) button.onclick = () => select(button.dataset.mode)
  document.querySelector('#stop-guide').onclick = () => {
    stroke = null
    warning = ''
    stop()
  }

  function sample(event) {
    const box = canvas.getBoundingClientRect()
    const x = (event.clientX - box.left) * canvas.width / box.width
    const y = (box.bottom - event.clientY) * canvas.height / box.height
    for (const [i, camera] of rig.children.entries()) {
      const view = cameraViewport(canvas.width, canvas.height, i)
      const u = (x - view.x) / view.width, v = 1 - (y - view.y) / view.height
      if (u < 0 || u > 1 || v < 0 || v > 1) continue
      if (stroke.camera !== undefined && stroke.camera !== i) break
      const point = ground(camera, [u, v])
      if (!point) break
      stroke.camera = i
      stroke.points.push(point)
      stroke.x = event.clientX
      stroke.y = event.clientY
      return
    }
    stroke = null
    warning = 'Choose ground within 128 m in one view'
  }
  canvas.onpointerdown = event => {
    if (!rig || !event.isPrimary || event.button !== 0) return
    warning = ''
    stroke = { id: event.pointerId, points: [] }
    sample(event)
    if (stroke) canvas.setPointerCapture(event.pointerId)
  }
  canvas.onpointermove = event => {
    if (event.pointerId === stroke?.id && Math.hypot(event.clientX - stroke.x, event.clientY - stroke.y) >= 3) sample(event)
  }
  canvas.onpointerup = event => {
    if (event.pointerId !== stroke?.id) return
    const distance = Math.hypot(event.clientX - stroke.x, event.clientY - stroke.y)
    if (distance >= 3 || (stroke.points.length > 1 && distance)) sample(event)
    const points = stroke?.points
    stroke = null
    if (points) submit({ mode, points })
  }
  canvas.onlostpointercapture = () => { stroke = null }
  window.addEventListener('blur', () => { stroke = null })

  function draw(currentRig, autonomy) {
    if (!autonomy) {
      if (rig) reset()
      return
    }
    if (!rig) dashboard(true)
    rig = currentRig
    const guide = autonomy.guide
    if (guide && active !== guide) select(guide.mode)
    active = guide
    let message = autonomy.status === 'Ready' ? 'Click a target or drag a route' : autonomy.status
    let hint = mode === 'park' ? 'Stop at the target' : 'Drive through the target'
    if (guide && guide.mode !== mode) message += guide.mode === 'park' ? ' · Park target' : ' · Drive target'
    if (!guide && autonomy.status === 'Stopping') hint = 'Shifting to Park once stopped'
    if (stroke) message = 'Release to send'
    if (warning) {
      hint = message
      message = warning
    }
    if (status.value !== message) status.value = message
    if (detail.textContent !== hint) detail.textContent = hint
    key.hidden = !guide || !!warning
    detail.hidden = !key.hidden

    const reference = stroke?.points ?? guide?.points
    ink.hidden = !reference && !autonomy.path?.length
    if (ink.hidden) return
    if (ink.width !== canvas.width || ink.height !== canvas.height) {
      ink.width = canvas.width
      ink.height = canvas.height
    }
    const scale = ink.width / canvas.clientWidth
    ctx.clearRect(0, 0, ink.width, ink.height)
    for (const [i, camera] of rig.children.entries()) {
      const { x, y, width, height } = cameraViewport(ink.width, ink.height, i)
      ctx.save()
      ctx.translate(x, ink.height - y - height)
      ctx.beginPath()
      ctx.rect(0, 0, width, height)
      ctx.clip()
      ctx.translate(width / 2, height / 2)
      ctx.scale(scale, scale)
      paint(ctx, camera, width / scale, height / scale, autonomy.path, false)
      paint(ctx, camera, width / scale, height / scale, reference, true)
      ctx.restore()
    }
  }
  return { draw, reset }
}
