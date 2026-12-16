import * as THREE from 'three'
import { road } from '../simulation/sim.js'

// One 3.2 m tile, with 20 cm courses and staggered seams on the roof.
function surface(kind) {
  const pixels = new Uint8Array(256 * 256 * 4)
  let seed = 12
  for (let i = 0; i < pixels.length; i += 4) {
    const x = i / 4 % 256
    const y = Math.floor(i / 1024)
    const row = Math.floor(y / 16)
    const joint = (x + 16 * (row % 2)) % 32
    seed = Math.imul(1664525, seed) + 1013904223 >>> 0
    const grain = seed / 2 ** 32
    let light = 125 + grain * 127
    if (kind === 'siding') light = 213 + grain * 20 - (y % 16) * 3
    const seam = y % 16 < 2 || (kind === 'shingles' && joint < 2)
    const shade = kind !== 'concrete' && seam ? 0.46 : 1
    pixels[i] = pixels[i + 1] = pixels[i + 2] = light * shade
    pixels[i + 3] = 255
  }
  const map = new THREE.DataTexture(pixels, 256, 256)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return new THREE.MeshLambertMaterial({ map, vertexColors: true })
}

export function addBuildings(scene) {
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true })
  const siding = surface('siding')
  const shingles = surface('shingles')
  const concrete = surface('concrete')
  const trim = 0xe7e2d4
  const glass = 0x607988
  const wood = 0x87725a

  function box(parent, color, x, y, z, w, h, d, material = plain) {
    const geometry = new THREE.BoxGeometry(w, h, d)
    const { normal, uv } = geometry.attributes
    const tint = new THREE.Color(color)
    const colors = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3)
    for (let i = 0; i < uv.count; i++) {
      const top = geometry.attributes.position.getY(i) > 0
      let light = 1
      if (color === glass && !top) light = 0.05
      if (material === siding && !top && h > 2) light = 0.66
      colors.setXYZ(i, tint.r * light, tint.g * light, tint.b * light)
      const u = normal.getX(i) ? d : w
      const v = normal.getY(i) ? d : h
      uv.setXY(i, uv.getX(i) * u / 3.2, uv.getY(i) * v / 3.2)
    }
    geometry.setAttribute('color', colors)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  function roof(parent, w, d, y, rise, wall, tile) {
    const gable = box(parent, wall, 0, y + rise / 2, 0, w, rise, d, siding)
    const { position } = gable.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) > 0) position.setZ(i, 0)
    }
    gable.geometry.computeVertexNormals()
    const angle = Math.atan2(rise, d / 2)
    const slope = (d / 2 + 0.45) / Math.cos(angle)
    for (const side of [-1, 1]) {
      const z = side * (d / 4 + 0.225)
      const mid = y + rise - Math.abs(z) * Math.tan(angle)
      box(parent, trim, 0, mid, z, w + 0.7, 0.18, slope).rotation.x = side * angle
      box(parent, tile, 0, mid + 0.12, z, w + 0.78, 0.09, slope + 0.12, shingles).rotation.x = side * angle
    }
    box(parent, tile, 0, y + rise + 0.15, 0, w + 0.8, 0.12, 0.23)
  }

  function windowFrame(parent, x, y, z, shutters) {
    box(parent, trim, x, y, z, 1.6, 1.65, 0.14)
    box(parent, glass, x, y, z + 0.075, 1.44, 1.49, 0.04)
    box(parent, trim, x, y, z + 0.11, 1.46, 0.065, 0.04)
    box(parent, trim, x, y, z + 0.11, 0.055, 1.5, 0.04)
    box(parent, trim, x, y - 0.84, z, 1.76, 0.09, 0.32)
    if (shutters) {
      for (const side of [-1, 1]) box(parent, shutters, x + side, y, z, 0.37, 1.62, 0.1, siding)
    }
  }

  // Local +Z faces the road. Each lot is anchored at its driveway entrance.
  function house(s, depth, floors, wall, tile, accent) {
    const { x, z, yaw } = road(s)
    const lot = new THREE.Group()
    lot.position.set(x, 0, z)
    lot.rotation.y = -Math.PI / 2 - yaw
    scene.add(lot)

    const slab = (depth - 2.5 - 4 * 0.025) / 5
    for (let i = 0; i < 5; i++) {
      box(lot, 0xbebbb1, 0, -0.045, -2.5 - i * (slab + 0.025) - slab / 2, 4, 0.12, slab, concrete)
    }
    box(lot, 0xbebbb1, -5.7, -0.03, -depth + 1.95, 7.4, 0.1, 1.1, concrete)
    const garage = new THREE.Group()
    garage.position.set(0, 0, -depth - 3.6)
    garage.rotation.y = Math.PI / 2
    lot.add(garage)
    box(garage, wall, 0, 1.48, 0, 7.2, 2.96, 5.8, siding)
    roof(garage, 7.2, 5.8, 2.96, 1.48, wall, tile)
    box(lot, trim, 0, 1.24, -depth, 4.48, 2.48, 0.14)
    for (let i = 0; i < 4; i++) {
      box(lot, 0xbdb9ad, 0, 0.31 + i * 0.57, -depth + 0.07, 4.2, 0.545, 0.06)
      box(lot, glass, i - 1.5, 2, -depth + 0.1, 0.88, 0.31, 0.04)
    }
    box(lot, trim, 0, 3.52, -depth, 0.78, 0.46, 0.08)
    box(lot, accent, 0, 3.52, -depth + 0.05, 0.67, 0.35, 0.05, siding)

    const home = new THREE.Group()
    home.position.set(-8.3, 0, -depth - 5.2)
    lot.add(home)
    const eave = 0.4 + floors * 2.95
    box(home, wall, 0, eave / 2, 0, 10.8, eave, 8.4, siding)
    box(home, 0x938b80, 0, 0.2, 0, 10.86, 0.4, 8.46)
    roof(home, 10.8, 8.4, eave, floors === 1 ? 2.5 : 2, wall, tile)
    box(home, 0x8b5b45, -3.5, eave + 1.5, -1, 0.94, 3, 0.74)
    box(home, 0x574a42, -3.5, eave + 3, -1, 1.06, 0.18, 0.87)
    for (const side of [-1, 1]) {
      const end = new THREE.Group()
      end.rotation.y = side * Math.PI / 2
      home.add(end)
      for (let level = 0; level < floors; level++) {
        const y = 1.94 + level * 2.95
        windowFrame(home, 3.35 * side, y, 4.2, accent)
        if (side === -1 || level > 0) {
          windowFrame(end, -1.9, y, 5.4)
          windowFrame(end, 1.9, y, 5.4)
        }
      }
      box(home, trim, 5.38 * side, eave / 2, 4.18, 0.18, eave, 0.18)
    }
    if (floors === 2) windowFrame(home, 0, 4.89, 4.2)
    box(home, trim, 0, 1.51, 4.2, 1.36, 2.28, 0.21)
    box(home, accent, 0, 1.46, 4.31, 1.13, 2.15, 0.09)
    box(home, glass, 0, 2, 4.37, 0.87, 0.76, 0.02)
    const porch = floors === 1 ? 9.8 : 4
    box(home, 0xb8b0a2, 0, 0.2, 5.33, porch, 0.4, 2.26)
    box(home, 0xb8b0a2, 0, 0.1, 6.64, 2.2, 0.2, 0.36)
    box(home, tile, 0, 3.12, 5.5, porch + 0.5, 0.16, 2.82, shingles).rotation.x = 0.16
    box(home, trim, 0, 2.83, 6.75, porch + 0.46, 0.18, 0.22)
    for (const side of [-1, 1]) {
      const edge = porch / 2 - 0.18
      box(home, trim, side * edge, 1.6, 6.23, 0.2, 2.5, 0.2)
      if (floors === 1) {
        box(home, trim, side * 1.35, 1.6, 6.23, 0.2, 2.5, 0.2)
        box(home, trim, side * 3, 1.24, 6.23, 3.4, 0.1, 0.14)
        for (let i = 0; i < 12; i++) box(home, trim, side * (1.62 + i * 0.26), 0.8, 6.23, 0.07, 0.8, 0.07)
      }
    }

    for (const [start, count] of [[-17.5, 5], [2.5, 4]]) {
      for (let i = 0; i <= count; i++) box(lot, wood, start + i * 3, 0.6, -8, 0.15, 1.2, 0.15)
      for (const h of [0.42, 0.94]) box(lot, wood, start + 1.5 * count, h, -7.9, 3 * count, 0.14, 0.07)
    }
    box(lot, wood, -3.4, 0.54, -3.8, 0.12, 1.08, 0.12)
    box(lot, 0x383937, -3.4, 1.19, -3.8, 0.26, 0.27, 0.51)
    box(lot, 0xa03627, -3.55, 1.22, -3.82, 0.045, 0.07, 0.28)
    box(lot, 0x9d9c96, -3.4, 1.19, -3.54, 0.26, 0.27, 0.03)
  }

  house(-36, 20, 2, 0x9da498, 0x535354, 0x344b45)
  house(6, 17, 1, 0xd8cbb2, 0x625950, 0x5e3832)
  house(55, 21, 2, 0x8ea3aa, 0x454b50, 0x293c46)
}
