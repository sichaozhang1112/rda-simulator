import assert from 'node:assert/strict'
import test from 'node:test'
import { createRig } from '../src/scene/cameras.js'
import { semanticViews } from '../src/scene/semantic.js'
import { stopPixels, vergePixels } from '../src/scene/verges.js'
import { createPerception } from '../src/simulation/perception.js'
import { createDrive, advance, command, guideDrive, hasDrivingData, release, report, setAuto } from '../src/simulation/drive.js'
import { STOP_S, road } from '../src/simulation/sim.js'

test('Only visible image detections become tracks, with dimensions and motion recovered through camera calibration', () => {
  const rig = createRig(), perceive = createPerception()
  const car = { x: 0, z: 0, yaw: 0 }
  const van = { id: 'van', type: 'vehicle', x: 0, z: -10, yaw: 0, width: 2.4, length: 5 }
  const walker = { id: 'walker', type: 'pedestrian', x: 0, z: -20, yaw: 1, width: 0.6, length: 0.8 }
  const rear = { ...van, id: 'rear', x: 1.2, z: 12, yaw: 0.3 }
  const distant = { ...van, id: 'distant', z: -100 }
  const views = semanticViews(rig, car, [van, walker, rear, distant])
  assert.equal(views.length, 6)
  for (const view of views) {
    for (const detection of view.detections) {
      for (const key of ['x', 'z', 'yaw', 'width', 'length']) assert.ok(!(key in detection))
    }
  }
  const bev = perceive(rig, views, 0)
  assert.deepEqual(bev.objects.map(o => o.id).sort(), ['rear', 'van'])
  const body = bev.objects.find(o => o.id === 'rear')
  for (const key of ['x', 'z', 'yaw', 'width', 'length']) assert.ok(Math.abs(body[key] - rear[key]) < 1e-6)
  const next = semanticViews(rig, { x: 0.3, z: -1, yaw: 0.2 }, [walker, { ...rear, z: 11 }])
  const tracks = perceive(rig, next, 0.1).objects
  assert.ok(tracks.some(o => o.id === 'walker'))
  assert.ok(Math.abs(tracks.find(o => o.id === 'rear').vz + 10) < 1e-6)
  assert.equal(body.vz, 0, 'future observations must not rewrite a recorded frame')
})

test('Overlapping camera views do not duplicate a pedestrian or borrow hidden geometry from another sensor', () => {
  const car = { x: 0, z: 0, yaw: 0 }
  const rig = createRig()
  const walker = { id: 'walker', type: 'pedestrian', x: 6, z: -10, yaw: 0, width: 0.6, length: 0.7 }
  const views = semanticViews(rig, car, [walker])
  assert.equal(views.flatMap(v => v.detections).length, 2)
  assert.equal(createPerception()(rig, views, 0).objects.length, 1)
  views.forEach(v => { v.detections = [] })
  assert.deepEqual(createPerception()(rig, views, 0).objects, [])
})

test('Street road edges require sustained visual support, not a single bright paint fleck', () => {
  const pixels = new Uint8ClampedArray(64 * 48 * 4).fill(100)
  pixels.fill(240, 30 * 64 * 4, 31 * 64 * 4)
  assert.deepEqual(vergePixels(pixels, 64, 48), [])
  assert.equal(stopPixels(pixels, 64, 48).length, 2)
  pixels.fill(180, 0, 32 * 64 * 4)
  const edges = vergePixels(pixels, 64, 48)
  assert.equal(edges.length, 1)
  assert.ok(edges[0].every(([, y]) => y === 32 / 48))
  assert.deepEqual(stopPixels(pixels, 64, 48), [])
})

test('After a long frame the planner must not swerve around an expired contrast edge', () => {
  const run = createDrive('free', 0)
  setAuto(run, createRig())
  const edge = [[-0.3, -14.2], [0.36, -13.8], [0.92, -12.9]]
  run.pilot.surface = { time: 0, edges: [edge], stops: [] }
  guideDrive(run, { mode: 'park', points: [[0, -15]] })
  assert.ok(run.pilot.frame.bev.edges.includes(edge))
  advance(run, 4000)
  assert.ok(!run.pilot.frame.bev.edges.includes(edge))
  assert.ok(Math.abs(run.car.x) < 0.5 && run.car.speed > 0)
})

test('Switching modes cancels outstanding keys and plans, and replay retains the actual mode and guide at each sample', () => {
  const run = createDrive('free', 2000)
  advance(run, 100)
  command(run, 'KeyR', true, 100)
  setAuto(run, createRig())
  assert.equal(run.inputs[0].cancelled, true)
  assert.equal(hasDrivingData(run), false)
  assert.throws(() => guideDrive(run, { mode: 'reverse', points: [[0, 8]] }), RangeError)
  guideDrive(run, { mode: 'park', points: [[0, -9]] })
  command(run, 'KeyP', true, 200)
  advance(run, 1600)
  assert.ok(run.car.gear === 'D' && run.car.speed > 0)
  assert.ok(hasDrivingData(run))
  release(run)
  advance(run, 3500)
  assert.equal(run.car.speed, 0)
  assert.equal(run.car.gear, 'P')
  setAuto(run, null)
  advance(run, 4000)
  const record = report(run)
  assert.ok(!record.trajectory[0].autonomy && !record.trajectory.at(-1).autonomy)
  const active = record.trajectory.find(f => f.autonomy?.guide && f.throttle > 0)
  assert.deepEqual(active.autonomy.guide.points, [[0, -9]])
  assert.ok(active.autonomy.path.length > 1 && active.autonomy.bev.edges.length)
  assert.ok(record.trajectory.some(f => f.autonomy?.status === 'Stopping' && f.brake > 0))
  assert.ok(!record.inputs.some(e => e.code === 'KeyP'))
  assert.throws(() => guideDrive(run, { mode: 'drive', points: [[0, -10]] }), /Auto/)
})

test('A single point across the bend must respect the stop bar even as it passes out of the front camera', () => {
  const run = createDrive('challenge', 100)
  const target = road(STOP_S)
  setAuto(run, createRig())
  guideDrive(run, { mode: 'drive', points: [[target.x, target.z]] })
  assert.equal(run.pilot.frame.bev.stops.length, 0, 'stop bar outside initial camera range')
  advance(run, 30000)
  assert.equal(run.car.status, 'passed', run.car.reason)
  assert.ok(run.car.gap > 0 && run.car.gap <= 4 && run.car.brake > 0)
  assert.ok(run.trajectory.some(frame => frame.autonomy.status === 'Stop line' && frame.speed > 0))
  assert.ok(run.trajectory.at(-1).autonomy.bev.stops.length)
  assert.deepEqual(run.collisions, [])
})
