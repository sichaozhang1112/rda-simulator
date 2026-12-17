import './review.css'
import scenes from '../scenes.json'
import { STREET_MAP, WARNING_MARGIN } from '../simulation/boundary.js'
import { road, STOP_S } from '../simulation/sim.js'
import { spaces } from '../scene/parking.js'

const colors = {
  ego: '#d6fa71', vehicle: '#82bcfa', pedestrian: '#ffca74', cyclist: '#ff91c9', obstacle: '#bc9ee8',
  bollard: '#ffd055', wall: '#ff9e66', post: '#db9aff', structures: '#9cafbe', collision: '#ff766e',
  capture: '#46c7b4', warning: '#ffb650',
  guide: '#65dffc', planned: '#d6fa71', edge: '#a8b9c1', stop: '#ff926f',
}
const labels = {
  ego: 'Your car', vehicle: 'Vehicle', pedestrian: 'Pedestrian', cyclist: 'Cyclist', obstacle: 'Obstacle',
  bollard: 'Bollard', wall: 'Wall', post: 'Estimated post', structures: 'Estimated structures', collision: 'Collision',
  capture: 'Recorded path', warning: 'Map edge',
  guide: 'Guidance', planned: 'Planned path', edge: 'Boundary', stop: 'Stop line',
}

function timeLabel(seconds) {
  const centis = Math.round(seconds * 100)
  return Math.floor(centis / 6000) + ':' + (centis % 6000 / 100).toFixed(2).padStart(5, '0')
}

function drawNetwork(ctx) {
  ctx.save()
  ctx.beginPath()
  for (let s = -250; s <= 400; s++) {
    const { x, z, yaw } = road(s)
    ctx.lineTo(x - 1.8 * Math.cos(yaw), z - 1.8 * Math.sin(yaw))
  }
  ctx.strokeStyle = ctx.fillStyle = '#303a3e'
  ctx.lineWidth = 8.6
  ctx.stroke()
  ctx.strokeStyle = '#ab945d'
  ctx.lineWidth = 0.16
  ctx.stroke()
  const lane = road(STOP_S)
  ctx.translate(lane.x, lane.z)
  ctx.rotate(lane.yaw)
  ctx.fillRect(-200, -11.3, 400, 8.6)
  ctx.fillRect(2.5, 8, 3.2, 30)
  ctx.fillRect(7, -83, 33, 57)
  ctx.fillRect(2.5, -49, 4.5, 10)
  ctx.fillStyle = '#899092'
  ctx.fillRect(-1.615, -0.48, 3.23, 0.48)
  ctx.fillRect(-5.215, -14, 3.23, 0.48)
  ctx.fillRect(-8.8, -6.815, 0.48, 3.23)
  ctx.fillRect(4.72, -10.415, 0.48, 3.23)
  ctx.strokeStyle = '#556064'
  ctx.lineWidth = 0.1
  for (const { s, d, yaw, length, width } of spaces) {
    ctx.save()
    ctx.translate(d, STOP_S - s)
    ctx.rotate(yaw - lane.yaw)
    ctx.strokeRect(-width / 2, -length / 2, width, length)
    ctx.restore()
  }
  ctx.restore()
}

function drawBody(ctx, body, scale) {
  const { x, z, yaw } = body
  const type = body.kind ?? body.type ?? 'ego'
  const minimum = (type === 'wall' ? 5 : 3) / scale
  const width = Math.max(body.width ?? 1.8, minimum)
  const length = Math.max(body.length ?? 4.5, minimum)
  ctx.save()
  ctx.translate(x, z)
  ctx.rotate(yaw)
  ctx.fillStyle = colors[type]
  ctx.strokeStyle = '#0e151b'
  ctx.lineWidth = 1 / scale
  ctx.beginPath()
  if (type === 'post') ctx.arc(0, 0, Math.max(width / 2, 5 / scale), 0, Math.PI * 2)
  else if (type === 'pedestrian' || type === 'bollard') ctx.arc(0, 0, Math.max(width / 2, 3.5 / scale), 0, Math.PI * 2)
  else if (type === 'cyclist') {
    const w = Math.max(width, 7 / scale), l = Math.max(length, 12 / scale)
    ctx.roundRect(-w * 0.18, -l / 2, w * 0.36, l, w * 0.18)
    ctx.roundRect(-w / 2, -l * 0.32, w, l * 0.17, w * 0.08)
    ctx.moveTo(w * 0.4, 0)
    ctx.arc(0, 0, w * 0.4, 0, Math.PI * 2)
  } else ctx.roundRect(-width / 2, -length / 2, width, length, Math.min(width / 4, 0.4))
  ctx.fill()
  ctx.stroke()
  if (type === 'ego' || type === 'vehicle') {
    ctx.fillStyle = type === 'ego' ? '#34401c' : '#254363'
    ctx.fillRect(-width * 0.4, -length * 0.26, width * 0.8, length * 0.16)
    ctx.fillRect(-width * 0.37, length * 0.22, width * 0.74, length * 0.09)
  }
  if (type === 'ego') {
    ctx.translate(0, -length / 2)
    ctx.scale(1 / scale, 1 / scale)
    ctx.beginPath()
    ctx.moveTo(0, -13)
    ctx.lineTo(-6, -3)
    ctx.lineTo(6, -3)
    ctx.closePath()
    ctx.fillStyle = colors.ego
    ctx.fill()
  }
  ctx.restore()
}

function mapPath(lines = [], close = true) {
  const path = new Path2D()
  for (const points of lines) {
    points.forEach(([x, z], i) => i ? path.lineTo(x, z) : path.moveTo(x, z))
    if (close) path.closePath()
  }
  return path
}

function drawPerception(ctx, frame, scale) {
  ctx.rotate(-frame.yaw)
  ctx.translate(-frame.x, -frame.z)
  const { bev, guide, path } = frame.autonomy
  function lines(points, color, width) {
    ctx.strokeStyle = color
    ctx.lineWidth = width / scale
    ctx.stroke(mapPath(points, false))
  }
  ctx.lineJoin = 'round'
  if (bev) {
    lines(bev.edges, colors.edge, 2)
    lines(bev.stops, colors.stop, 4)
    for (const object of bev.objects) drawBody(ctx, object, scale)
  }
  if (path?.length) lines([path], colors.planned, 5)
  if (guide) {
    ctx.setLineDash([7 / scale, 5 / scale])
    lines([guide.points], colors.guide, 2.5)
    ctx.setLineDash([])
  }
  drawBody(ctx, frame, scale)
  if (guide) {
    const [x, z] = guide.points.at(-1)
    ctx.strokeStyle = colors.guide
    ctx.lineWidth = 3 / scale
    ctx.beginPath()
    ctx.arc(x, z, 7 / scale, 0, 2 * Math.PI)
    ctx.stroke()
  }
}

function mapView(element, { trajectory, collisions, scene, map }) {
  const canvas = element.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  const route = new Path2D()
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const { x, z } of trajectory) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, z)
    bottom = Math.max(bottom, z)
    route.lineTo(x, z)
  }
  // Road polygons overlap and have mixed winding. Fill each separately so
  // intersections stay paved, then cut only the explicitly mapped islands.
  const roads = (map?.roads ?? []).map(ring => mapPath([ring]))
  const holes = mapPath(map?.holes)
  const lanes = mapPath(map?.lanes, false)
  const walkways = mapPath(map?.walkways)
  const crosswalks = mapPath(map?.crosswalks)
  const capture = map?.track && mapPath([map.track], false)
  const image = new Image()
  if (map?.image) {
    image.onload = () => draw()
    image.onerror = () => {
      element.querySelector('.structures').textContent = 'Structure overlay unavailable'
    }
    image.src = map.image
  }
  let frame = trajectory.at(-1), perception = false
  let zoom = 1, minZoom = 0.4, dx = 0, dy = 0, pointer
  const centerX = (right + left) / 2, centerZ = (bottom + top) / 2
  function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) return
    const ratio = Math.min(window.devicePixelRatio, 2)
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
    }
    const target = frame.autonomy?.guide?.points.at(-1)
    const distance = target ? Math.hypot(target[0] - frame.x, target[1] - frame.z) : 0
    const fit = perception
      ? Math.min(width - 40, height - 110) / (2 * Math.max(22, distance))
      : Math.min(26, Math.max(1, width - 60) / (right - left + 16), Math.max(1, height - 60) / (bottom - top + 16))
    const scale = zoom * fit
    const ox = dx + width / 2 - (perception ? 0 : scale * centerX)
    const oz = dy + height / 2 - (perception ? 0 : scale * centerZ)
    const grid = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find(m => m * scale >= 42) ?? 200
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = '#ffffff0c'
    for (let x = ox % (grid * scale); x < width; x += grid * scale) ctx.fillRect(Math.round(x), 0, 1, height)
    for (let y = oz % (grid * scale); y < height; y += grid * scale) ctx.fillRect(0, Math.round(y), width, 1)
    if (perception) {
      ctx.save()
      ctx.translate(ox, oz)
      ctx.scale(scale, scale)
      drawPerception(ctx, frame, scale)
      ctx.restore()
    } else {
      drawRoute(ox, oz, scale, fit)
    }
    ctx.fillStyle = '#bac4c7'
    ctx.font = '12px ui-monospace, monospace'
    ctx.fillRect(20, height - 20, grid * scale, 2)
    ctx.fillRect(20, height - 24, 2, 6)
    ctx.fillRect(18 + grid * scale, height - 24, 2, 6)
    ctx.fillText(grid + ' m', 20, height - 31)
  }

  function drawRoute(ox, oz, scale, fit) {
    ctx.save()
    ctx.translate(ox, oz)
    ctx.scale(scale, scale)
    if (scene === 'synthetic') {
      drawNetwork(ctx)
    } else {
      const width = canvas.clientWidth, height = canvas.clientHeight
      const { x, z, size } = STREET_MAP
      // Even a short drive can zoom out to see all four edges.
      const halfWidth = Math.max(centerX - x, x + size - centerX)
      const halfHeight = Math.max(centerZ - z, z + size - centerZ)
      minZoom = Math.min(0.4, width / (2 * halfWidth + 16) / fit, height / (2 * halfHeight + 16) / fit)
      // The converter retains whole road polygons that intersect the map.
      ctx.save()
      ctx.beginPath()
      ctx.rect(x, z, size, size)
      ctx.clip()
      ctx.strokeStyle = '#728087'
      ctx.lineWidth = 1.8 / scale
      for (const road of roads) ctx.stroke(road)
      ctx.fillStyle = '#354047'
      for (const road of roads) ctx.fill(road)
      ctx.fillStyle = '#13191b'
      ctx.fill(holes)
      ctx.fillStyle = '#28443f'
      ctx.fill(walkways)
      ctx.fillStyle = '#687673'
      ctx.fill(crosswalks)
      ctx.strokeStyle = '#a7b5bc85'
      ctx.lineWidth = 1 / scale
      ctx.setLineDash([1.2, 1.2])
      ctx.stroke(lanes)
      ctx.setLineDash([])
      if (image.complete && image.naturalWidth) ctx.drawImage(image, x, z, size, size)
      if (capture) {
        ctx.strokeStyle = colors.capture
        ctx.lineWidth = 1.5 / scale
        ctx.setLineDash([6 / scale, 4 / scale])
        ctx.stroke(capture)
        ctx.setLineDash([])
      }
      ctx.strokeStyle = colors.warning + '80'
      ctx.lineWidth = 2 * WARNING_MARGIN
      ctx.strokeRect(x, z, size, size)
      ctx.restore()
      ctx.strokeStyle = colors.warning
      ctx.lineWidth = 1.5 / scale
      ctx.strokeRect(x, z, size, size)
    }
    ctx.strokeStyle = colors.ego
    ctx.lineWidth = 2.5 / scale
    ctx.lineJoin = 'round'
    ctx.stroke(route)
    const start = trajectory[0]
    ctx.fillStyle = colors.ego
    ctx.beginPath()
    ctx.arc(start.x, start.z, 4 / scale, 0, 2 * Math.PI)
    ctx.fill()
    for (const actor of frame.actors ?? []) drawBody(ctx, actor, scale)
    drawBody(ctx, frame, scale)
    ctx.restore()
    for (const [i, event] of collisions.entries()) {
      const x = ox + event.x * scale, y = oz + event.z * scale
      ctx.beginPath()
      ctx.arc(x, y, 9, 0, Math.PI * 2)
      ctx.strokeStyle = colors.collision
      ctx.lineWidth = 2.5
      ctx.stroke()
      ctx.fillStyle = colors.collision
      ctx.font = 'bold 12px system-ui'
      ctx.fillText('#' + (i + 1), x + 12, y - 8)
    }
  }

  // Preserve the world coordinate under the pointer through each wheel step.
  function magnify(factor, x = 0, y = 0) {
    const next = Math.max(minZoom, Math.min(12, zoom * factor))
    dx = x + (dx - x) * next / zoom
    dy = y + (dy - y) * next / zoom
    zoom = next
    draw()
  }
  element.querySelector('.zoom-in').onclick = () => magnify(1.5)
  element.querySelector('.zoom-out').onclick = () => magnify(1 / 1.5)
  const fitButton = element.querySelector('.fit')
  function resetView() {
    zoom = 1
    dx = dy = 0
    draw()
  }
  fitButton.onclick = resetView
  canvas.onwheel = event => {
    event.preventDefault()
    magnify(Math.exp(-event.deltaY * 0.002), event.offsetX - canvas.clientWidth / 2, event.offsetY - canvas.clientHeight / 2)
  }
  canvas.onpointerdown = event => {
    if (!event.isPrimary) return
    canvas.setPointerCapture(event.pointerId)
    pointer = { x: event.clientX - dx, y: event.clientY - dy }
  }
  canvas.onpointermove = event => {
    if (!pointer || !canvas.hasPointerCapture(event.pointerId)) return
    dx = event.clientX - pointer.x
    dy = event.clientY - pointer.y
    draw()
  }
  canvas.onlostpointercapture = () => { pointer = null }
  return {
    show(next) {
      frame = next
      if (perception !== Boolean(frame.autonomy)) {
        perception = Boolean(frame.autonomy)
        minZoom = 0.4
        fitButton.textContent = perception ? 'Recenter' : 'Fit route'
        canvas.ariaLabel = perception ? 'Camera BEV and planned path. Drag to pan.' : 'Top-down route, traffic and collision points. Drag to pan.'
        return resetView()
      }
      draw()
    },
    dispose() {
      image.onload = image.onerror = null
    },
  }
}

export function mountReview(element, record) {
  if (!record?.trajectory.length) {
    element.innerHTML = '<div class="empty"><h1>No drive to replay</h1><p>Finish a drive to review your route and any detected collisions.</p></div>'
    return () => element.replaceChildren()
  }
  const { trajectory, collisions, scene, delayMs } = record
  const hasPerception = trajectory.some(frame => frame.autonomy)
  const hasRoute = trajectory.some(frame => !frame.autonomy)
  const bevLegend = ['guide', 'planned', 'edge', 'stop', 'vehicle', 'obstacle']
  if (scene === 'synthetic') bevLegend.push('wall', 'bollard')
  else bevLegend.push('pedestrian', 'cyclist', 'post')
  function legendItems(keys) {
    return keys.map(key => `<span class="${key}" style="--key:${colors[key]}">${labels[key]}</span>`).join('')
  }
  const title = scene === 'synthetic' ? 'Synthetic road network' : `${scenes[scene].city} · ${scene}`
  const hasPosts = trajectory[0].actors?.some(actor => actor.kind === 'post')
  const hasCyclists = scene !== 'synthetic' && trajectory.some(frame => frame.actors?.some(actor => actor.type === 'cyclist'))
  const legend = scene === 'synthetic'
    ? ['ego', 'vehicle', 'wall', 'bollard', 'obstacle', 'collision']
    : ['ego', 'vehicle', 'pedestrian', ...(hasCyclists ? ['cyclist'] : []), 'collision']
  if (record.map?.track) legend.push('capture')
  if (scene !== 'synthetic') legend.push('warning')
  if (hasPosts) legend.push('post')
  if (record.map?.image) legend.push('structures')
  const capture = record.map?.track
    ? 'The dashed path is for reference. Only crossing the orange map edge ends the drive. '
    : scene === 'synthetic' ? '' : 'Capture path unavailable. '
  const coverage = scene === 'synthetic'
    ? 'Detection covers vehicles and modeled obstacles. This scene has no pedestrians.'
    : hasPosts
      ? 'Detection covers annotated vehicles, pedestrians and two estimated posts. Other structures are for context only.'
      : `Detection covers annotated ${hasCyclists ? 'vehicles, pedestrians and cyclists' : 'vehicles and pedestrians'}. Walkways and estimated structures are excluded from collision checks.`
  const duration = trajectory.at(-1).time
  let distance = 0
  for (let i = 1; i < trajectory.length; i++) {
    const a = trajectory[i - 1], b = trajectory[i]
    distance += Math.hypot(b.x - a.x, b.z - a.z)
  }
  element.innerHTML = `
    <div class="replay-map">
      <div class="map-view">
        <canvas aria-label="Top-down route, traffic and collision points. Drag to pan."></canvas>
        <div class="telemetry"><b aria-label="Gear"></b><span></span></div>
        <div class="map-tools">
          <button class="zoom-out" aria-label="Zoom out">−</button>
          <button class="zoom-in" aria-label="Zoom in">+</button>
          <button class="fit">Fit route</button>
        </div>
      </div>
      <div class="playback">
        <button type="button" class="play primary">Play</button>
        <output></output>
        <input type="range" aria-label="Replay time" min="0" step="any">
        <span>${timeLabel(duration)}</span>
      </div>
    </div>
    <aside>
      <h1>${title}</h1>
      ${hasPerception ? `
      <div class="plan-details">
        <small>Auto · Camera BEV</small>
        <dl>
          <div><dt>Guidance</dt><dd class="intent"></dd></div>
          <div><dt>Planner</dt><dd class="phase"></dd></div>
          <div><dt>Target speed</dt><dd class="target-speed"></dd></div>
          <div><dt>Steering</dt><dd class="steering-angle"></dd></div>
          <div><dt>Brake</dt><dd class="braking"></dd></div>
          <div><dt>Throttle</dt><dd class="acceleration"></dd></div>
        </dl>
        <div class="legend">${legendItems(bevLegend)}</div>
        <p class="coverage">The car faces up. The circle marks the requested destination. Only the recorded camera estimates are shown here.</p>
      </div>` : ''}
      ${hasRoute ? `
      <div class="route-details">
        ${hasPerception ? '<small>Manual · Route map</small>' : ''}
        <dl>
          <div><dt>Distance</dt><dd>${distance.toFixed(1)} m</dd></div>
          <div><dt>Input delay</dt><dd>${delayMs} ms</dd></div>
        </dl>
        <div class="legend">${legendItems(legend)}</div>
        <h2>Collisions <span>${collisions.length}</span></h2>
        <div class="events"></div>
        <p class="coverage">${capture}${coverage}</p>
      </div>` : ''}
    </aside>`
  const get = selector => element.querySelector(selector)
  const play = get('.play'), slider = get('input'), output = get('output')
  const events = get('.events')
  const canvas = get('canvas')
  const gear = get('.telemetry b'), speed = get('.telemetry span')
  const view = mapView(element, record)
  const planDetails = get('.plan-details'), routeDetails = get('.route-details')
  let time = duration, request = null, epoch

  function seek(seconds) {
    time = Math.min(seconds, duration)
    slider.value = time
    output.textContent = timeLabel(time)
    slider.setAttribute('aria-valuetext', output.textContent)
    let low = 0, high = trajectory.length
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2)
      if (trajectory[mid].time <= time) low = mid
      else high = mid
    }
    const frame = trajectory[low]
    gear.textContent = frame.gear ?? (frame.reverse ? 'R' : 'D')
    speed.textContent = (Math.abs(frame.speed) * 3.6).toFixed(1) + ' km/h'
    const plan = frame.autonomy
    if (planDetails) planDetails.hidden = !plan
    if (routeDetails) routeDetails.hidden = Boolean(plan)
    if (plan) {
      const { guide } = plan
      get('.intent').textContent = guide ? guide.mode + (guide.points.length === 1 ? ' · point' : ' · line') : 'None'
      get('.phase').textContent = plan.status
      get('.target-speed').textContent = guide ? (plan.speed * 3.6).toFixed(1) + ' km/h' : '—'
      get('.steering-angle').textContent = Math.round(frame.wheel * 180 / Math.PI) + '°'
      get('.braking').textContent = Math.round(frame.brake * 100) + '%'
      get('.acceleration').textContent = Math.round(frame.throttle * 100) + '%'
    }
    view.show(frame)
  }
  function pause() {
    cancelAnimationFrame(request)
    request = null
    play.textContent = 'Play'
  }
  function tick(now) {
    seek(Math.max(0, (now - epoch) / 1000))
    if (time >= duration) pause()
    else request = requestAnimationFrame(tick)
  }
  play.disabled = slider.disabled = !duration
  slider.max = duration
  play.onclick = () => {
    if (request !== null) return pause()
    if (time >= duration) seek(0)
    play.textContent = 'Pause'
    epoch = performance.now() - time * 1000
    request = requestAnimationFrame(tick)
  }
  slider.oninput = () => {
    pause()
    seek(slider.valueAsNumber)
  }
  if (events && !collisions.length) events.textContent = 'No detected collisions'
  for (const [i, event] of events ? collisions.entries() : []) {
    const button = document.createElement('button')
    const detail = document.createElement('span')
    const kind = trajectory[0].actors?.find(actor => actor.id === event.id)?.kind ?? event.type
    button.textContent = '#' + (i + 1) + '   ' + labels[kind] + ' · ' + event.id
    detail.textContent = timeLabel(event.time) + '   X ' + event.x.toFixed(1) + ' m   Z ' + event.z.toFixed(1) + ' m'
    button.append(detail)
    button.onclick = () => { pause(); seek(event.time) }
    events.append(button)
  }
  const observer = new ResizeObserver(() => seek(time))
  observer.observe(canvas)
  seek(duration)
  return () => {
    pause()
    observer.disconnect()
    view.dispose()
    element.replaceChildren()
  }
}
