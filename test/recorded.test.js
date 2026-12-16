import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { Matrix3, Vector3 } from 'three'
import { advance, command, createDrive } from '../src/simulation/drive.js'
import { recordedActors, vehiclePose } from '../src/simulation/recorded.js'
import { createFollower } from '../src/simulation/follower.js'
import scenes from '../src/scenes.json' with { type: 'json' }

for (const scene of Object.keys(scenes)) {
  const rig = new URL(`../public/streetworld/${scene}/rig.json`, import.meta.url)
  if (!existsSync(rig)) {
    test(`${scene} · recorded actors`, { skip: `Local public/streetworld/${scene}/rig.json is missing` })
    continue
  }
  const meta = JSON.parse(readFileSync(rig))
  const basis = new Matrix3().set(...meta.worldToLocal.flat())

  test(`${scene} · cover all source IDs without duplicating background cars or pedestrians in a frame`, () => {
    const seen = new Map()
    for (let tick = 0; tick <= 400; tick++) {
      const actors = recordedActors(meta, tick / 20)
      assert.equal(new Set(actors.map(a => a.id)).size, actors.length)
      for (const actor of actors) seen.set(actor.id, actor)
    }
    const posts = [...seen.values()].filter(a => a.type === 'obstacle')
    assert.deepEqual(posts, meta.estimatedPosts ?? [])
    assert.equal(seen.size, meta.annotations.length + posts.length)
    assert.equal(meta.cars.length, scenes[scene].vehicles)
    assert.equal(meta.annotations.filter(a => a.index !== undefined).length, meta.cars.length)
    for (const { id, type, length, width } of meta.annotations) {
      const actor = seen.get(id)
      assert.deepEqual([actor.type, actor.length, actor.width], [type, length, width])
      assert.ok(length > 0 && width > 0)
    }
  })

  test(`${scene} · boxes share rendered vehicle visibility, delayed follower poses and parked anchors`, () => {
    const { index } = createFollower(meta, scene)
    const follower = { index, time: meta.cars[index][0][0] }
    const cars = meta.annotations.filter(a => a.type === 'vehicle')
    const followerId = cars.find(c => c.index === index).id
    const now = recordedActors(meta, 30, follower)
    assert.ok(now.some(a => a.id === followerId))
    assert.ok(!recordedActors(meta, 30).some(a => a.id === followerId))
    for (const car of cars) {
      const actor = now.find(a => a.id === car.id)
      const pose = car.poses?.[0] ?? vehiclePose(meta, car.index, 30, follower)
      assert.equal(Boolean(actor), Boolean(pose))
      if (!actor) continue
      const center = new Vector3(...pose.slice(1, 4)).applyMatrix3(basis)
      const forward = new Vector3(1, 0, 0).applyAxisAngle(new Vector3(0, 0, 1), pose[4]).applyMatrix3(basis)
      assert.ok(Math.hypot(actor.x - center.x, actor.z - center.z) < 1e-6)
      assert.ok(Math.hypot(Math.sin(actor.yaw) - forward.x, -Math.cos(actor.yaw) - forward.z) < 1e-6)
    }
  })

  const types = new Set(meta.annotations.filter(a => a.type !== 'vehicle').map(a => a.type))
  for (const type of types) test(`${scene} · ${type} boxes interpolate and disappear after their last sample`, () => {
    const { id, poses } = meta.annotations.find(a => a.type === type && a.poses.length > 1)
    const [a, b] = poses
    const actor = recordedActors(meta, (a[0] + b[0]) / 2).find(p => p.id === id)
    const center = new Vector3().fromArray(a, 1).lerp(new Vector3().fromArray(b, 1), 0.5).applyMatrix3(basis)
    assert.ok(Math.hypot(actor.x - center.x, actor.z - center.z) < 1e-6)
    assert.ok(!recordedActors(meta, poses.at(-1)[0] + 0.1).some(p => p.id === id))
  })

  if (scene === '0131') test('0131 · a slow left turn only hits a post when its local footprint is supplied', () => {
    const run = createDrive('street', 100, { id: scene, meta })
    command(run, 'KeyD', true, 0)
    command(run, 'ArrowLeft', true, 0)
    advance(run, 500)
    command(run, 'ArrowUp', true, 500)
    advance(run, 1500)
    command(run, 'ArrowUp', false, 1500)
    assert.equal(run.collisions.length, 0)
    advance(run, 3500)
    if (!meta.estimatedPosts?.length) return assert.deepEqual(run.collisions, [])
    assert.equal(run.collisions.length, 1)
    const hit = run.collisions[0]
    const post = meta.estimatedPosts.find(p => p.id === hit.id)
    assert.equal(hit.type, 'obstacle')
    assert.ok(post && Math.abs(hit.x - post.x) <= post.width / 2 && Math.abs(hit.z - post.z) <= post.length / 2)
  })
}
