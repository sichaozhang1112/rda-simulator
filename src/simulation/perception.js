import { groundPoint } from '../scene/cameras.js'

function distance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

// The detector supplies the image of the base in FL, FR, RR, RL order.
// Fit both sides, so even highly oblique boxes have a metric footprint.
function footprint({ id, type, kind }, [a, b, c, d]) {
  return {
    id, type, kind,
    x: (a[0] + b[0] + c[0] + d[0]) / 4,
    z: (a[1] + b[1] + c[1] + d[1]) / 4,
    yaw: Math.atan2(b[1] - a[1] + c[1] - d[1], b[0] - a[0] + c[0] - d[0]),
    length: (distance(a, d) + distance(b, c)) / 2,
    width: (distance(a, b) + distance(d, c)) / 2,
    vx: 0, vz: 0,
  }
}

// Merge adjacent samples, never bridge an unseen junction. Drop redundant
// points on straight sections to bound work in the planner's collision checks.
function polylines(lines) {
  const edges = []
  for (const samples of lines.values()) {
    let path = [], previous
    for (const [i, point] of [...samples].sort(([a], [b]) => a - b)) {
      if (i !== previous + 1) path = []
      previous = i
      if (path.length >= 2) {
        const a = path.at(-2), b = path.at(-1)
        const area = (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0])
        if (Math.abs(area) < 0.025 * distance(a, point) && distance(a, point) < 9) {
          path[path.length - 1] = point
          continue
        }
      }
      path.push(point)
      if (path.length === 2) edges.push(path)
    }
  }
  return edges
}

export function createPerception() {
  const tracks = new Map(), lines = new Map(), markings = []
  return function reconstruct(rig, views, time) {
    const objects = []
    const seen = new Set()
    for (const [i, { detections, edges, stops: bars }] of views.entries()) {
      const lift = uv => groundPoint(rig.children[i], ...uv)
      for (const detection of detections) {
        if (seen.has(detection.id)) continue
        const corners = detection.corners.map(lift)
        if (!corners.every(Boolean)) continue
        const object = footprint(detection, corners)
        const last = tracks.get(object.id)
        if (last?.time === time) {
          object.vx = last.object.vx
          object.vz = last.object.vz
        } else if (last) {
          const dt = time - last.time
          object.vx = (object.x - last.object.x) / dt
          object.vz = (object.z - last.object.z) / dt
        }
        seen.add(object.id)
        tracks.set(object.id, { time, object })
        objects.push(object)
      }
      for (const { id, i, uv } of edges) {
        const point = lift(uv)
        if (!point) continue
        if (!lines.has(id)) lines.set(id, new Map())
        lines.get(id).set(i, point)
      }
      for (const bar of bars) {
        const ends = bar.map(lift)
        if (ends.every(Boolean) && !markings.some(b => distance(b[0], ends[0]) < 0.1)) markings.push(ends)
      }
    }
    // Carry tracks through near-field blind spots. Extrapolate a moving
    // object only briefly, without consulting its future simulated poses.
    for (const [id, { time: observed, object }] of tracks) {
      if (seen.has(id)) continue
      const dt = time - observed
      const moving = Math.hypot(object.vx, object.vz) > 0.1
      if (dt > (moving ? 0.75 : 5)) tracks.delete(id)
      else objects.push({ ...object, x: object.x + object.vx * dt, z: object.z + object.vz * dt })
    }
    const here = [rig.position.x, rig.position.z]
    for (const line of lines.values()) {
      for (const [i, point] of line) if (distance(here, point) > 46) line.delete(i)
    }
    return { objects, edges: polylines(lines), stops: markings.filter(b => distance(here, b[0]) <= 46) }
  }
}
