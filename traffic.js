import { STEP, STOP_S, road } from './sim.js'

// Model order as in cars.js. GLB bounds include mirrors. The last entry is the ego car.
export const lengths = [4.55, 5.35, 4.45, 4.7, 4.1, 4.5]
export const widths = [2.093411, 2.283448, 2.130212, 2.108048, 2.124181, 1.8]

// Separating axes are the two longitudinal and two transverse body axes.
export function overlaps(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z
  if (Math.abs(dx) > 6 || Math.abs(dz) > 6) return false
  const la = lengths[a.model ?? 5] / 2, wa = widths[a.model ?? 5] / 2
  const lb = lengths[b.model ?? 5] / 2, wb = widths[b.model ?? 5] / 2
  const ca = Math.cos(a.yaw), sa = Math.sin(a.yaw)
  const cb = Math.cos(b.yaw), sb = Math.sin(b.yaw)
  const c = Math.abs(ca * cb + sa * sb), s = Math.abs(ca * sb - sa * cb)
  return Math.abs(dx * sa - dz * ca) <= la + lb * c + wb * s
    && Math.abs(dx * ca + dz * sa) <= wa + wb * c + lb * s
    && Math.abs(dx * sb - dz * cb) <= lb + la * c + wa * s
    && Math.abs(dx * cb + dz * sb) <= wb + wa * c + la * s
}

// Each route's u increases in its travel direction, with u = 0 at the junction.
const center = STOP_S + 7
const routes = [
  { sign: 1, yaw: 0, start: -325 - center, end: 480 - center },
  { sign: -1, yaw: Math.PI, start: center - 480, end: center + 325 },
  { sign: 1, yaw: Math.PI / 2, start: -318.2, end: 321.8 },
  { sign: -1, yaw: -Math.PI / 2, start: -321.8, end: 318.2 },
]

function pose(car) {
  const route = routes[car.lane]
  const main = car.lane < 2
  const lane = road(center + route.sign * (main ? car.u : -1.8))
  const d = -1.8 + route.sign * (main ? 1.8 : car.u)
  car.x = lane.x + d * Math.cos(lane.yaw)
  car.z = lane.z + d * Math.sin(lane.yaw)
  car.yaw = lane.yaw + route.yaw
}

export function createTraffic() {
  // Lane, initial s (main road) or d (cross street), model and cruise speed.
  return [
    [0, 25, 3, 11], [0, -43, 2, 10], [0, -212, 0, 12], [0, 241, 1, 10],
    [1, 42, 0, 11], [1, 166, 2, 11], [1, 326, 1, 10], [1, -126, 4, 12],
    [2, -21, 4, 9], [2, -165, 0, 11], [2, 92, 3, 10], [2, -285, 2, 10],
    [3, 141, 1, 10], [3, 276, 4, 11], [3, -53, 0, 11], [3, -205, 3, 10],
  ].map(([lane, position, model, cruise]) => {
    const u = routes[lane].sign * (position - (lane < 2 ? center : -1.8))
    const stop = -7 - 0.75 - lengths[model] / 2
    const speed = u > 0 ? cruise : Math.min(cruise, Math.sqrt(6 * (stop - u)))
    const car = { lane, u, model, cruise, speed, stop, wait: 0, admitted: u > 0 }
    pose(car)
    return car
  })
}

export function stepTraffic(traffic, ego) {
  // Project the whole ego body onto the road axes, even when stopped sideways.
  const ds = ego.s - center, dd = ego.offset + 1.8
  const angle = ego.yaw - road(ego.s).yaw
  const c = Math.cos(angle), s = Math.sin(angle)
  const along = 2.25 * Math.abs(c) + 0.9 * Math.abs(s)
  const across = 2.25 * Math.abs(s) + 0.9 * Math.abs(c)
  const speed = ego.gear === 'R' ? -ego.speed : ego.speed
  function occupied(t) {
    return Math.abs(ds + speed * c * t) < 5 + along
      && Math.abs(dd + speed * s * t) < 5 + across
  }

  // Measure all gaps before moving anyone. Give the first fully stopped driver
  // with a clear exit exclusive use of the crossing until the rear clears it.
  let busy = occupied(0) || occupied(1)
  let next
  for (const car of traffic) {
    const main = car.lane < 2
    const sign = routes[car.lane].sign
    const ahead = sign * (main ? ds : dd)
    const lateral = Math.abs(sign * (main ? dd : -ds) - 1.8)
    let obstacle = Infinity
    if (ahead > car.u && lateral < widths[car.model] / 2 + (main ? across : along) + 0.2) {
      obstacle = ahead - (main ? along : across)
    }
    for (const other of traffic) {
      if (other.lane === car.lane && other.u > car.u) {
        obstacle = Math.min(obstacle, other.u - lengths[other.model] / 2)
      }
    }
    car.room = Math.max(0, obstacle - car.u - lengths[car.model] / 2 - 2)
    if (car.admitted) {
      if (car.u - lengths[car.model] / 2 < 4) busy = true
    } else if (car.speed === 0 && car.u >= car.stop - 1e-6) {
      car.wait++
      if (car.wait * STEP >= 1 && car.room >= 18 && (!next || car.wait > next.wait)) next = car
    }
  }
  if (!busy && next) next.admitted = true

  for (const car of traffic) {
    const gap = car.admitted ? car.room : Math.min(car.room, car.stop - car.u)
    // Brake at 3 m/s² for a fixed target, leaving extra headway in moving queues.
    const target = Math.min(car.cruise, Math.sqrt(6 * gap), (car.room + 1) / 1.25)
    car.speed = Math.min(car.speed + 2.4 * STEP, Math.max(target, car.speed - 8 * STEP))
    const distance = Math.min(gap, car.speed * STEP)
    car.u += distance
    if (distance === gap) car.speed = 0
    const route = routes[car.lane]
    if (car.u > route.end) {
      // Both ends stay beyond the fog even at the edge of the driving area.
      car.u -= route.end - route.start
      car.wait = 0
      car.admitted = false
    }
    pose(car)
  }
}
