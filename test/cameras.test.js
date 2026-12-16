import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createRig, poseRig } from '../src/scene/cameras.js'
import { STOP_S, road } from '../src/simulation/sim.js'

test('All six camera centers and bearings follow one pose in vehicle-relative order', () => {
  const rig = createRig()
  const cameras = rig.children
  assert.equal(cameras.length, 6)
  const initial = cameras.map(c => c.getWorldPosition(new Vector3()))
  assert.ok(initial[1].z < 0 && initial[4].z > 0)
  for (const i of [0, 3]) {
    assert.ok(initial[i].x < 0 && initial[i + 2].x > 0)
  }
  const yaw = 0.33
  poseRig(rig, { x: 7, z: -65, yaw })
  cameras.forEach((camera, i) => {
    const expected = initial[i].applyAxisAngle(new Vector3(0, 1, 0), -yaw).add(new Vector3(7, 0, -65))
    assert.ok(camera.getWorldPosition(new Vector3()).distanceTo(expected) < 1e-8)
    const d = camera.getWorldDirection(new Vector3())
    const bearing = yaw + [-55, 0, 55, -110, 180, 110][i] * Math.PI / 180
    assert.ok(Math.cos(Math.atan2(d.x, -d.z) - bearing) > 0.99999)
    const halfAngle = Math.atan(1 / camera.projectionMatrix.elements[0])
    assert.ok(Math.abs(halfAngle * 360 / Math.PI - (i === 4 ? 110 : 70)) < 1e-6)
  })
})

test('Both ends of the stop line are visible when the front bumper reaches the stopping zone', () => {
  const rig = createRig()
  poseRig(rig, road(STOP_S - 2.25 - 4))
  const { x, z, yaw } = road(STOP_S)
  for (const d of [-1.6, 1.6]) {
    const point = new Vector3(x + d * Math.cos(yaw), 0, z + d * Math.sin(yaw))
    const ndc = point.project(rig.children[1])
    assert.ok(ndc.toArray().every(v => Math.abs(v) < 1))
  }
})
