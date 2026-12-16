import assert from 'node:assert/strict'
import test from 'node:test'
import { nearBoundary } from '../src/simulation/boundary.js'
import { advance, createDrive } from '../src/simulation/drive.js'

function free(s, offset) {
  return nearBoundary({ car: { mode: 'free', status: 'running', s, offset } })
}

test('The free drive warns within 1.5 m of road ends, shoulders and the lot perimeter', () => {
  for (const [s, d] of [
    [-88.5, 0], [233.5, 0], [0, -4.7], [0, 1.1], [127, -98.5], [127, 98.5],
    [90, 4.15], [190, 38.5], [147.5, 20], [201.5, 20],
  ]) assert.ok(free(s, d), `s=${s}, d=${d}`)
  assert.equal(free(-88.49, 0), false)
  assert.equal(free(127, 98.49), false)
  assert.equal(free(0, 1.09), false)
})

test('Crossings and parking entrances have no warning along internal seams', () => {
  for (const [s, d] of [
    [127, -6.2], [127, 2.6], [122.6, 0], [131.4, 0], [90, 2.6],
    [164, 2.6], [164, 7], [164, 8], [156, 10], [172, 10],
  ]) assert.equal(free(s, d), false, `s=${s}, d=${d}`)
})

test('Diagonal clearance at a concave corner uses distance to the exposed endpoint', () => {
  for (const [s, d, side] of [[122.6, 2.6, -1], [80, 2.6, -1], [156, 7, 1]]) {
    assert.ok(free(s + 1, d + side))
    assert.ok(free(s + 1.2, d + side * 0.9), 'The 1.5 m diagonal threshold is inclusive')
    assert.equal(free(s + 1.2, d + side * 1.2), false)
  }
})

test('Free drive can recover from a warning and fails only beyond the inclusive edge', () => {
  const run = createDrive('free', 0)
  assert.equal(nearBoundary(run), false)
  run.car.x = 2.6
  advance(run, 10)
  assert.ok(nearBoundary(run))
  assert.equal(run.car.status, 'running')
  run.car.x = 0
  advance(run, 20)
  assert.equal(nearBoundary(run), false)
  run.car.x = 2.601
  advance(run, 30)
  assert.equal(run.car.status, 'failed')
  assert.equal(nearBoundary(run), false)
})

test('The stop test warns only at the lane sides and retains the 1.8 m failure threshold', () => {
  const run = createDrive('challenge', 0)
  assert.equal(nearBoundary(run), false)
  for (const x of [-1.2, 1.2, 1.199, 1.8]) {
    run.car.x = x
    advance(run, run.car.time * 1000 + 10)
    assert.equal(nearBoundary(run), Math.abs(x) === 1.2)
    assert.equal(run.car.status, x === 1.8 ? 'failed' : 'running')
  }
  const atLine = { mode: 'challenge', s: 117.74, offset: 0, gap: 0.01, status: 'running' }
  assert.equal(nearBoundary({ car: atLine }), false)
  assert.equal(nearBoundary({ car: { ...atLine, offset: 1.3, status: 'passed' } }), false)
})

test('Street proximity uses the nearest capture sample and ends only past its 4 m radius', () => {
  const meta = {
    worldToLocal: [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
    track: [[0, 0], [0, -6]],
    cars: [[[0, 0, -20, 0, Math.PI / 2], [5, 0, 0, 0, Math.PI / 2]]],
    annotations: [{ id: 'rear', type: 'vehicle', index: 0, length: 4, width: 2 }],
  }
  const run = createDrive('street', 0, { id: 'synthetic', meta })
  assert.equal(nearBoundary(run), false)
  for (const [x, z, warning] of [
    [0, 2.5, true], [0, -3, true], [0, -6, false], [2.5, -6, true],
    [2.49, -6, false], [2, -7.5, true], [0, -10, true],
  ]) {
    Object.assign(run.car, { x, z })
    advance(run, run.car.time * 1000 + 10)
    assert.equal(nearBoundary(run), warning, `x=${x}, z=${z}`)
    assert.equal(run.car.status, 'running')
  }
  run.car.z = -10.001
  advance(run, run.car.time * 1000 + 10)
  assert.equal(run.car.status, 'ended')
  assert.equal(nearBoundary(run), false)
})
