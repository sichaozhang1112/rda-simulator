import { STEP } from './sim.js'

// Only the car following the capture vehicle can yield. Keep its recorded path
// and start times, slowing its own clock without changing the ego car or other tracks.
export function createFollower(meta, id) {
  const [right, , back] = meta.worldToLocal
  // A recording can end with the front bumper reaching the ego car, before
  // the following vehicle's center passes the capture origin.
  const follower = meta.annotations.find(({ type, index, width, length }) => {
    if (type !== 'vehicle' || index === undefined) return false
    const poses = meta.cars[index]
    const [, x, y] = poses[0]
    return back[0] * x + back[1] * y > 0 && poses.some(([, a, b]) =>
      Math.abs(right[0] * a + right[1] * b) < width / 2 &&
      Math.abs(back[0] * a + back[1] * b) < length / 2 + 2.25)
  })
  if (!follower) throw new Error(`Missing follower in scene ${id}`)
  const { index, length, width } = follower
  const path = meta.cars[index].map(([t, x, y]) => ({
    t, x: right[0] * x + right[1] * y, z: back[0] * x + back[1] * y,
  }))
  const segments = []
  let distance = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i]
    const dx = b.x - a.x, dz = b.z - a.z
    const size = Math.hypot(dx, dz)
    if (!size) continue
    segments.push({ ...a, end: b.t, distance, size, ux: dx / size, uz: dz / size, speed: size / (b.t - a.t) })
    distance += size
  }
  // Extend only the headway projection to the origin for a truncated approach.
  // The zero-duration segment can never advance the recorded vehicle.
  const last = path.at(-1)
  if (last.z > 0 && Math.abs(last.x) < width / 2) {
    segments.push({ ...last, end: last.t, distance, size: last.z, ux: 0, uz: -1 })
  }
  return { time: 0, rate: 1, index, length, width, segments }
}

export function stepFollower(follower, car) {
  const { segments, time } = follower
  const current = segments.find(p => p.end > time)
  if (!current || time < current.t) {
    follower.time += STEP
    return
  }
  // Measure headway along the recorded curve, including a turned car's overhang.
  const progress = current.distance + (time - current.t) * current.speed
  let nearest = Infinity, gap = Infinity
  for (const p of segments) {
    const dx = car.x - p.x, dz = car.z - p.z
    const along = Math.max(0, Math.min(p.size, dx * p.ux + dz * p.uz))
    const side = Math.hypot(dx - along * p.ux, dz - along * p.uz)
    if (side >= nearest) continue
    nearest = side
    const angle = car.yaw - Math.atan2(p.ux, -p.uz)
    const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
    const ahead = p.distance + along - progress
    const blocked = side < follower.width / 2 + 0.9 * c + 2.25 * s + 0.2
    gap = blocked && ahead >= 0
      ? Math.max(0, ahead - follower.length / 2 - 2.25 * c - 0.9 * s - 1.5)
      : Infinity
  }
  // Allow 3 m/s² for stopping, 2 m/s² for resuming. Never catch up by fast-forwarding.
  const { speed } = current
  follower.rate = gap < 1e-6 ? 0 : Math.min(1, follower.rate + 2 * STEP / speed, Math.sqrt(6 * gap) / speed)
  follower.time += follower.rate * STEP
}
