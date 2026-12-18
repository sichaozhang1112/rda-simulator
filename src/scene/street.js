import { EquirectangularReflectionMapping, Group, Matrix4, PerspectiveCamera, Scene, SRGBColorSpace, TextureLoader } from 'three'
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark'
import { vehiclePose } from '../simulation/recorded.js'

function rotation(rows) {
  return new Matrix4().set(...rows[0], 0, ...rows[1], 0, ...rows[2], 0, 0, 0, 0, 1)
}

export function calibratedRig({ camera, worldToLocal, egoRotation }) {
  const rig = new Group()
  const ego = rotation(worldToLocal).multiply(rotation(egoRotation))
  for (const name of ['FRONT_LEFT', 'FRONT', 'FRONT_RIGHT', 'BACK_LEFT', 'BACK', 'BACK_RIGHT']) {
    const { W, H, K, ego2camera } = camera[name]
    const near = 0.14, far = 450
    const lens = new PerspectiveCamera(50, W / H, near, far)
    const [[fx, , cx], [, fy, cy]] = K
    lens.projectionMatrix.makePerspective(-cx * near / fx, (W - cx) * near / fx,
      cy * near / fy, (cy - H) * near / fy, near, far)
    lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert()
    // JSON matrices are row-major. Convert OpenCV's down and forward axes to GL.
    const cv = new Matrix4().set(...ego2camera.flat()).invert()
    lens.applyMatrix4(ego.clone().multiply(cv).scale({ x: 1, y: -1, z: -1 }))
    rig.add(lens)
  }
  rig.updateMatrixWorld(true)
  return rig
}

export async function createStreet(renderer, id) {
  const base = `${import.meta.env.BASE_URL}streetworld/${id}/`
  const meta = await (await fetch(base + 'rig.json')).json()
  const rig = calibratedRig(meta)
  const scene = new Scene()
  const sky = await new TextureLoader().loadAsync(base + 'sky.jpg')
  sky.colorSpace = SRGBColorSpace
  sky.mapping = EquirectangularReflectionMapping
  scene.background = sky
  const world = new Group()
  world.setRotationFromMatrix(rotation(meta.worldToLocal))
  scene.add(world)
  const load = name => {
    const mesh = new SplatMesh({ url: base + name + '.splat', editable: false, raycastable: false })
    world.add(mesh)
    return mesh.initialized
  }
  await load('background')
  const cars = await Promise.all(meta.cars.map((_, i) => load(i)))

  // All cameras draw the same updated splats, with one radial order per frame.
  const spark = new SparkRenderer({ renderer, enableLod: false, autoUpdate: false, sortRadial: true })
  scene.add(spark)
  function update(time, follower) {
    cars.forEach((mesh, i) => {
      const pose = vehiclePose(meta, i, time, follower)
      mesh.opacity = pose ? 1 : 0
      if (!pose) return
      mesh.position.set(pose[1], pose[2], pose[3])
      mesh.rotation.z = pose[4]
    })
    scene.updateMatrixWorld(true)
    return spark.update({ scene, camera: rig.children[1] })
  }
  await update(0)
  function dispose() {
    spark.dispose()
    sky.dispose()
    for (const mesh of world.children) mesh.dispose()
  }
  return { id, scene, rig, update, dispose, meta }
}
