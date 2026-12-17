import { groundPoint } from './cameras.js'

// StreetWorld has no painted mesh to label. Look for a sustained change
// from neutral road to grass or a contrasting sidewalk in the lower image.
// The finite width and span tests suppress isolated splats and paint flecks.
export function vergePixels(data, width, height) {
  const lines = []
  let line = []
  for (let x = 2; x < width; x += 3) {
    let found = false
    for (let y = height - 5; y > height * 0.5; y--) {
      const k = (y * width + x) * 4
      const base = k + 4 * width * 3
      const grey = (data[base] + data[base + 1] + data[base + 2]) / 3
      if (grey < 22 || Math.abs(data[base + 1] - data[base + 2]) > 18) continue
      function verge(i) {
        const r = data[i], g = data[i + 1], b = data[i + 2]
        return (g > b + 12 && g > r + 3) || (Math.min(r, g, b) > grey + 38)
      }
      if (!verge(k) || !verge(k - 4 * width * 4) || !verge(k - 4 * width * 7)) continue
      if (line.length && Math.abs(line.at(-1)[1] * height - y) > 5) line = []
      if (line.length === 5) lines.push(line)
      line.push([x / width, (y + 1) / height])
      found = true
      break
    }
    if (!found) line = []
  }
  return lines
}

// Search for a continuous, narrow, light stripe across the approach.
// Shadows and broad pavement patches lack contrast on both sides.
export function stopPixels(data, width, height) {
  const row = width * 4
  const bright = k => Math.min(data[k], data[k + 1], data[k + 2])
  let line = [], best = []
  for (let x = 2; x < width; x += 2) {
    let ridge = 0
    for (let y = height - 6; y > height * 0.56; y--) {
      const k = y * row + 4 * x
      if (bright(k) > Math.max(88, bright(k - row * 3) + 14, bright(k + row * 3) + 14)) {
        ridge = y
        break
      }
    }
    if (!ridge) continue
    const last = line.at(-1)
    if (last && (x - last[0] > 8 || Math.abs(ridge - last[1]) > 2)) line = []
    line.push([x, ridge])
    if (line.length > best.length) best = line
  }
  if (best.length < width / 9 || best[0][0] > width * 0.55 || best.at(-1)[0] < width * 0.45) return []
  return [best[0], best.at(-1)].map(([x, y]) => [x / width, (y + 1) / height])
}

const width = 192, height = 108
let ctx
export function readStreetSurface(canvas, rig, viewport) {
  ctx ??= new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  const edges = [], stops = []
  for (const [i, camera] of rig.children.entries()) {
    const { x, y, width: w, height: h } = viewport(canvas.width, canvas.height, i)
    ctx.drawImage(canvas, x, canvas.height - h - y, w, h, 0, 0, width, height)
    const { data } = ctx.getImageData(0, 0, width, height)
    const lift = ([u, v]) => groundPoint(camera, u, v)
    if (i === 1) {
      const [a, b] = stopPixels(data, width, height).map(lift)
      if (a && b) {
        const span = Math.hypot(b[0] - a[0], b[1] - a[1])
        if (span >= 2.2 && span <= 9) stops.push([a, b])
      }
    }
    for (const line of vergePixels(data, width, height)) {
      const path = []
      for (const point of line.map(lift)) {
        if (!point || Math.hypot(point[0] - rig.position.x, point[1] - rig.position.z) > 25) break
        const prev = path.at(-1)
        if (prev) {
          const d = Math.hypot(point[0] - prev[0], point[1] - prev[1])
          if (d < 0.6) continue
          if (d > 2.5) break
        }
        path.push(point)
      }
      if (path.length >= 3) edges.push(path)
    }
  }
  return { edges, stops }
}
