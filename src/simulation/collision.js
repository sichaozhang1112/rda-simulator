import { road, STOP_S } from './sim.js'
import { lengths, widths } from './traffic.js'
import { parked } from './layout.js'
import { spaces } from '../scene/parking.js'
import { fixtures } from './fixtures.js'

function vehicle(id, { x, z, yaw, model }) {
  return { id, type: 'vehicle', x, z, yaw, length: lengths[model], width: widths[model] }
}

const fixed = parked.map((car, i) => vehicle(`parked-${i}`, car)).concat(fixtures)
function obstacle(id, s, d, length, width = length, along = 0) {
  const lane = road(s)
  const yaw = lane.yaw
  const x = lane.x + d * Math.cos(yaw) + along * Math.sin(yaw)
  const z = lane.z + d * Math.sin(yaw) - along * Math.cos(yaw)
  fixed.push({ id, type: 'obstacle', x, z, yaw, length, width })
}

// Ground-level footprints from parking.js, scenery.js and the driveway mailboxes.
// Each post includes its reflector or base, without a second hit for the same fixture.
const crossing = STOP_S + 7
for (const sign of [-1, 1]) {
  obstacle(`stop-main-${sign}`, crossing - sign * 6.45, -1.8 + sign * 4.7, 0.1)
  obstacle(`stop-cross-${sign}`, crossing - sign * 4.7, -1.8 - sign * 6.45, 0.1)
  for (let d = 18; d <= 180; d += 18) {
    for (const side of [-1, 1]) {
      obstacle(`cross-post-${sign}-${side * d}`, crossing + sign * 4.6, side * d, 0.095, 0.06)
    }
  }
}
for (let s = -90; s <= 240; s += 30) obstacle(`pole-${s}`, s, -10, 0.35)
for (let s = -54; s < 220; s += 12) {
  if (Math.abs(s - crossing) >= 9) obstacle(`post-${s}`, s, -5.89, 0.056, 0.09)
}
for (const s of [-36, 6, 55]) obstacle(`mailbox-${s}`, s, 3.785, 0.26, 0.54, 3.4)
obstacle('parking-sign-street', 82, 6, 0.1)
obstacle('parking-sign-lot', 157, 5.4, 0.1)
obstacle('curb-street', 97, 5.65, 29.976, 0.21)
obstacle('curb-outer', 174.5, 40, 57, 0.22)
obstacle('curb-entry', 152.5, 7, 13, 0.22)
obstacle('curb-exit', 186, 7, 34, 0.22)
for (const s of [146, 203]) obstacle(`curb-${s}`, s, 23.5, 0.22, 33)
for (const s of [149, 174, 199]) obstacle(`lamp-${s}`, s, 39.6, 0.64)
for (const [i, { s, d }] of spaces.entries()) {
  if (d === 11 || d === 36) obstacle(`wheel-stop-${i}`, s, d + (d === 11 ? -2.65 : 2.65), 1.8, 0.2)
}

export function syntheticActors(traffic) {
  return traffic.map((car, i) => vehicle(`npc-${i}`, car)).concat(fixed)
}

// Clip a convex polygon against one edge of the ego body, including tangencies.
function clip(points, axis, sign, limit) {
  const result = []
  let prev = points.at(-1)
  // A rotated edge can land a few ulps past an exactly touching face.
  const distance = p => sign * p[axis] - limit - 1e-10
  for (const p of points) {
    const a = distance(prev), b = distance(p)
    if ((a > 0) !== (b > 0)) {
      const t = a / (a - b)
      result.push([prev[0] + (p[0] - prev[0]) * t, prev[1] + (p[1] - prev[1]) * t])
    }
    if (b <= 0) result.push(p)
    prev = p
  }
  return result
}

export function contacts(car, actors) {
  const hits = []
  const c = Math.cos(car.yaw), s = Math.sin(car.yaw)
  for (const actor of actors) {
    const dx = actor.x - car.x, dz = actor.z - car.z
    const limit = 2.43 + (actor.length + actor.width) / 2
    if (Math.abs(dx) > limit || Math.abs(dz) > limit) continue
    const yaw = actor.yaw - car.yaw
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const right = dx * c + dz * s, back = dz * c - dx * s
    const w = actor.width / 2, l = actor.length / 2
    function corner(x, z) {
      return [right + x * cos - z * sin, back + x * sin + z * cos]
    }
    let points = [corner(-w, -l), corner(w, -l), corner(w, l), corner(-w, l)]
    for (const sign of [-1, 1]) {
      points = clip(points, 0, sign, 0.9)
      points = clip(points, 1, sign, 2.25)
    }
    if (!points.length) continue
    // A convex combination of intersection vertices lies inside both rectangles.
    let x = car.x, z = car.z
    for (const [u, v] of points) {
      x += (u * c - v * s) / points.length
      z += (u * s + v * c) / points.length
    }
    hits.push({ id: actor.id, type: actor.type, time: car.time, x, z })
  }
  return hits
}
