import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { createFollower, stepFollower } from '../src/simulation/follower.js'
import { createState, STEP, step } from '../src/simulation/sim.js'
import { advance, createDrive } from '../src/simulation/drive.js'
import scenes from '../src/scenes.json' with { type: 'json' }

test('Only the vehicle approaching from behind uses its annotated dimensions to yield', () => {
  const meta = {
    worldToLocal: [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
    cars: [[[0, 0, 25], [5, 0, 0]], [[0, 0, -25], [5, 0, 0]]],
    annotations: [
      { type: 'vehicle', index: 0, length: 4, width: 2 },
      { type: 'vehicle', index: 1, length: 6, width: 2.5 },
    ],
  }
  const follower = createFollower(meta, 'synthetic')
  assert.deepEqual([follower.index, follower.length, follower.width], [1, 6, 2.5])
  const car = createState('street')
  for (let i = 0; i < 5 / STEP; i++) stepFollower(follower, car)
  const gap = 25 - 5 * follower.time - 3 - 2.25
  assert.ok(Math.abs(gap - 1.5) < 0.01)
})

for (const id of Object.keys(scenes)) {
  const path = new URL(`../public/streetworld/${id}/rig.json`, import.meta.url)
  if (!existsSync(path)) {
    test.skip(`${id} follower checks require the local StreetWorld rig.json`)
    continue
  }
  const meta = JSON.parse(readFileSync(path))

  test(`${id} · traffic yields at the start and resumes without an initial collision`, () => {
    const run = createDrive('street', 100, { id, meta })
    advance(run, 21000)
    assert.equal(run.car.status, 'running')
    assert.deepEqual(run.collisions, [])
    assert.equal(run.follower.rate, 0)
    const stopped = run.follower.time
    run.car.gear = 'D'
    for (let i = 0; i < 10 / STEP; i++) {
      step(run.car, { up: true })
      stepFollower(run.follower, run.car)
    }
    assert.equal(run.follower.rate, 1)
    assert.ok(run.follower.time > stopped)
  })

  // These two approaches have enough initial headway to leave at the recorded pace.
  if (id !== '0131' && id !== '0329') continue

  test(`${id} · the follower brakes behind a stationary car and resumes gradually`, () => {
    const car = createState('street')
    car.gear = 'D'
    const follower = createFollower(meta, id)
    let slowing = false
    for (let i = 0; i < 20 / STEP; i++) {
      stepFollower(follower, car)
      if (follower.rate > 0.2 && follower.rate < 0.8) slowing = true
    }
    assert.ok(slowing)
    assert.equal(follower.rate, 0)
    // Check the source coordinates actually shown by the renderer at this time.
    const path = meta.cars[follower.index]
    const next = path.findIndex(p => p[0] >= follower.time)
    const a = path[next - 1], b = path[next]
    const t = (follower.time - a[0]) / (b[0] - a[0])
    const separation = Math.hypot(a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2]))
    assert.ok(separation > 6 && separation < 7)
    stepFollower(follower, car)
    assert.equal(follower.rate, 0)
    for (let i = 0; i < 5 / STEP; i++) {
      step(car, { up: true })
      const previous = follower.rate
      stepFollower(follower, car)
      assert.ok(follower.rate - previous < 0.01)
    }
    assert.equal(follower.rate, 1)
    assert.ok(follower.time > b[0])
  })

  test(`${id} · leaving immediately preserves the recorded follower timing`, () => {
    const car = createState('street')
    car.gear = 'D'
    const follower = createFollower(meta, id)
    for (let i = 0; i < 12 / STEP; i++) {
      step(car, { up: true })
      stepFollower(follower, car)
    }
    assert.ok(Math.abs(follower.time - 12) < STEP)
  })

  test(`${id} · the follower waits for a sideways car to clear its path`, () => {
    const follower = createFollower(meta, id)
    const car = { x: -2.8, z: 0, yaw: -Math.PI / 2 }
    for (let i = 0; i < 20 / STEP; i++) stepFollower(follower, car)
    assert.equal(follower.rate, 0)
    car.yaw = 0
    stepFollower(follower, car)
    assert.ok(follower.rate > 0 && follower.rate < 1)
  })
}
