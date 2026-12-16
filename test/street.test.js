import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { calibratedRig } from '../src/scene/street.js'
import { poseRig } from '../src/scene/cameras.js'
import { advance, command, createDrive } from '../src/simulation/drive.js'
import scenes from '../src/scenes.json' with { type: 'json' }

for (const id of Object.keys(scenes)) {
  const path = new URL(`../public/streetworld/${id}/rig.json`, import.meta.url)
  if (!existsSync(path)) {
    test.skip(`${id} camera and route checks require the local StreetWorld rig.json`)
    continue
  }
  const meta = JSON.parse(readFileSync(path))
  test(`${id} real lens axes stay aligned with calibrated principal points through a turn`, () => {
    const rig = calibratedRig(meta)
    const names = ['FRONT_LEFT', 'FRONT', 'FRONT_RIGHT', 'BACK_LEFT', 'BACK', 'BACK_RIGHT']
    const directions = rig.children.map(c => c.getWorldDirection(new Vector3()))
    poseRig(rig, { x: 1, z: -5, yaw: 0.31 })
    rig.children.forEach((lens, i) => {
      const { K, W, H, ego2camera } = meta.camera[names[i]]
      // X forward and Y left in the source. Back cameras must still face backward.
      assert.equal(Math.sign(directions[i].z), i < 3 ? -1 : 1)
      if (i % 3 !== 1) assert.equal(Math.sign(directions[i].x), i % 3 === 0 ? -1 : 1)
      assert.ok(Math.abs(lens.position.length() - Math.hypot(...ego2camera.slice(0, 3).map(r => r[3]))) < 1e-5)
      const ray = directions[i].applyAxisAngle(new Vector3(0, 1, 0), -0.31)
      const ndc = lens.getWorldPosition(new Vector3()).addScaledVector(ray, 10).project(lens)
      assert.ok(Math.abs((ndc.x + 1) * W / 2 - K[0][2]) < 0.001)
      assert.ok(Math.abs((1 - ndc.y) * H / 2 - K[1][2]) < 0.001)
    })
  })

  test(`${id} driving straight continues to the far map edge`, () => {
    const run = createDrive('street', 100, { id, meta })
    advance(run, 12000)
    assert.equal(run.car.z, 0)
    assert.equal(run.car.status, 'running')
    command(run, 'KeyD', true, 12000)
    command(run, 'ArrowUp', true, 12000)
    advance(run, 22000)
    assert.equal(run.car.status, 'running')
    assert.ok(run.car.z < -70)
    advance(run, 30000)
    assert.equal(run.car.x, 0)
    assert.equal(run.car.yaw, 0)
    assert.equal(run.car.status, 'ended')
    assert.ok(run.car.speed > 0 && run.car.z < -140)
    assert.ok(run.trajectory.at(-2).z >= -140, 'The first step outside ends the drive')
    assert.equal(run.car.gap, undefined)
    assert.equal(run.traffic, undefined)
  })
}
