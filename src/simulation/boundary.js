import { LANE_HALF_WIDTH } from './sim.js'

export const CAPTURE_RADIUS = 4
const margin = 1.5
const epsilon = 1e-10 // Keep equality at a warning threshold stable after projection.

// Each rectangle is [start, end, left, right] in road coordinates, in metres.
const areas = [
  [-90, 235, -6.2, 2.6],       // Main road
  [122.6, 131.4, -100, 100],   // Cross street
  [80, 115, 0, 5.65],          // Curbside spaces
  [156, 172, 0, 8],            // Lot entrance
  [146, 203, 7, 40],           // Parking lot
]

export function onRoad(s, d) {
  return areas.some(([start, end, left, right]) => s >= start && s <= end && d >= left && d <= right)
}

// Partition once at every rectangle edge. Only the outside cells contribute
// distance, so overlaps and open connections never produce a false boundary.
function intervals(axis) {
  const cuts = [...new Set(areas.flatMap(area => area.slice(axis, axis + 2)))].sort((a, b) => a - b)
  return [-Infinity, ...cuts].map((low, i) => [low, cuts[i] ?? Infinity])
}

const outside = []
for (const [start, end] of intervals(0)) {
  for (const [left, right] of intervals(2)) {
    if (!onRoad((start + end) / 2, (left + right) / 2)) outside.push([start, end, left, right])
  }
}

export function nearBoundary({ car, meta }) {
  if (car.status !== 'running') return false
  if (car.mode === 'street') {
    return !meta.track.some(([x, z]) => (x - car.x) ** 2 + (z - car.z) ** 2 < (CAPTURE_RADIUS - margin) ** 2 - epsilon)
  }
  if (car.mode === 'challenge') return LANE_HALF_WIDTH - Math.abs(car.offset) <= 0.6 + epsilon
  const { s, offset: d } = car
  return outside.some(([start, end, left, right]) => {
    const ds = Math.max(0, start - s, s - end)
    const dd = Math.max(0, left - d, d - right)
    return ds * ds + dd * dd <= margin * margin + epsilon
  })
}
