import { contacts, syntheticActors } from './collision.js'
import { recordedActors } from './recorded.js'
import { createState, STEP, step, road } from './sim.js'
import { createTraffic, stepTraffic } from './traffic.js'
import { createFollower, stepFollower } from './replay.js'
import { emptySpaces } from './layout.js'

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

// A tick is a step boundary. An input arriving during a step acts on the next step.
export function command(run, code, pressed, ms) {
  if (!bindings[code] || (!pressed && code.startsWith('Key'))) return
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
  const { s, offset: d } = car
  const main = s >= -90 && s <= 235 && d >= -6.2 && d <= 2.6
  const crossing = s >= 122.6 && s <= 131.4 && Math.abs(d) <= 100
  const shoulder = s >= 80 && s <= 115 && d > 0 && d <= 5.65
  const entrance = s >= 156 && s <= 172 && d > 0 && d <= 8
  const lot = s >= 146 && s <= 203 && d >= 7 && d <= 40
  if (!(main || crossing || shoulder || entrance || lot)) {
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
    applyInputs(run)
    step(car, run.keys)
    if (car.mode === 'street') {
      stepFollower(run.follower, car)
      // The capture path only bounds novel views. It never influences steering.
      if (!run.meta.track.some(([x, z]) => (x - car.x) ** 2 + (z - car.z) ** 2 <= 4 ** 2)) {
        car.status = 'ended'
        car.reason = 'You reached the edge of the reconstructed route.'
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
    if (car.ticks % 6 === 0 || gear !== car.gear || fresh.length || car.status !== 'running') snapshot(run)
  }
}
