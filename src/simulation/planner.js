import { HALF_LENGTH, HALF_WIDTH, STEER_RATE, WHEELBASE } from './sim.js'

const cruise = 6 // m/s
const stride = 1.2
const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

// Resample by distance, so slowing the brush down doesn't change the cost of
// following a section. A stroke that doubles back needs a stop before shifting.
function reference(car, goals) {
  const points = [[car.x, car.z]]
  for (const goal of goals) {
    const start = points.at(-1)
    const n = Math.floor(distance(start, goal) / stride)
    for (let i = 1; i <= n; i++) {
      points.push([start[0] + (goal[0] - start[0]) * i / n, start[1] + (goal[1] - start[1]) * i / n])
    }
  }
  if (distance(points.at(-1), goals.at(-1)) > 0.5) points.push(goals.at(-1))
  else points[points.length - 1] = goals.at(-1)
  return points
}

function leg(car, points, index) {
  let end = index + 1
  while (end < points.length - 1) {
    const a = points[end - 1], b = points[end], c = points[end + 1]
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])
    if (dot < -0.7 * distance(a, b) * distance(b, c)) break
    end++
  }
  end = Math.min(points.length - 1, end)
  const [x, z] = points[Math.min(end, index + 3)]
  const gear = (x - car.x) * Math.sin(car.yaw) - (z - car.z) * Math.cos(car.yaw) < 0 ? 'R' : 'D'
  return { points, index, end, gear }
}

// A road edge is a thin oriented rectangle, tested on the same four separating
// axes as a vehicle. Keep a margin around the full body, including both bumpers.
function segment([[x, z], [u, v]]) {
  const width = Math.hypot(u - x, v - z)
  return { x: (x + u) / 2, z: (z + v) / 2, width, length: 0, yaw: Math.atan2(v - z, u - x) }
}

function box({ x, z, width, length, yaw = 0, vx = 0, vz = 0 }) {
  return { x, z, vx, vz, c: Math.cos(yaw), s: Math.sin(yaw), w: width / 2, l: length / 2,
    radius: (width + length) / 2 + 3 }
}

// Reserve the swept footprint of crossing and oncoming traffic. A path
// that arrives first can still leave the car stopped in another's way.
function prediction(car, object) {
  const { x, z, vx = 0, vz = 0, width, length, yaw = 0 } = object
  const speed = Math.hypot(vx, vz)
  const along = vx * Math.sin(car.yaw) - vz * Math.cos(car.yaw)
  if (speed < 0.15 || along > speed * Math.cos(Math.PI / 6)) return box(object)
  const heading = Math.atan2(vx, -vz)
  const c = Math.abs(Math.cos(heading - yaw)), s = Math.abs(Math.sin(heading - yaw))
  return box({ x: x + 2 * vx, z: z + 2 * vz, yaw: heading,
    width: width * c + length * s, length: length * c + width * s + 4 * speed })
}

function overlap(pose, boxes, t) {
  const { x, z, yaw } = pose
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const w = HALF_WIDTH + 0.23, l = HALF_LENGTH + 0.32
  for (const b of boxes) {
    const dx = b.x + b.vx * t - x, dz = b.z + b.vz * t - z
    if (Math.abs(dx) > b.radius || Math.abs(dz) > b.radius) continue
    if (b.l === 0 && pose.margin !== undefined) {
      const along = Math.max(0, Math.abs(dx * b.c + dz * b.s) - b.w)
      const across = dx * b.s - dz * b.c
      pose.margin = Math.min(pose.margin, along ** 2 + across ** 2)
    }
    const cos = Math.abs(c * b.c + s * b.s), sin = Math.abs(c * b.s - s * b.c)
    if (Math.abs(dx * c + dz * s) <= w + cos * b.w + sin * b.l
      && Math.abs(dx * s - dz * c) <= l + cos * b.l + sin * b.w
      && Math.abs(dx * b.c + dz * b.s) <= b.w + cos * w + sin * l
      && Math.abs(dx * b.s - dz * b.c) <= b.l + cos * l + sin * w) return b
  }
}

function arc(from, command, sign, obstacles, times) {
  let { x, z, yaw, steer } = from
  const ds = sign * stride / 3
  const pose = { margin: 4 }
  for (const { t, gain, maxTurn } of times) {
    steer += clamp((command - steer) * gain, -maxTurn, maxTurn)
    const slip = Math.atan(Math.tan(steer) / 2)
    const turn = ds * 2 * Math.sin(slip) / WHEELBASE
    x += ds * Math.sin(yaw + slip + turn / 2)
    z -= ds * Math.cos(yaw + slip + turn / 2)
    yaw += turn
    pose.x = x
    pose.z = z
    pose.yaw = yaw
    if (overlap(pose, obstacles, t)) return
  }
  return { ...pose, steer, command, parent: from }
}

// Search a bounded lattice of steering commands. Keep distinct poses so one
// blocked corridor cannot discard both sides of an obstacle before reaching it.
function search(car, route, bev, through) {
  const { points, index, end, gear } = route
  const sign = gear === 'R' ? -1 : 1
  const limit = sign < 0 ? 2 : cruise
  const obstacles = bev.objects.map(object => prediction(car, object))
  let curb
  for (const edge of bev.edges) {
    for (let i = 1; i < edge.length; i++) {
      const b = box(segment([edge[i - 1], edge[i]]))
      obstacles.push(b)
      // Near a curb, finish parallel so neither end hangs out of the bay.
      const dx = points[end][0] - b.x, dz = points[end][1] - b.z
      if (!through && !route.passed && b.w >= HALF_LENGTH && Math.abs(dx * b.c + dz * b.s) <= b.w
        && Math.abs(dx * b.s - dz * b.c) < 2) curb = b
    }
  }
  const root = { x: car.x, z: car.z, yaw: car.yaw, steer: car.steer, cost: 0, command: car.steer }
  let layer = [root], best = root
  let t = 0, blocked = false
  const layers = through ? 18 : Math.max(1, Math.min(18, end - index))
  for (let i = 1; i <= layers; i++) {
    let [tx, tz] = points[Math.min(index + i, end)]
    if (through && index + i > end) {
      const [px, pz] = points[Math.max(0, end - 4)]
      const ratio = (index + i - end) * stride / Math.max(0.1, Math.hypot(tx - px, tz - pz))
      tx += (tx - px) * ratio
      tz += (tz - pz) * ratio
    }
    const times = []
    for (let j = 0; j < 3; j++) {
      const speed = Math.min(limit, Math.sqrt(car.speed ** 2 + 3 * (i - 1 + (j + 1) / 3) * stride))
      const dt = stride / (3 * speed)
      t += dt
      times.push({ t: Math.min(4, t), gain: 1 - Math.exp(-dt / 0.18), maxTurn: STEER_RATE * dt })
    }
    const cells = new Map()
    for (const node of layer) {
      for (const command of [-0.54, -0.31, -0.16, -0.06, 0, 0.06, 0.16, 0.31, 0.54]) {
        const child = arc(node, command, sign, obstacles, times)
        if (!child) continue
        const { x, z, yaw } = child
        const deviation = Math.sqrt(1 + (x - tx) ** 2 + (z - tz) ** 2) - 1
        const cost = 2 * deviation + 3 * (2 - Math.sqrt(child.margin)) ** 2
        child.cost = node.cost + cost + 1.2 * command ** 2 + 3 * (command - node.command) ** 2
        if (curb && end - index - i <= 3) {
          const side = (x - points[end][0]) * curb.s - (z - points[end][1]) * curb.c
          const angle = Math.cos(yaw) * curb.c + Math.sin(yaw) * curb.s
          child.cost += 2 * side ** 2 + 12 * angle ** 2
        }
        const key = Math.round(x * 3) + ',' + Math.round(z * 3) + ',' + Math.round(yaw * 12)
        if (!cells.has(key) || cells.get(key).cost > child.cost) cells.set(key, child)
      }
    }
    if (!cells.size) {
      blocked = true
      break
    }
    layer = [...cells.values()].sort((a, b) => a.cost - b.cost).slice(0, 18)
    best = layer[0]
  }
  const path = []
  while (best.parent) {
    path.push(best)
    best = best.parent
  }
  return { path: path.reverse(), blocked, limit }
}

// A nearby obstruction or a sharp angle may require room to turn. Move in
// the opposite gear only if both this leg and the return approach are clear.
function initialLeg(car, guide, bev) {
  const route = leg(car, reference(car, guide.points), 0)
  if (car.speed || route.end !== route.points.length - 1) return route
  const direct = search(car, route, bev, false)
  const goal = route.points[route.end]
  function reaches({ path, blocked }) {
    if (blocked) return false
    const { x, z } = path.at(-1)
    return path.length === 18 || distance([x, z], goal) < 1.8
  }
  if (reaches(direct) || direct.path.length > 6) return route
  if (bev.objects.some(o => Math.hypot(o.vx, o.vz) > 0.15 && Math.hypot(o.x - car.x, o.z - car.z) < 10)) return route
  for (const size of [3.6, 6]) {
    const d = route.gear === 'R' ? size : -size
    const target = [car.x + d * Math.sin(car.yaw), car.z - d * Math.cos(car.yaw)]
    const setup = leg(car, reference(car, [target]), 0)
    const back = search(car, setup, bev, false)
    if (back.blocked) continue
    const pose = { ...back.path.at(-1), speed: 0 }
    const next = leg(pose, reference(pose, guide.points), 0)
    if (reaches(search(pose, next, bev, false))) return { ...setup, setup: true }
  }
  return route
}

export function plan(car, guide, bev, previous) {
  const here = [car.x, car.z]
  let route = previous?.route ?? initialLeg(car, guide, bev)
  let { points, index, end } = route
  while (index < end && distance(here, points[index + 1]) < distance(here, points[index])) index++
  route = { ...route, index }
  if (distance(here, points[end]) < 0.6 && car.speed === 0) {
    if (route.setup) route = leg(car, reference(car, guide.points), 0)
    else if (end < points.length - 1) route = leg(car, points, end)
  }
  const final = !route.setup && route.end === route.points.length - 1
  let through = final && guide.mode === 'drive' && !route.passed
  if (through && distance(here, route.points[route.end]) < 0.8) {
    const d = route.gear === 'R' ? -6 : 16
    const tail = [car.x + d * Math.sin(car.yaw), car.z - d * Math.cos(car.yaw)]
    route = { ...leg(car, reference(car, [tail]), 0), passed: true }
    through = false
  }
  const gear = route.gear
  const goal = route.points[route.end]
  const gap = distance(here, goal)
  const along = ((goal[0] - car.x) * Math.sin(car.yaw) - (goal[1] - car.z) * Math.cos(car.yaw)) * (gear === 'R' ? -1 : 1)
  const result = { path: [here], steer: 0, speed: 0, gear, route }
  if (car.speed && car.gear !== gear) return { ...result, status: 'Changing gear' }
  if (!through && (gap < 0.6 || route.passed) && along < 0.15) {
    return { ...result, gear: final && !car.speed ? 'P' : gear, status: !car.speed ? 'Parked' : 'Stopping' }
  }
  if (route.index === route.end && along < 0.15) return { ...result, status: 'Blocked' }

  // Re-aim a point from the current pose. The original straight chord may
  // cut far outside the road when the destination is beyond a bend.
  let target = route
  if (guide.points.length === 1 && gap > 3) {
    const points = reference(car, [goal])
    target = { ...route, points, index: 0, end: points.length - 1 }
  }
  const { path, blocked, limit } = search(car, target, bev, through)
  let remaining = through ? Infinity : gap < 2 ? along : gap
  let status = route.passed ? 'Passed goal' : gear === 'R' ? 'Reversing' : 'Driving'
  if (blocked) {
    remaining = Math.min(remaining, Math.max(0, path.length * stride - 0.8))
    status = 'Blocked'
  }

  // Stop bars are ordered left to right on approach. Retain the relevant bar
  // as it leaves the cameras under the hood, and don't stop twice at it.
  let stop = previous?.stop
  for (const line of bev.stops) {
    const bar = box(segment(line))
    if (Math.cos(car.yaw) * bar.c + Math.sin(car.yaw) * bar.s < 0.5) continue
    if (stop && Math.hypot(stop.x - bar.x, stop.z - bar.z) < 2) continue
    if (path.some(p => overlap(p, [bar], 0))) stop = bar
  }
  if (stop) {
    const ahead = (stop.x - car.x) * stop.s - (stop.z - car.z) * stop.c
    const room = ahead - HALF_LENGTH - 0.85
    if (!car.speed && room < 0.6 && stop.until === undefined) stop = { ...stop, until: car.time + 1.2 }
    if (gear === 'D' && room < remaining && (stop.until === undefined || car.time < stop.until)) {
      remaining = Math.max(0, room)
      status = 'Stop line'
    }
    if (ahead > -3) result.stop = stop
  }
  // Compensate for the tracking loop and the interval between plans.
  const stoppingSpeed = Math.sqrt(3.4 * Math.max(0, remaining)) - 0.50
  let speed = clamp(stoppingSpeed, 0, limit)
  for (const [i, node] of path.entries()) {
    const curvature = Math.abs(Math.tan(node.steer)) / WHEELBASE
    speed = Math.min(speed, Math.sqrt(1.65 / curvature + 3.4 * i * stride))
    if ((i + 1) * stride <= remaining) result.path.push([node.x, node.z])
  }
  if (!blocked && !through && status !== 'Stop line' && stoppingSpeed < limit) status = 'Stopping'
  return { ...result, speed, status, steer: path[0]?.command ?? 0 }
}

export function track(car, plan) {
  const { gear, steer, speed } = plan
  const drag = 0.15 + 0.002 * car.speed ** 2
  const drive = gear === 'R' ? 1.8 * (1 - car.speed / 3) : 2.9 * (1 - car.speed / 18)
  const urgent = speed === 0 && plan.status === 'Blocked'
  const force = clamp(4 * (speed - car.speed), urgent ? -7.2 : -2.5, 1.65) + drag
  const brake = speed === 0 && car.speed < 0.35 ? 0.25 : clamp(-force / 7.2, 0, 1)
  const throttle = brake ? 0 : clamp(force / Math.max(0.01, drive), 0, 1)
  return { gear, steer, throttle, brake, down: brake > 0 }
}
