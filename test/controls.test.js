import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, command, createDrive, release } from '../src/simulation/drive.js'
import { createState, STEP, step } from '../src/simulation/sim.js'

const tickMs = STEP * 1000

test('Steering stays within two turns per second at a 15 to 1 ratio without pivoting in place', () => {
  const car = createState('free')
  for (const key of ['right', 'left']) {
    for (let i = 0; i < 1 / STEP; i++) {
      const previous = car.wheel
      step(car, { [key]: true })
      assert.ok(Math.abs(car.wheel - previous) <= 4 * Math.PI * STEP + 1e-12)
      assert.equal(car.steer, car.wheel / 15)
    }
    assert.ok(key === 'right' ? car.wheel > 0 : car.wheel < 0)
  }
  assert.deepEqual([car.x, car.z, car.yaw], [0, 0, 0])
})

test('The same steering angle gives opposite yaw in reverse', () => {
  const forward = createState('free'), backward = createState('free')
  forward.gear = 'D'
  backward.gear = 'R'
  for (let i = 0; i < 24; i++) {
    step(forward, { right: true, up: true })
    step(backward, { right: true, up: true })
  }
  assert.equal(forward.steer, backward.steer)
  assert.ok(forward.z < 0 && forward.yaw > 0)
  assert.ok(backward.z > 0 && backward.yaw < 0)
})

test('Pedal travel affects acceleration and braking, with the brake taking immediate priority', () => {
  const car = createState('free')
  car.gear = 'D'
  for (let i = 0; i < 12; i++) step(car, { up: true })
  const light = { ...car }
  for (let i = 0; i < 48; i++) step(car, { up: true })
  assert.ok(car.throttle > light.throttle && car.acceleration > light.acceleration)
  const speed = car.speed
  step(car, { up: true, down: true })
  const first = { ...car }
  assert.ok(first.throttle > 0 && first.brake > 0 && first.speed < speed)
  assert.equal(first.acceleration, (first.speed - speed) / STEP)
  car.gear = 'D'
  for (let i = 0; i < 12; i++) step(car, { up: true, down: true })
  assert.ok(car.brake > first.brake && car.acceleration < first.acceleration)
})

for (const mode of ['free', 'challenge']) {
  for (const delay of [0, 100]) {
    test(`${mode} applies ${delay} ms delay to both press and release at physics step boundaries`, () => {
      const run = createDrive(mode, delay)
      run.car.gear = 'D'
      command(run, 'ArrowUp', true, 0)
      command(run, 'ArrowUp', false, 50)
      advance(run, delay)
      assert.equal(run.car.throttle, 0)
      advance(run, delay + tickMs)
      assert.ok(run.car.throttle > 0)
      advance(run, delay + 50)
      const depth = run.car.throttle
      assert.ok(run.keys.up)
      advance(run, delay + 50 + tickMs)
      assert.ok(!run.keys.up && run.car.throttle < depth)
      assert.deepEqual(run.inputs.map(e => e.appliedMs), [delay, delay + 50])
    })
  }
}

test('Two taps within one step preserve both presses and releases without acting early', () => {
  const run = createDrive('free', 100)
  for (const ms of [1, 2, 3, 4]) command(run, 'ArrowRight', ms % 2 === 1, ms)
  advance(run, 100 + tickMs)
  assert.equal(run.car.wheel, 0)
  for (let i = 0; i < 4; i++) {
    const before = run.car.wheel
    advance(run, 100 + (i + 2) * tickMs)
    assert.ok(i % 2 === 0 ? run.car.wheel > before : run.car.wheel < before)
  }
})

test('Blur releases held keys and cancels pending input, while reset starts with an empty queue', () => {
  const run = createDrive('free', 100)
  run.car.gear = 'D'
  command(run, 'ArrowUp', true, 0)
  advance(run, 250)
  command(run, 'ArrowLeft', true, 250)
  assert.ok(run.keys.up && run.car.speed > 0)
  const reset = createDrive('free', 100)
  advance(reset, 500)
  assert.equal(reset.car.speed, 0)
  assert.equal(reset.car.wheel, 0)
  assert.deepEqual(reset.inputs, [])
  release(run)
  assert.ok(!run.keys.up && run.inputs[1].cancelled)
  advance(run, 600)
  assert.equal(run.car.throttle, 0)
  assert.equal(run.car.wheel, 0)
})

test('Skipping a second of rendered frames preserves the same input sequence and trajectory', () => {
  const slow = createDrive('free', 100), fast = createDrive('free', 100)
  for (const run of [slow, fast]) {
    run.car.gear = 'D'
    command(run, 'ArrowUp', true, 0)
    command(run, 'ArrowRight', true, 115)
    command(run, 'ArrowRight', false, 180)
    command(run, 'ArrowUp', false, 320)
    command(run, 'ArrowDown', true, 450)
  }
  for (let i = 1; i <= 120; i++) advance(fast, i * tickMs)
  advance(slow, 1000)
  assert.ok(slow.car.x > 0 && slow.car.speed === 0)
  assert.deepEqual(slow.trajectory, fast.trajectory)
  assert.deepEqual(slow.inputs, fast.inputs)
})
