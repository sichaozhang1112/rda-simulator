import { Matrix4, Vector3 } from 'three'
import { poseRig } from './cameras.js'

// Ideal detector for the simulator. A low-resolution image depth buffer
// decides visibility. A visible instance yields subpixel image keypoints
// for its full base (including inferred corners outside the crop).
const width = 320, height = 180
const range = 45

function render(camera, bodies, paint) {
  const projection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const position = new Vector3().setFromMatrixPosition(camera.matrixWorld)
  const p = new Vector3()
  function project(x, y, z) {
    p.set(x, y, z).applyMatrix4(projection)
    if (p.z < -1 || p.z >= 1) return null
    return [(p.x + 1) / 2, (1 - p.y) / 2]
  }
  const depth = new Float32Array(width * height).fill(Infinity)
  const candidates = []
  for (const body of bodies) {
    const { x, z, yaw, length, width: w, type, kind, id } = body
    const distance = Math.hypot(x - position.x, z - position.z)
    if (distance > range) continue
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const h = body.height ?? (type !== 'obstacle' ? 1.6 : id.startsWith('curb') || id.startsWith('wheel-stop') ? 0.15 : 1)
    const corners = []
    let left = width, right = -1, top = height, bottom = -1
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = x + (u * w * c - v * length * s) / 2
      const b = z + (u * w * s + v * length * c) / 2
      const base = project(a, 0, b), roof = project(a, h, b)
      if (!base || !roof) break
      corners.push(base)
      left = Math.min(left, Math.floor(Math.min(base[0], roof[0]) * width))
      right = Math.max(right, Math.floor(Math.max(base[0], roof[0]) * width))
      top = Math.min(top, Math.floor(roof[1] * height))
      bottom = Math.max(bottom, Math.floor(base[1] * height))
    }
    if (corners.length !== 4 || right < 0 || bottom < 0 || left >= width || top >= height) continue
    candidates.push({ left, right, top, bottom, distance, detection: { id, type, kind, corners } })
  }
  candidates.sort((a, b) => a.distance - b.distance)
  const detections = []
  for (const { left, right, top, bottom, distance, detection } of candidates) {
    let visible = false
    for (let j = Math.max(top, 0); j <= Math.min(height - 1, bottom); j++) {
      for (let i = Math.max(left, 0); i <= Math.min(width - 1, right); i++) {
        const k = j * width + i
        if (depth[k] < distance) continue
        depth[k] = distance
        visible = true
      }
    }
    if (visible) detections.push(detection)
  }

  function visible([x, z]) {
    const d = Math.hypot(x - position.x, z - position.z)
    if (d > range) return null
    const uv = project(x, 0, z)
    if (!uv || uv.some(t => t < 0 || t >= 1)) return null
    const index = Math.floor(uv[1] * height) * width + Math.floor(uv[0] * width)
    return depth[index] < d ? null : uv
  }
  const edges = [], stops = []
  if (paint) {
    paint.edges.forEach((line, id) => {
      line.forEach((point, i) => {
        const uv = visible(point)
        if (uv) edges.push({ id, i, uv })
      })
    })
    for (const [a, b] of paint.stops) {
      if (visible([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) {
        const ends = [project(a[0], 0, a[1]), project(b[0], 0, b[1])]
        if (ends.every(Boolean)) stops.push(ends)
      }
    }
  }
  return { detections, edges, stops }
}

export function semanticViews(rig, car, bodies, features) {
  poseRig(rig, car)
  const nearby = bodies.filter(b => Math.hypot(b.x - car.x, b.z - car.z) < range + 3)
  return rig.children.map(camera => render(camera, nearby, features))
}
