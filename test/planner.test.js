import assert from 'node:assert/strict'
import test from 'node:test'
import { createRig } from '../src/scene/cameras.js'
import { spaces } from '../src/scene/parking.js'
import { contacts } from '../src/simulation/collision.js'
import { advance, createDrive, guideDrive, setAuto } from '../src/simulation/drive.js'
import { plan, track } from '../src/simulation/planner.js'
import { createState, road, step, STEP, WHEELBASE } from '../src/simulation/sim.js'

const lane = [[[-1.8, 8], [-1.8, -40]], [[2.6, 8], [2.6, -40]]]
const parked = { id: 'van', type: 'vehicle', x: 0, z: -15, width: 1.8, length: 4.5, yaw: 0 }

// Use the same steering dynamics and stationary shift interlock as a drive.
// Supply only observations and odometry, with no route, station or score.
function follow(guide, observations = () => ({})) {
  const car = createState('street')
  const frames = []
  let current
  for (let i = 0; i < 16 / STEP; i++) {
    const bev = { edges: [], objects: [], stops: [], ...observations(car) }
    if (i % 12 === 0) current = plan(car, guide, bev, current)
    const keys = track(car, current)
    if (!car.speed) car.gear = keys.gear
    step(car, keys)
    assert.deepEqual(contacts(car, bev.objects), [])
    frames.push({ ...car, status: current.status })
    if (car.gear === 'P' && current.status === 'Parked') break
  }
  return frames
}

test('Both intents can select a rear target. Drive passes at speed and Park stops on it', () => {
  for (const mode of ['drive', 'park']) {
    const frames = follow({ mode, points: [[0, 9]] })
    assert.equal(frames[0].gear, 'R')
    const last = frames.at(-1)
    assert.equal(last.gear, 'P')
    assert.equal(last.speed, 0)
    if (mode === 'park') assert.ok(Math.abs(last.z - 9) < 0.25)
    else {
      assert.ok(frames.find(p => p.z >= 9).speed > 1.5)
      assert.ok(last.z > 12 && last.z < 16)
    }
  }
})

test('A rough stroke through the side of a van chooses which side to pass, with room for the whole car', () => {
  for (const side of [1, -1]) {
    const frames = follow({ mode: 'park', points: [[side, -14], [0, -30]] }, () => ({ objects: [parked] }))
    assert.ok(frames.find(p => p.z <= -15).x * side > 2)
    assert.ok(frames.every(p => Math.abs(p.acceleration) < 2.6))
    assert.ok(frames.every(p => p.speed ** 2 * Math.abs(Math.tan(p.steer)) / WHEELBASE < 2.4))
    const last = frames.at(-1)
    assert.ok(last.gear === 'P' && Math.hypot(last.x, last.z + 30) < 0.4)
  }
})

test('A close obstruction can require backing up to turn even for a single forward goal', () => {
  const objects = [{ ...parked, width: 2, length: 4.6, z: -6 }]
  const frames = follow({ mode: 'park', points: [[0, -20]] }, () => ({ objects }))
  assert.deepEqual([...new Set(frames.map(p => p.gear))], ['R', 'D', 'P'])
  const shift = frames.findIndex(p => p.gear === 'D')
  assert.ok(frames[shift - 1].speed === 0 && frames[shift - 1].z > 2)
  const last = frames.at(-1)
  assert.ok(Math.hypot(last.x, last.z + 20) < 0.5)
})

test('A blocked lane forces a stop before the obstacle instead of crossing the road edge', () => {
  const frames = follow({ mode: 'drive', points: [[0, -25]] }, () => ({ edges: lane, objects: [parked] }))
  const last = frames.at(-1)
  assert.equal(last.status, 'Blocked')
  assert.equal(last.speed, 0)
  assert.ok(last.brake > 0 && last.z > -10.5 && last.z < -5)
  assert.ok(frames.every(p => p.x > -0.9 && p.x < 1.7))
})

test('Yield to a crossing pedestrian before they enter the lane and resume after they clear it', () => {
  const frames = follow({ mode: 'park', points: [[0, -25]] }, ({ time }) => ({
    edges: lane,
    objects: [{ id: 'walker', type: 'pedestrian', x: (time - 5) * 1.4, z: -12, yaw: Math.PI / 2,
      length: 0.6, width: 0.7, vx: 1.4, vz: 0 }],
  }))
  const crossing = frames.find(p => p.time >= 5)
  assert.ok(crossing.z > -9.5 && crossing.speed === 0)
  assert.ok(frames.at(-1).gear === 'P' && frames.at(-1).z < -24.5)
})

test('The stop bar persists in the front blind spot, requires a full stop and releases once', () => {
  const frames = follow({ mode: 'park', points: [[0, -30]] }, car => ({
    stops: car.z > -8 ? [[[-1.6, -15], [1.6, -15]]] : [],
  }))
  const wait = frames.filter(p => p.status === 'Stop line' && !p.speed && p.brake > 0)
  assert.ok(wait.length * STEP >= 1)
  assert.ok(wait.every(p => p.z > -12.75 && p.z < -11))
  assert.ok(frames.at(-1).gear === 'P' && frames.at(-1).z < -29.5)
})

test('A point in the second curbside bay must leave the whole body inside, even without a target heading', () => {
  const run = createDrive('free', 100)
  const { s, d } = spaces[1]
  const { x, z, yaw } = road(s)
  setAuto(run, createRig())
  guideDrive(run, { mode: 'park', points: [[x + d * Math.cos(yaw), z + d * Math.sin(yaw)]] })
  advance(run, 30000)
  assert.equal(run.car.status, 'passed', run.car.reason)
  assert.equal(run.car.gear, 'P')
  assert.ok(Math.hypot(run.car.s - s, run.car.offset - d) < 0.4)
  assert.equal(run.collisions.length, 0)
})

test('A parking target in oncoming traffic must stay clear for the approaching vehicle even if we could arrive first', () => {
  const frames = follow({ mode: 'park', points: [[2.8, -12]] }, ({ time }) => ({
    objects: [{ ...parked, x: 2.8, z: -32 + time * 5, yaw: Math.PI, vx: 0, vz: 5 }],
  }))
  assert.ok(frames.some(f => f.time > 5))
  assert.ok(frames.filter(f => f.time < 4.5).every(f => f.x < 0.9))
})
