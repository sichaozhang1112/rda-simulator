import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, command, createDrive } from '../src/simulation/drive.js'
import { road, STEP } from '../src/simulation/sim.js'

// Fixed key intervals in milliseconds. No simulator state is used to choose an input.
const bend = [
  ['ArrowRight', 5000, 5600], ['ArrowRight', 7000, 7650], ['ArrowRight', 8700, 9400],
]
const junction = [...bend, ['ArrowUp', 0, 11800], ['ArrowDown', 11800, 17500]]

function replay(intervals, end) {
  const run = createDrive('free', 100)
  command(run, 'KeyD', true, 0)
  const events = intervals.flatMap(([code, start, release]) =>
    release === undefined ? [[start, code, true]] : [[start, code, true], [release, code, false]])
  for (const [ms, code, pressed] of events.sort((a, b) => a[0] - b[0])) {
    advance(run, ms)
    command(run, code, pressed, ms)
  }
  advance(run, end)
  assert.notEqual(run.car.status, 'failed', run.car.reason)
  assert.ok(run.inputs.every(e => Math.abs(e.appliedMs - e.ms - 100) < 1e-6))
  return run.car
}

function parkedAt(car, s, offset, turn) {
  assert.equal(car.status, 'passed')
  assert.equal(car.speed, 0)
  assert.equal(car.stopTicks * STEP, 1)
  assert.ok(Math.hypot(car.s - s, car.offset - offset) < 0.4)
  assert.ok(Math.abs(car.yaw - road(s).yaw - turn) < 0.05)
}

test('Brake before the bays, pull into the second curbside space and hold for one second', () => {
  const car = replay([
    ...bend, ['ArrowUp', 0, 9200], ['ArrowDown', 9200, 12000],
    ['ArrowUp', 12000, 13500], ['ArrowRight', 12000, 13950],
    ['ArrowLeft', 14600, 16250], ['ArrowDown', 16700],
  ], 19000)
  parkedAt(car, 93.25, 4, 0)
})

test('Yield, cross the intersection and enter the middle space on the far side of the lot', () => {
  const car = replay([
    ...junction, ['ArrowUp', 17500, 21300], ['ArrowDown', 24600, 26000],
    ['ArrowUp', 26000, 27300], ['ArrowRight', 26000, 31175],
    ['ArrowUp', 32000, 33500], ['ArrowDown', 36900],
  ], 40000)
  parkedAt(car, 164, 36, Math.PI / 2)
})

test('A right turn onto the cross street does not end the drive or trigger a parking score', () => {
  const car = replay([
    ...junction, ['ArrowUp', 17500, 18700], ['ArrowRight', 19300, 24300],
    ['ArrowUp', 25000, 28000],
  ], 30000)
  assert.equal(car.status, 'running')
  assert.ok(car.speed > 0 && car.offset > 30 && Math.abs(car.s - 125.2) < 0.9)
  assert.ok(Math.abs(car.yaw - road(car.s).yaw - Math.PI / 2) < 0.05)
})
