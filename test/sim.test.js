import assert from 'node:assert/strict'
import test from 'node:test'
import { STEP, STOP_S, createState, road, step } from '../src/simulation/sim.js'

// Open-loop key presses, with no access to position, speed or score.
function drive(brakeAt) {
  const car = createState()
  car.gear = 'D'
  for (let i = 0; i < 16 / STEP && car.status === 'running'; i++) {
    const t = i * STEP
    step(car, {
      up: t < brakeAt,
      down: t >= brakeAt,
      right: (t >= 5 && t < 5.6) || (t >= 7 && t < 7.65) || (t >= 8.7 && t < 9.4),
    })
  }
  return car
}

test('Waiting at the start times out even if the brake is held', () => {
  for (const keys of [{}, { down: true }]) {
    const car = createState()
    for (let i = 0; i < 90 / STEP; i++) step(car, keys)
    assert.equal(car.status, 'failed')
    assert.equal(car.time, 90)
    assert.equal(car.z, 0)
  }
})

test('Throttle alone misses the bend without steering assistance', () => {
  const car = createState()
  car.gear = 'D'
  for (let i = 0; i < 12 / STEP; i++) step(car, { up: true })
  assert.equal(car.x, 0)
  assert.equal(car.yaw, 0)
  assert.ok(car.offset <= -1.8)
  assert.equal(car.status, 'failed')
})

test('Controls ramp up, release recenters the wheel and coasts, and braking never reverses', () => {
  const car = createState()
  car.gear = 'D'
  for (let i = 0; i < 24; i++) step(car, { left: true, up: true })
  const { steer, throttle, speed } = car
  assert.ok(steer < 0 && throttle > 0 && throttle < 1 && speed > 0)
  step(car, {})
  assert.ok(car.steer > steer && car.steer < 0)
  assert.ok(car.throttle < throttle && car.throttle > 0)
  assert.ok(car.speed > 0)
  step(car, { down: true })
  assert.ok(car.brake > 0 && car.brake < 1)
  for (let i = 0; i < 1 / STEP; i++) step(car, { down: true })
  assert.equal(car.speed, 0)
})

test('Replaying the same keys after reset reproduces the stop without carrying over state', () => {
  const car = drive(11.8)
  assert.equal(car.status, 'passed')
  assert.ok(car.gap > 0 && car.gap <= 4)
  assert.equal(car.speed, 0)
  step(car, { up: true })
  assert.deepEqual(car, drive(11.8))
})

test('On the same bend, braking early stops short and omitting the brake crosses the line', () => {
  const early = drive(11.5)
  assert.ok(early.speed === 0 && early.gap > 4)
  assert.equal(early.status, 'running')
  const late = drive(Infinity)
  assert.ok(late.speed > 0 && late.gap <= 0)
  assert.equal(late.status, 'failed')
})

test('A stop exactly four metres short is valid but releasing the brake interrupts the hold', () => {
  const car = Object.assign(createState(), road(STOP_S - 2.25 - 4))
  for (let i = 0; i < 0.5 / STEP; i++) step(car, { down: true })
  step(car, {})
  for (let i = 0; i < 1 / STEP - 1; i++) step(car, { down: true })
  assert.equal(car.status, 'running')
  step(car, { down: true })
  assert.equal(car.status, 'passed')
})

test('An angled stop fails if a bumper corner reaches the line', () => {
  const car = Object.assign(createState(), road(STOP_S - 2.3))
  car.yaw += 0.2
  step(car, { down: true })
  assert.equal(car.status, 'failed')
  assert.ok(car.gap < 0)
})
