import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { road } from '../simulation/sim.js'
import { addBuildings } from './buildings.js'
import { addParking } from './parking.js'
import { addCars } from './cars.js'
import { addTrees } from './trees.js'
import { fixtures } from '../simulation/fixtures.js'

function point(s, offset, y) {
  const { x, z, yaw } = road(s)
  return new T.Vector3(x + Math.cos(yaw) * offset, y, z + Math.sin(yaw) * offset)
}

function texture(canvas) {
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}

// Keep paint and wheel wear in the asphalt texture so that distant lines mipmap with the road.
function pavement(image) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2048
  const ctx = canvas.getContext('2d')
  for (let i = 0; i < 4; i++) ctx.drawImage(image, (i % 2) * 1024, (i >> 1) * 1024)
  const scale = canvas.width / 8.6
  ctx.scale(scale, scale)
  ctx.translate(6.1, 0)
  for (const x of [-4.4, -2.8, -0.8, 0.8]) {
    const fade = ctx.createLinearGradient(x - 0.55, 0, x + 0.55, 0)
    fade.addColorStop(0, '#17161a00')
    fade.addColorStop(0.5, '#17161a38')
    fade.addColorStop(1, '#17161a00')
    ctx.fillStyle = fade
    ctx.fillRect(x - 0.55, 0, 1.1, 8.6)
  }
  ctx.fillStyle = '#fffdf0cf'
  for (const x of [-5.4, 1.8]) ctx.fillRect(x - 0.07, 0, 0.14, 8.6)
  ctx.fillStyle = '#ffc238e0'
  for (const x of [-1.92, -1.68]) ctx.fillRect(x - 0.055, 0, 0.11, 8.6)
  ctx.globalCompositeOperation = 'soft-light'
  ctx.globalAlpha = 0.45
  ctx.drawImage(image, -6.1, 0, 8.6, 8.6)
  return texture(canvas)
}

function ground(scene, asphalt, grass, gravel, path) {
  // Each pair is a cross-section of the road, from left to right.
  function strip(a, b, map, color, tile, start = -260, end = 380, height = 0) {
    const positions = [], uv = [], index = []
    for (let s = start; s <= end; s++) {
      const i = positions.length / 3
      const edge = typeof b === 'function' ? b(s) : b
      positions.push(...point(s, a, height), ...point(s, edge, height))
      uv.push(0, s / tile, (edge - a) / tile, s / tile)
      if (s < end) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3)
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(index)
    geometry.computeVertexNormals()
    const mesh = new T.Mesh(geometry, new T.MeshLambertMaterial({ map, color }))
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  const top = pavement(asphalt.image)
  for (const map of [top, grass, gravel, path]) {
    map.wrapS = map.wrapT = T.RepeatWrapping
    map.anisotropy = 8
  }
  asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping
  asphalt.anisotropy = 8
  strip(-6.1, 2.5, top, 0xffffff, 8.6, -340, 122)
  strip(-6.1, 2.5, asphalt, 0xe2e3e5, 4.3, 122, 132)
  strip(-6.1, 2.5, top, 0xffffff, 8.6, 132, 495)
  strip(-10, -6.1, path, 0xb5aea4, 3)
  strip(-9.7, -6.1, gravel, 0xffffff, 3, -21, 41, 0.008)
  strip(2.5, s => (s > 130 && s < 145 ? 6 : 3.2 + 0.09 * Math.sin(s * 2)), path, 0xd2c7af, 3)
  strip(-22, -9.99, grass, 0x96ca96, 9)
  strip(3, 40, grass, 0x99d99b, 10, -260, 380, -0.01)

  const hills = new T.PlaneGeometry(900, 900, 150, 150).rotateX(-Math.PI / 2)
  const { position, uv } = hills.attributes
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i)
    const distance = Math.max(0, Math.hypot(x - 10, z) - 165)
    const wave = Math.sin(x * 0.034 + z * 0.016) + Math.cos(z * 0.042) + 0.35 * Math.sin(x * 0.123 + z * 0.08)
    const along = (x - 10) * 0.338 - z * 0.941
    const across = (x - 10) * 0.941 + z * 0.338
    const clearance = Math.min(Math.abs(across), Math.abs(along - 66), Math.abs(x))
    position.setY(i, -0.12 + Math.min(distance, Math.max(0, clearance - 12)) * (0.27 + 0.1 * wave))
    uv.setXY(i, x / 42, z / 42)
  }
  hills.computeVertexNormals()
  const terrain = new T.Mesh(hills, new T.MeshLambertMaterial({ map: grass, color: 0x769b7f }))
  terrain.position.z = -60
  terrain.receiveShadow = true
  scene.add(terrain)
}

function roadside(group) {
  const wood = new T.MeshLambertMaterial({ color: 0x665342 })
  const metal = new T.MeshLambertMaterial({ color: 0x565756 })
  const ceramic = new T.MeshLambertMaterial({ color: 0xc3c5ba })
  const amber = new T.MeshLambertMaterial({ color: 0xf79b21 })
  const wire = new T.MeshBasicMaterial({ color: 0x262422 })
  function put(geometry, material, p, s) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.copy(p)
    mesh.rotation.y = -road(s).yaw
    group.add(mesh)
  }
  for (let s = -90; s <= 240; s += 30) {
    put(new T.CylinderGeometry(0.108, 0.175, 9, 9), wood, point(s, -10, 4.5), s)
    put(new T.BoxGeometry(2.5, 0.16, 0.17), wood, point(s, -10, 8.25), s)
    for (const d of [-11, -10, -9]) {
      const h = d === -10 ? 9.1 : 8.55
      put(new T.CylinderGeometry(0.064, 0.059, 0.25, 6), ceramic, point(s, d, h - 0.1), s)
      const from = point(s, d, h)
      const to = point(s + 30, d, h)
      const middle = from.clone().lerp(to, 0.5)
      middle.y -= 1.7
      const cable = new T.QuadraticBezierCurve3(from, middle, to)
      group.add(new T.Mesh(new T.TubeGeometry(cable, 12, 0.018, 4), wire))
    }
  }
  for (let s = -54; s < 220; s += 12) {
    if (Math.abs(s - 127) < 9) continue
    const d = -5.89
    put(new T.BoxGeometry(0.08, 0.88, 0.04), ceramic, point(s, d, 0.44), s)
    put(new T.BoxGeometry(0.09, 0.21, 0.05), metal, point(s, d, 0.74), s)
    put(new T.BoxGeometry(0.065, 0.11, 0.056), amber, point(s, d, 0.74), s)
  }
}

function addFixtures(group, asphalt) {
  const yellow = new T.MeshStandardMaterial({ color: 0xffb30b, roughness: 0.46, metalness: 0.2 })
  const black = new T.MeshLambertMaterial({ color: 0x25282b })
  const reflector = new T.MeshLambertMaterial({ color: 0xfffce8, emissive: 0x393524 })
  const concrete = new T.MeshLambertMaterial({ map: asphalt, color: new T.Color(2.6, 2.55, 2.4) })
  for (const { x, z, yaw, length, width, height, kind } of fixtures) {
    const base = new T.Group()
    base.position.set(x, 0, z)
    base.rotation.y = -yaw
    group.add(base)
    function block(material, w, h, l, y, offset = 0) {
      const mesh = new T.Mesh(new T.BoxGeometry(w, h, l), material)
      mesh.position.set(0, y + h / 2, offset)
      base.add(mesh)
    }
    if (kind === 'bollard') {
      let y = 0
      for (const [top, material] of [
        [0.1, black], [0.52, yellow], [0.61, black], [0.72, yellow],
        [0.81, black], [0.845, yellow], [0.89, reflector], [height, yellow],
      ]) {
        block(material, width, top - y, length, y)
        y = top
      }
    } else {
      // Four cast concrete panels with recessed seams and reflective end bands.
      if (width > length) base.rotation.y -= Math.PI / 2
      const thickness = Math.min(width, length), panel = Math.max(width, length) / 4
      block(black, thickness - 0.03, height - 0.02, panel * 4 - 0.016, 0)
      for (let i = 0; i < 4; i++) {
        block(concrete, thickness, height, panel - 0.012, 0, (i - 1.5) * panel)
      }
      for (const side of [-1, 1]) {
        const offset = side * (2 * panel - 0.003)
        block(black, thickness, 0.54, 0.006, height - 0.58, offset)
        for (const y of [height - 0.51, height - 0.27]) {
          block(yellow, thickness - 0.06, 0.14, 0.004, y, offset + side * 0.002)
        }
      }
    }
  }
}

function staticMeshes(scene, asphalt) {
  const group = new T.Group()
  addBuildings(group)
  addParking(group, asphalt, point)
  addFixtures(group, asphalt)
  roadside(group)
  group.updateMatrixWorld(true)
  const batches = new Map()
  group.traverse(obj => {
    if (!obj.isMesh) return
    if (!batches.has(obj.material)) batches.set(obj.material, [])
    batches.get(obj.material).push(obj.geometry.clone().applyMatrix4(obj.matrixWorld))
  })
  for (const [material, parts] of batches) {
    const mesh = new T.Mesh(mergeGeometries(parts), material)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
}

export async function createScene(traffic) {
  const scene = new T.Scene()
  const loader = new T.TextureLoader()
  const [sky, asphalt, grass, gravel, path] = await Promise.all([
    'sky.webp', 'asphalt.jpg', 'grass.webp', 'gravel.webp', 'path.webp',
  ].map(async name => {
    const map = await loader.loadAsync(import.meta.env.BASE_URL + name)
    map.colorSpace = T.SRGBColorSpace
    return map
  }))
  sky.mapping = T.EquirectangularReflectionMapping
  scene.background = sky
  scene.backgroundRotation.y = 0.8
  scene.environment = sky
  scene.environmentIntensity = 0.35
  scene.fog = new T.FogExp2(0xc1d2e0, 0.008)
  const sun = new T.DirectionalLight(0xffefd7, 2.65)
  sun.position.set(-82, 105, -9)
  sun.target.position.set(10, 0, -60)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  Object.assign(sun.shadow.camera, { left: -153, right: 153, top: 120, bottom: -120, near: 10, far: 300 })
  sun.shadow.normalBias = 0.035
  sun.shadow.bias = -0.00014
  scene.add(sun, sun.target, new T.HemisphereLight(0xc6dcff, 0xb5a68e, 1.65))
  ground(scene, asphalt, grass, gravel, path)
  staticMeshes(scene, asphalt)
  addTrees(scene, point)
  const updateCars = await addCars(scene, traffic)
  scene.updateMatrixWorld(true)
  scene.matrixWorldAutoUpdate = false
  return { scene, updateCars }
}
