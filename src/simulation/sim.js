export const STEP = 1 / 120
export const STOP_S = 120
export const LANE_HALF_WIDTH = 1.8
const START = 18
const END = 80
const RADIUS = 180
export const HALF_LENGTH = 2.25
export const HALF_WIDTH = 0.9
export const WHEELBASE = 2.7
const RATIO = 15
const WHEEL_RATE = 4 * Math.PI // steering wheel radians per second
export const STEER_RATE = WHEEL_RATE / RATIO

// s follows the right lane centre in metres. Positive yaw turns -Z toward +X.
export function road(s) {
  const arc = Math.max(START, Math.min(s, END))
  const yaw = (arc - START) / RADIUS
  return {
    x: RADIUS * (1 - Math.cos(yaw)) + (s - arc) * Math.sin(yaw),
    z: -START - RADIUS * Math.sin(yaw) - (s - arc) * Math.cos(yaw),
    yaw,
  }
}

const exit = road(END)

// Project onto the straight / circle / straight for scoring only.
function station(x, z) {
  if (z >= -START) return -z
  const beyond = (x - exit.x) * Math.sin(exit.yaw) - (z - exit.z) * Math.cos(exit.yaw)
  if (beyond >= 0) return END + beyond
  return START + RADIUS * Math.atan2(-z - START, RADIUS - x)
}

export function createState(mode = 'challenge') {
  return {
    mode, gear: 'P',
    x: 0, z: 0, yaw: 0, speed: 0, acceleration: 0, wheel: 0, steer: 0, throttle: 0, brake: 0,
    ticks: 0, time: 0,
    ...(mode === 'street' ? {} : { s: 0, offset: 0, gap: STOP_S - HALF_LENGTH }),
    stopTicks: 0, status: 'running', reason: '',
  }
}

function score(car, keys) {
  car.s = station(car.x, car.z)
  const lane = road(car.s)
  car.offset = (car.x - lane.x) * Math.cos(lane.yaw) + (car.z - lane.z) * Math.sin(lane.yaw)
  // The nearer bumper corner must stay clear even if stopped at an angle.
  const angle = car.yaw - lane.yaw
  car.gap = STOP_S - car.s - HALF_LENGTH * Math.cos(angle) - HALF_WIDTH * Math.abs(Math.sin(angle))
  if (car.mode === 'free') return

  if (Math.abs(car.offset) >= LANE_HALF_WIDTH) car.reason = 'The vehicle center left the lane.'
  else if (car.gap <= 0) car.reason = 'The front bumper touched or crossed the stop line.'
  else if (car.time >= 90) car.reason = 'The 90-second limit expired.'
  if (car.reason) {
    car.status = 'failed'
    return
  }
  car.stopTicks = car.gap <= 4 && car.speed === 0 && keys.down ? car.stopTicks + 1 : 0
  if (car.stopTicks * STEP >= 1) {
    car.status = 'passed'
    car.reason = 'Stopped within 4 m of the line and held the brake for one second.'
  }
}

function pedal(value, target, rate) {
  return Math.max(value - rate * STEP, Math.min(value + rate * STEP, target))
}

export function step(car, keys) {
  if (car.status !== 'running') return
  car.time = ++car.ticks * STEP
  const reverse = car.gear === 'R'
  const throttle = keys.throttle ?? (keys.up ? 1 : 0)
  car.throttle = pedal(car.throttle, keys.down || car.gear === 'P' ? 0 : throttle, 2.5)
  car.brake = pedal(car.brake, keys.brake ?? (keys.down ? 1 : 0), 5)

  // Reduce key sensitivity at speed without reference to the road.
  const direction = (keys.right ? 1 : 0) - (keys.left ? 1 : 0)
  const parking = 0.20 * Math.max(0, 1 - car.speed / 5)
  const target = keys.steer === undefined
    ? direction * RATIO * (0.38 + parking) / (1 + car.speed ** 2 / 15)
    : keys.steer * RATIO
  const rate = (target - car.wheel) / 0.18
  car.wheel += Math.max(-WHEEL_RATE, Math.min(WHEEL_RATE, rate)) * STEP
  car.steer = car.wheel / RATIO

  const drive = reverse ? 1.8 * car.throttle * (1 - car.speed / 3) : 2.9 * car.throttle * (1 - car.speed / 18)
  const acceleration = (car.brake > 0 ? 0 : drive) - 7.2 * car.brake - 0.15 - 0.002 * car.speed ** 2
  const before = car.speed
  car.speed = car.gear === 'P' ? 0 : Math.max(0, before + acceleration * STEP)
  car.acceleration = (car.speed - before) / STEP

  // Kinematic bicycle, with the vehicle centre midway between the axles.
  const slip = Math.atan(Math.tan(car.steer) / 2)
  const distance = (reverse ? -1 : 1) * car.speed * STEP
  const turn = distance * 2 * Math.sin(slip) / WHEELBASE
  const heading = car.yaw + slip + turn / 2
  car.x += distance * Math.sin(heading)
  car.z -= distance * Math.cos(heading)
  car.yaw += turn
  if (car.mode !== 'street') score(car, keys)
}
