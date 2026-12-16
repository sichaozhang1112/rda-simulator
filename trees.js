import * as T from 'three'

// Alpha-tested sprays of leaves on 3D branches. The same geometry casts shadows in all six views.
function canopy(random) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 384
  const ctx = canvas.getContext('2d')
  ctx.strokeStyle = '#514433'
  for (let i = 0; i < 90; i++) {
    const angle = random() * Math.PI * 2
    const radius = 150 * Math.sqrt(random())
    const x = 192 + Math.cos(angle) * radius
    const y = 199 + Math.sin(angle) * radius
    ctx.beginPath()
    ctx.moveTo(192, 236)
    ctx.quadraticCurveTo(x, y + 35, x, y)
    ctx.stroke()
    const brightness = 24 + 27 * (1 - y / 384) + 12 * random()
    for (let j = 0; j < 30; j++) {
      ctx.fillStyle = `hsl(${69 + random() * 24}, 40%, ${brightness + 22 * random() - 10}%)`
      ctx.beginPath()
      ctx.ellipse(x + 58 * (random() - 0.5), y + 43 * (random() - 0.5), 4 + random() * 5, 3.4, random() * Math.PI, 0, 7)
      ctx.fill()
    }
  }
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return new T.MeshLambertMaterial({ map, alphaTest: 0.37, side: T.DoubleSide })
}

export function addTrees(scene, point) {
  let seed = 29
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 2 ** 32
  const branches = [], leaves = []
  const dummy = new T.Object3D()
  function instance(list, tint) {
    dummy.updateMatrix()
    list.push([dummy.matrix.clone(), tint])
  }
  const up = new T.Vector3(0, 1, 0)
  function trunk(start, end, radius) {
    const dir = end.clone().sub(start)
    dummy.position.lerpVectors(start, end, 0.5)
    dummy.scale.set(radius, dir.length(), radius)
    dummy.quaternion.setFromUnitVectors(up, dir.normalize())
    instance(branches, new T.Color(0x544b3c))
  }
  function tree(s, d, h) {
    if (Math.abs(s - 127) < 9) return
    const base = point(s, d, -0.15)
    const tint = new T.Color().setHSL(0.20 + random() * 0.12, 0.22 + random() * 0.29, 0.36 + random() * 0.37)
    const w = (0.22 + random() * 0.2) * h
    const at = (x, y, z) => new T.Vector3(base.x + w * x, base.y + h * y, base.z + w * z)
    trunk(base, at(0, 0.73, 0), h * 0.022)
    const near = Math.abs(d) < 22 && s > -85 && s < 230
    const count = near ? 14 : 6
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4 + random()
      const y = 0.52 + i / count * 0.42 + 0.08 * random()
      const distance = Math.sqrt(1 - i / count) * (0.55 + random() * 0.42)
      const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance
      if (near) trunk(at(0, y - 0.27, 0), at(x, y, z), h * 0.009)
      for (let j = 0; j < (near ? 5 : 3); j++) {
        dummy.position.copy(at(x + 0.32 * (random() - 0.5), y, z + 0.32 * (random() - 0.5)))
        const size = (near ? 1.03 : 1.52) * w
        dummy.scale.set(size, size * (0.8 + random() * 0.4), 1)
        dummy.rotation.set(random() * 1.15 - 0.55, angle + 1.9 * j, random() - 0.5, 'YXZ')
        instance(leaves, tint.clone().multiplyScalar((y - 0.2) * (0.75 + random() * 0.5)))
      }
    }
  }
  for (let s = -158; s < 306; s += 7) {
    tree(s, -12 - random() * 15, 6 + 9 * random())
    tree(s + random() * 7, -25 - random() * 32, 8 + 13 * random())
    tree(s + random() * 6, 42 + random() * 18, 9 + 12 * random())
    if (s < -58 || s > 211) tree(s, 8 + random() * 14, 8 + random() * 9)
  }
  for (const s of [-46, -19, -7, 19, 34, 46, 69, 78, 91, 106, 142, 151, 186, 201]) {
    tree(s, s >= 142 ? 5.6 : 6.3 + random() * 1.2, 7 + random() * 5)
  }
  for (const s of [-63, -38, 0, 17, 45, 58, 72, 98, 136, 152, 172, 191, 208]) {
    tree(s, -10.9, 10 + 6 * random())
  }
  for (let i = 0; i < 115; i++) {
    const s = random() * 315 - 78
    tree(s, -11.5 - random() * 5, 1.1 + random() * 3)
  }
  function batch(list, geometry, material) {
    const mesh = new T.InstancedMesh(geometry, material, list.length)
    list.forEach(([matrix, tint], i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, tint)
    })
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
  }
  batch(branches, new T.CylinderGeometry(0.4, 1, 1, 6), new T.MeshLambertMaterial())
  batch(leaves, new T.PlaneGeometry(), canopy(random))
}
