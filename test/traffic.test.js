import assert from 'node:assert/strict'
import test from 'node:test'
import { STEP, createState, road } from '../src/simulation/sim.js'
import { createTraffic, overlaps, stepTraffic } from '../src/simulation/traffic.js'

function parked(s, offset) {
  const { x, z, yaw } = road(s)
  return {
    ...createState('free'), s, offset, yaw,
    x: x + offset * Math.cos(yaw), z: z + offset * Math.sin(yaw),
  }
}

test('Angled vehicles leave space at the corners, while a swinging nose or longer pickup can make contact', () => {
  const ego = createState()
  const diagonal = { x: 2.5, z: 3.7, yaw: Math.PI / 4 }
  assert.equal(overlaps(ego, diagonal), false)
  assert.equal(overlaps(diagonal, ego), false)
  assert.ok(overlaps(ego, { ...diagonal, z: -3.7 }))
  assert.ok(overlaps(ego, { x: 0, z: -4.7, yaw: 0, model: 1 }))
  assert.ok(!overlaps(ego, { x: 0, z: -4.7, yaw: 0, model: 0 }))
})

test('All four approaches stop for at least one second on every lap without collisions or starvation', () => {
  const traffic = createTraffic()
  const ego = parked(0, 8)
  const stopped = traffic.map(() => 0)
  const passes = traffic.map(() => 0)
  for (let tick = 0; tick < 240 / STEP; tick++) {
    const before = traffic.map(car => car.u)
    stepTraffic(traffic, ego)
    for (let i = 0; i < traffic.length; i++) {
      const car = traffic[i]
      for (let j = 0; j < i; j++) assert.ok(!overlaps(car, traffic[j]))
      if (car.u < before[i]) {
        assert.ok(before[i] > 300 && car.u < -300, 'Only recycle vehicles in the distance')
        stopped[i] = 0
      }
      if (!car.speed && Math.abs(car.u - car.stop) < 0.001) stopped[i]++
      if (before[i] < 0 && car.u >= 0) {
        assert.ok(stopped[i] * STEP >= 1)
        passes[i]++
      }
    }
  }
  assert.ok(passes.every(n => n >= 2))
})

test('All approaches queue while the junction is blocked and proceed in arrival order once clear', () => {
  const traffic = createTraffic()
  const ego = parked(127, 0)
  for (let i = 0; i < 28 / STEP; i++) {
    stepTraffic(traffic, ego)
    assert.ok(traffic.every(c => !overlaps(c, ego)))
  }
  const queue = traffic.filter(c => c.wait).sort((a, b) => b.wait - a.wait)
  assert.equal(new Set(queue.map(c => c.lane)).size, 4)
  assert.ok(queue.every(c => !c.admitted && c.speed === 0))
  // Check world poses against the painted stop lines, independently of the route coordinate.
  const center = road(127)
  const cos = Math.cos(center.yaw), sin = Math.sin(center.yaw)
  for (const car of queue) {
    const x = car.x - center.x, z = car.z - center.z
    const s = 127 + x * sin - z * cos, d = x * cos + z * sin
    const lateral = [d, d + 3.6, s - 125.2, s - 128.8][car.lane]
    const distance = [120 - s, s - 134, -8.8 - d, d - 5.2][car.lane]
    assert.ok(Math.abs(lateral) < 0.001 && distance > 2.7 && distance < 3.5)
  }
  const clear = parked(0, 8)
  const order = []
  for (let i = 0; i < 18 / STEP; i++) {
    stepTraffic(traffic, clear)
    for (const car of queue) {
      if (car.u > 0 && !order.includes(car)) order.push(car)
    }
  }
  assert.deepEqual(order.map(c => c.lane), queue.map(c => c.lane))
})

test('Followers, oncoming drivers and drivers cut off on the bend stop and resume when clear', () => {
  for (const [s, offset, lane] of [[0, 0, 0], [0, -3.6, 1], [58, 0, 0]]) {
    const traffic = createTraffic()
    const ego = parked(s, offset)
    const clear = parked(s, 8)
    for (let i = 0; i < 12 / STEP; i++) {
      stepTraffic(traffic, i < 1 / STEP ? clear : ego)
      assert.ok(traffic.every(c => !overlaps(c, ego)))
    }
    const stopped = traffic.find(c => c.lane === lane && c.speed === 0 && !c.wait)
    assert.ok(stopped && Math.hypot(stopped.x - ego.x, stopped.z - ego.z) < 8)
    for (let i = 0; i < 2 / STEP; i++) stepTraffic(traffic, clear)
    assert.ok(stopped.speed > 0)
  }
})

test('Reversing toward the crossing delays entry while moving away allows it', () => {
  const traffic = createTraffic()
  const ego = parked(136.5, 0)
  ego.gear = 'R'
  ego.speed = 3
  for (let i = 0; i < 4 / STEP; i++) stepTraffic(traffic, ego)
  const first = traffic.find(c => c.wait)
  assert.ok(first && !first.admitted)
  ego.gear = 'D'
  stepTraffic(traffic, ego)
  assert.ok(first.admitted)
})
