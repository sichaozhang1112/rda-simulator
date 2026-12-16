import assert from 'node:assert/strict'
import test from 'node:test'
import { advance, command, createDrive, report } from '../src/simulation/drive.js'

const meta = {
  worldToLocal: [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
  track: [[0, 0]],
  cars: [[[0, 0, -20, 0, Math.PI / 2], [5, 0, 0, 0, Math.PI / 2]]],
  annotations: [{ id: 'rear', type: 'vehicle', index: 0, length: 4, width: 2 }],
}

for (const mode of ['street', 'free', 'challenge']) {
  test(`${mode} starts in Park and latches Drive or Reverse without steering`, () => {
    for (const gear of ['D', 'R']) {
      const run = createDrive(mode, 100, { id: 'synthetic', meta })
      command(run, 'ArrowUp', true, 0)
      advance(run, 250)
      assert.deepEqual([run.car.gear, run.car.throttle, run.car.speed, run.car.z], ['P', 0, 0, 0])
      command(run, 'Key' + gear, true, 250)
      command(run, 'Key' + gear, false, 260)
      advance(run, 350)
      assert.equal(run.car.gear, 'P')
      advance(run, 1000)
      assert.equal(run.car.gear, gear)
      assert.ok(gear === 'D' ? run.car.z < 0 : run.car.z > 0)
      assert.deepEqual([run.car.wheel, run.car.x, run.car.yaw], [0, 0, 0])
    }
  })
}

test('Shifts use speed at delivery, and the report preserves rejected and accepted requests', () => {
  const run = createDrive('free', 100)
  command(run, 'KeyD', true, 0)
  command(run, 'ArrowUp', true, 0)
  advance(run, 100)
  assert.equal(run.car.speed, 0)
  command(run, 'KeyR', true, 100)
  advance(run, 250)
  assert.ok(run.car.speed > 0 && run.car.gear === 'D')
  command(run, 'ArrowDown', true, 250)
  advance(run, 400)
  assert.ok(run.car.speed > 0)
  command(run, 'KeyR', true, 400)
  advance(run, 500)
  assert.ok(run.car.speed === 0 && run.car.gear === 'D')
  advance(run, 520)
  const { inputs, trajectory, result } = report(run)
  const shifts = inputs.filter(e => e.requestedGear)
  assert.deepEqual(shifts.map(e => [e.appliedMs, e.requestedGear, e.accepted, e.gear]), [
    [100, 'D', true, 'D'], [200, 'R', false, 'D'], [500, 'R', true, 'R'],
  ])
  assert.ok(shifts[1].reason)
  assert.deepEqual([...new Set(trajectory.map(p => p.gear))], ['P', 'D', 'R'])
  assert.equal(result.gear, 'R')
})

test('Shifting against motion or into Park is rejected and never deferred until braking finishes', () => {
  for (const [from, to] of [['D', 'R'], ['R', 'D'], ['D', 'P'], ['R', 'P']]) {
    const run = createDrive('free', 0)
    command(run, 'Key' + from, true, 0)
    command(run, 'ArrowUp', true, 0)
    advance(run, 600)
    assert.ok(run.car.speed > 0)
    command(run, 'Key' + to, true, 600)
    command(run, 'ArrowDown', true, 600)
    advance(run, 1500)
    assert.equal(run.inputs[2].accepted, false)
    assert.equal(run.car.speed, 0)
    assert.equal(run.car.gear, from)
    command(run, 'Key' + to, true, 1500)
    advance(run, 1550)
    assert.equal(run.car.gear, to)
  }
})

test('Legacy letter controls are inert and reset discards pending shifts', () => {
  const run = createDrive('free', 100)
  for (const code of ['KeyQ', 'KeyW', 'KeyA', 'KeyS']) command(run, code, true, 0)
  command(run, 'KeyD', true, 0)
  advance(run, 500)
  assert.deepEqual(run.inputs.map(e => e.code), ['KeyD'])
  assert.deepEqual([run.car.gear, run.car.speed, run.car.wheel], ['D', 0, 0])
  command(run, 'KeyR', true, 500)
  const reset = createDrive('free', 100)
  advance(reset, 800)
  assert.equal(reset.car.gear, 'P')
  assert.deepEqual(reset.inputs, [])
})
