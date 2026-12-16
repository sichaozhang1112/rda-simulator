import assert from 'node:assert/strict'
import test from 'node:test'
import { contacts, syntheticActors } from '../src/simulation/collision.js'
import { road } from '../src/simulation/sim.js'
import { createTraffic, stepTraffic } from '../src/simulation/traffic.js'
import { advance, command, createDrive } from '../src/simulation/drive.js'

function pose(s, d, turn = 0) {
  const { x, z, yaw } = road(s)
  return { x: x + d * Math.cos(yaw), z: z + d * Math.sin(yaw), yaw: yaw + turn, time: 3 }
}

test('All simultaneous contacts are reported at points inside both oriented footprints', () => {
  const car = pose(0, 0)
  const actors = [
    { id: 'v', type: 'vehicle', x: 1.6, z: -2.1, yaw: 0.7, length: 4, width: 2 },
    { id: 'p', type: 'pedestrian', x: -0.85, z: 1, yaw: -1.1, length: 0.6, width: 0.5 },
    { id: 'o', type: 'obstacle', x: 0, z: 0, yaw: Math.PI / 2, length: 30, width: 0.1 },
  ]
  const hits = contacts(car, actors)
  assert.equal(hits.length, actors.length)
  for (const actor of actors) {
    const hit = hits.find(h => h.id === actor.id)
    assert.equal(hit.type, actor.type)
    assert.equal(hit.time, car.time)
    assert.ok(Math.abs(hit.x) <= 0.9 + 1e-8 && Math.abs(hit.z) <= 2.25 + 1e-8)
    const x = hit.x - actor.x, z = hit.z - actor.z
    const c = Math.cos(actor.yaw), s = Math.sin(actor.yaw)
    assert.ok(Math.abs(x * c + z * s) <= actor.width / 2 + 1e-8)
    assert.ok(Math.abs(z * c - x * s) <= actor.length / 2 + 1e-8)
  }
})

test('A one millimetre clearance is safe, while a tangent or a turned nose makes contact', () => {
  const post = { id: 'post', type: 'obstacle', x: 1.101, z: 0, yaw: 0, length: 0.4, width: 0.4 }
  assert.deepEqual(contacts(pose(0, 0), [post]), [])
  assert.equal(contacts(pose(0, 0, Math.PI / 2), [post]).length, 1)
  assert.equal(contacts(pose(0, 0), [{ ...post, x: 1.1 }]).length, 1)
})

test('Synthetic fixtures match the signposts, curb, light bases and wheel stops in the scene', () => {
  const actors = syntheticActors(createTraffic())
  assert.equal(new Set(actors.map(a => a.id)).size, actors.length)
  for (const [s, d, id] of [
    [120.55, 2.9, 'stop-main-1'], [157, 5.4, 'parking-sign-lot'], [97, 5.65, 'curb-street'],
    [149, 39.6, 'lamp-149'], [164, 38.65, 'wheel-stop-9'], [33, -7.5, 'parked-1'],
  ]) {
    assert.ok(contacts(pose(s, d), actors).some(hit => hit.id === id), id)
  }
})

test('A moving vehicle keeps its identity without changing an earlier snapshot', () => {
  const traffic = createTraffic()
  const before = syntheticActors(traffic)
  const start = pose(25, 0)
  stepTraffic(traffic, { ...pose(0, 0), s: 0, offset: 0, speed: 0 })
  const after = syntheticActors(traffic)
  const first = contacts(start, before)[0]
  assert.equal(first.type, 'vehicle')
  assert.equal(contacts(start, after)[0].id, first.id)
  assert.equal(before[0].z, start.z)
  assert.notEqual(after[0].z, before[0].z)
})

test('Painted lanes, both parking approaches and the cross street remain unobstructed', () => {
  const actors = syntheticActors([])
  for (let s = 0; s <= 164; s++) assert.deepEqual(contacts(pose(s, 0), actors), [])
  assert.deepEqual(contacts(pose(93.25, 4), actors), [])
  for (let d = 0; d <= 36; d += 0.25) {
    assert.deepEqual(contacts(pose(164, d, Math.PI / 2), actors), [])
    assert.deepEqual(contacts(pose(125.2, d, Math.PI / 2), actors), [])
  }
})

for (const [kind, end, turns] of [
  ['wall', 6300, extra => [[2500, 2850 + extra]]],
  ['bollard', 9900, extra => [[5000, 5600], [7000, 8100 + extra], [8700, 9400]]],
]) {
  test(`An extra 50 ms of right steering turns a near miss into contact with the roadside ${kind}`, () => {
    for (const extra of [0, 50]) {
      const run = createDrive('free', 0)
      run.car.gear = 'D'
      command(run, 'ArrowUp', true, 0)
      for (const [start, stop] of turns(extra)) {
        command(run, 'ArrowRight', true, start)
        command(run, 'ArrowRight', false, stop)
      }
      advance(run, end)
      if (extra) {
        assert.equal(run.collisions.length, 1)
        const hit = run.collisions[0]
        assert.equal(hit.type, 'obstacle')
        assert.equal(run.actors.find(a => a.id === hit.id).kind, kind)
      } else {
        assert.deepEqual(run.collisions, [])
        assert.ok(run.car.s > (kind === 'wall' ? 36.5 : 78))
      }
    }
  })
}
