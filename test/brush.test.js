import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { cameraViewport, guideFromView } from '../src/brush.js'
import { createRig, poseRig } from '../src/scene/cameras.js'

test('A guide in any camera stays on the marked ground after translation and yaw, including unmirrored rear views', () => {
  const rig = createRig()
  poseRig(rig, { x: 31, z: -48, yaw: 0.65 })
  const points = [[0.5, 0.92], [0.39, 0.74], [0.43, 0.61]]
  rig.children.forEach((lens, camera) => {
    const path = guideFromView(rig, { mode: 'drive', camera, points })
    assert.equal(path.mode, 'drive')
    assert.equal(path.points.length, points.length)
    path.points.forEach(([x, z], i) => {
      const pixel = new Vector3(x, 0, z).project(lens)
      assert.ok(Math.abs((1 + pixel.x) / 2 - points[i][0]) < 1e-8)
      assert.ok(Math.abs((1 - pixel.y) / 2 - points[i][1]) < 1e-8)
    })
  })
})

test('A valid far stop remains reachable but a sky or invalid sample rejects the entire stroke', () => {
  const rig = createRig()
  poseRig(rig, { x: 0, z: 0, yaw: 0 })
  function pixel(z) {
    const point = new Vector3(0, 0, z).project(rig.children[1])
    return [0.5, (1 - point.y) / 2]
  }
  const request = { camera: 1, mode: 'park', points: [pixel(-116)] }
  const guide = guideFromView(rig, request)
  assert.equal(guide.mode, 'park')
  assert.ok(Math.abs(guide.points[0][1] + 116) < 1e-8)
  for (const point of [pixel(-180), [0.5, 0.1], [1.1, 0.8], [NaN, 0.7]]) {
    assert.throws(() => guideFromView(rig, { ...request, points: [pixel(-8), point] }), RangeError)
  }
  for (const invalid of [{ mode: 'reverse' }, { camera: 6 }, { points: [] }]) {
    assert.throws(() => guideFromView(rig, { ...request, ...invalid }), RangeError)
  }
})

test('Picking and rendering share exact two-pixel seams even at fractional display scaling', () => {
  const views = Array.from({ length: 6 }, (_, i) => cameraViewport(1403, 527, i))
  for (let i = 0; i < 3; i++) {
    const front = views[i], rear = views[i + 3]
    assert.equal(front.x, rear.x)
    assert.equal(front.y - rear.y - rear.height, 2)
    if (i) assert.equal(front.x - views[i - 1].x - front.width, 2)
    assert.ok(front.x + front.width <= 1403 && front.y + front.height <= 527)
  }
})
