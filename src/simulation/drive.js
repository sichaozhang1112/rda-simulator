import { mapClearance, onRoad } from './boundary.js'
import { contacts, syntheticActors } from './collision.js'
import { recordedActors } from './recorded.js'
import { createState, STEP, step, road } from './sim.js'
import { createTraffic, stepTraffic } from './traffic.js'
import { createFollower, stepFollower } from './follower.js'
import { emptySpaces } from './layout.js'
import { roadFeatures } from '../scene/parking.js'
import { semanticViews } from '../scene/semantic.js'
import { createPerception } from './perception.js'
import { plan, track } from './planner.js'

export const bindings = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  KeyD: 'D', KeyR: 'R', KeyP: 'P',
}

export function createDrive(mode, delayMs, street) {
  const car = createState(mode)
  const run = {
    car, delayMs,
    ...(mode === 'street'
      ? { meta: street.meta, follower: createFollower(street.meta, street.id) }
      : { traffic: createTraffic() }),
    inputs: [], queue: [], held: new Set(), keys: {},
    scene: mode === 'street' ? street.id : 'synthetic',
    trajectory: [], collisions: [], touching: new Set(),
  }
  run.actors = actorsAt(run)
  snapshot(run)
  return run
}

function actorsAt(run) {
  return run.meta ? recordedActors(run.meta, run.car.time, run.follower) : syntheticActors(run.traffic)
}

function snapshot(run) {
  const frame = { ...run.car, actors: run.actors }
  if (run.pilot) frame.autonomy = run.pilot.frame
  if (run.follower) frame.followerTime = run.follower.time
  if (run.trajectory.at(-1)?.ticks === frame.ticks) run.trajectory.pop()
  run.trajectory.push(frame)
}

export function report(run) {
  snapshot(run)
  const { scene, delayMs, startedAt, inputs, trajectory, collisions, car } = run
  return { scene, startedAt, delayMs, stepSeconds: STEP, inputs, trajectory, collisions, result: { ...car } }
}

export function hasDrivingData(run) {
  return run.car.ticks > 0 && (run.collisions.length > 0 || run.inputs.some(e => e.pressed && e.appliedMs !== null))
}

// Only the camera renderer sees scene geometry. Perception consumes image
// coordinates, and planning gets the resulting observations plus odometry.
function observe({ car, actors, pilot }) {
  const { rig, features, reconstruct, guide } = pilot
  const views = semanticViews(rig, car, actors, features)
  const bev = reconstruct(rig, views, car.time)
  // A slow rendered frame can span many camera and physics updates.
  // Do not steer around a stale contrast edge during catch-up.
  if (pilot.surface && car.time - pilot.surface.time <= 0.3) {
    bev.edges.push(...pilot.surface.edges)
    bev.stops.push(...pilot.surface.stops)
  }
  if (guide && (!pilot.plan || car.ticks >= pilot.nextPlan)) {
    const { x, z, yaw, speed, steer, gear, time } = car
    pilot.plan = plan({ x, z, yaw, speed, steer, gear, time }, guide, bev, pilot.plan)
    pilot.nextPlan = car.ticks + 12
  }
  const { path, speed, status } = pilot.plan ?? {
    path: [], speed: 0, status: car.speed ? 'Stopping' : 'Ready',
  }
  pilot.frame = { guide, bev, path, speed, status }
}

function logPilot(run, code, guide) {
  const tick = run.car.ticks, ms = tick * STEP * 1000
  run.inputs.push({ tick, ms, code, pressed: code === 'Guide', due: tick, appliedMs: ms, guide })
  snapshot(run)
}

export function setAuto(run, rig) {
  if (Boolean(rig) === Boolean(run.pilot)) return
  clearControls(run)
  if (rig) {
    run.pilot = { rig, features: run.meta ? null : roadFeatures(), reconstruct: createPerception(), guide: null }
    observe(run)
  } else {
    run.pilot = null
  }
  logPilot(run, rig ? 'Auto' : 'Manual')
}

export function guideDrive(run, guide) {
  if (!run.pilot || run.car.status !== 'running') throw new Error('Select Auto during a drive')
  if (guide && (!['drive', 'park'].includes(guide.mode) || !guide.points?.length ||
    !guide.points.every(p => p.length === 2 && p.every(Number.isFinite)))) throw new RangeError('Invalid guidance')
  run.pilot.guide = guide
  run.pilot.plan = guide ? { stop: run.pilot.plan?.stop } : null
  run.pilot.nextPlan = run.car.ticks
  observe(run)
  logPilot(run, guide ? 'Guide' : 'Stop', guide)
}

// A tick is a step boundary. An input arriving during a step acts on the next step.
export function command(run, code, pressed, ms) {
  if (run.pilot || !bindings[code] || (!pressed && code.startsWith('Key'))) return
  const tick = run.car.ticks
  let due = Math.ceil((ms + run.delayMs) / (1000 * STEP) - 1e-8)
  // Preserve taps shorter than one physics interval, including rapid re-presses.
  const prior = run.queue.findLast(event => event.code === code)
  if (prior) due = Math.max(due, prior.due + 1)
  const event = { tick, ms, code, pressed, due, appliedMs: null }
  run.inputs.push(event)
  run.queue.push(event)
  run.queue.sort((a, b) => a.due - b.due)
}

export function clearControls(run) {
  for (const event of run.queue) event.cancelled = true
  run.queue.length = 0
  run.held.clear()
  run.keys = {}
}

export function release(run) {
  clearControls(run)
  if (run.pilot?.guide && run.car.status === 'running') guideDrive(run, null)
  const tick = run.car.ticks
  run.inputs.push({ tick, code: 'blur', pressed: false, appliedMs: tick * STEP * 1000 })
}

function applyInputs(run) {
  while (run.queue.length && run.queue[0].due <= run.car.ticks) {
    const event = run.queue.shift()
    event.appliedMs = run.car.ticks * STEP * 1000
    if (event.code.startsWith('Key')) {
      event.requestedGear = bindings[event.code]
      event.accepted = run.car.speed === 0 || event.requestedGear === run.car.gear
      if (event.accepted) run.car.gear = event.requestedGear
      else event.reason = 'Vehicle moving'
      event.gear = run.car.gear
      continue
    }
    if (event.pressed) run.held.add(event.code)
    else run.held.delete(event.code)
    run.keys = {}
    for (const code of run.held) run.keys[bindings[code]] = true
  }
}

function inSpace(car, space) {
  const angle = Math.abs(car.yaw - road(space.s).yaw)
  const sin = Math.abs(Math.sin(angle)), cos = Math.abs(Math.cos(angle))
  const parallel = space.d === 4
  return Math.abs(car.s - space.s) + 2.25 * cos + 0.9 * sin <= (parallel ? space.length : space.width) / 2
    && Math.abs(car.offset - space.d) + 2.25 * sin + 0.9 * cos <= (parallel ? space.width : space.length) / 2
}

function scoreFree(car, keys) {
  if (!onRoad(car.s, car.offset)) {
    car.status = 'failed'
    car.reason = 'You left the drivable area.'
    return
  }
  const space = car.speed === 0 && keys.down && emptySpaces.find(space => inSpace(car, space))
  car.stopTicks = space ? car.stopTicks + 1 : 0
  if (car.stopTicks * STEP >= 1) {
    car.status = 'passed'
    car.reason = space.d === 4 ? 'Parked fully inside a curbside space.' : 'Parked fully inside a lot space.'
  }
}

export function advance(run, elapsedMs) {
  const { car, traffic } = run
  const end = Math.floor(elapsedMs / (STEP * 1000) + 1e-8)
  while (car.status === 'running' && car.ticks < end) {
    const gear = car.gear
    const { pilot } = run
    if (pilot) {
      run.keys = pilot.guide ? track(car, pilot.plan)
        : { gear: 'P', steer: 0, throttle: 0, brake: 0.45, down: true }
      if (!car.speed) car.gear = run.keys.gear
    } else applyInputs(run)
    step(car, run.keys)
    if (car.mode === 'street') {
      stepFollower(run.follower, car)
      if (mapClearance(car) < 0) {
        car.status = 'ended'
        car.reason = 'Your car left the map.'
      }
    } else {
      stepTraffic(traffic, car)
      if (car.mode === 'free') scoreFree(car, run.keys)
    }
    // Detect at 120 Hz. Persist the onset of each contact, including between regular samples.
    run.actors = actorsAt(run)
    const hits = contacts(car, run.actors)
    const fresh = hits.filter(hit => !run.touching.has(hit.id))
    if (hits.length || run.touching.size) run.touching = new Set(hits.map(hit => hit.id))
    run.collisions.push(...fresh)
    if (hits.length && !run.meta) {
      car.status = 'failed'
      car.reason = 'Contact with ' + hits[0].id + '.'
    }
    if (car.ticks % 6 === 0 || gear !== car.gear || fresh.length || car.status !== 'running') {
      if (pilot) observe(run)
      snapshot(run)
    }
  }
}
