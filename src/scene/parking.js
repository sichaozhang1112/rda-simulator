import * as T from 'three'
import { road, STOP_S } from '../simulation/sim.js'

const crossing = STOP_S + 7
const yaw = road(crossing).yaw
const quarter = Math.PI / 2
const bars = [
  [STOP_S, 0, 0], [crossing + 7, -3.6, Math.PI],
  [crossing - 1.8, -8.8, quarter], [crossing + 1.8, 5.2, -quarter],
]
const bays = [[80, 2.5], [82, 5.7], [112, 5.7], [115, 2.5]]
const lot = [[172, 2.5], [169, 7], [203, 7], [203, 40], [146, 40], [146, 7], [159, 7], [156, 2.5]]

// Ground features for the cameras' semantic pass, including the gaps in
// the painted road at the junction and both open parking entrances.
export function roadFeatures() {
  function point(s, d) {
    const { x, z, yaw } = road(s)
    return [x + d * Math.cos(yaw), z + d * Math.sin(yaw)]
  }
  const edges = []
  function edge(...vertices) {
    const line = []
    for (let i = 1; i < vertices.length; i++) {
      const [s, d] = vertices[i - 1], [end, side] = vertices[i]
      const count = Math.ceil(Math.hypot(end - s, side - d) / 2)
      for (let j = 0; j < count; j++) line.push(point(s + (end - s) * j / count, d + (side - d) * j / count))
    }
    edges.push([...line, point(...vertices.at(-1))])
  }
  for (const d of [-6.1, -1.8, 2.5]) {
    edge([-160, d], ...(d === 2.5 ? bays : []), [122, d])
    edge([132, d], ...(d === 2.5 ? lot.toReversed() : []), [300, d])
    for (const side of [-1, 1]) {
      const s = crossing + d + 1.8
      edge([s, -1.8 + side * 5], [s, side * 150])
    }
  }
  const stops = bars.map(([s, d, angle]) => [-1.615, 1.615].map(offset =>
    point(s - offset * Math.sin(angle), d + offset * Math.cos(angle))))
  return { edges, stops }
}

// Paint, parked vehicles and scoring all use the same rectangles in road coordinates.
export const spaces = []
for (let i = 0; i < 4; i++) {
  spaces.push({ s: 85.75 + i * 7.5, d: 4, length: 7.5, width: 3, yaw })
}
for (const d of [36, 11, 23.5]) {
  for (let i = 0; i < 17; i++) {
    if (d !== 36 && i >= 3 && i <= 7) continue
    spaces.push({ s: 148 + i * 3.2, d, length: 6, width: 3.2, yaw: yaw + (d === 11 ? -quarter : quarter) })
  }
}

function signFace(stop) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')
  ctx.translate(256, 256)
  ctx.fillStyle = stop ? '#c71616' : '#124d93'
  ctx.fillRect(-256, -256, 512, 512)
  ctx.lineWidth = 15
  ctx.strokeStyle = ctx.fillStyle = '#fff'
  if (stop) {
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * Math.PI / 4
      ctx.lineTo(Math.cos(a) * 245, Math.sin(a) * 245)
    }
    ctx.closePath()
    ctx.stroke()
  } else {
    ctx.strokeRect(-237, -237, 474, 474)
  }
  ctx.font = stop ? 'bold 169px Arial' : 'bold 436px Arial'
  ctx.textAlign = 'center'
  ctx.fillText(stop ? 'STOP' : 'P', 0, stop ? 59 : 154, 408)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return new T.MeshLambertMaterial({ map })
}

export function addParking(scene, asphalt, point) {
  const group = new T.Group()
  group.position.copy(point(crossing, 0, 0))
  group.rotation.y = -yaw
  scene.add(group)
  asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping
  asphalt.anisotropy = 8
  const pavement = new T.MeshLambertMaterial({ map: asphalt, color: 0xe2e3e5 })
  const shoulder = new T.MeshLambertMaterial({ map: asphalt, color: 0xd6bd94 })
  const white = new T.MeshLambertMaterial({ color: 0xf9f6e8 })
  const yellow = new T.MeshLambertMaterial({ color: 0xefad2a })
  const metal = new T.MeshLambertMaterial({ color: 0x777a7b })
  const concrete = new T.MeshLambertMaterial({ color: 0xb3aea2 })
  const stop = signFace(true)
  const parking = signFace(false)

  function put(geometry, material, s, d, y) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(d, y, crossing - s)
    group.add(mesh)
    return mesh
  }

  function pave(points, material = pavement) {
    const shape = new T.Shape(points.map(([s, d]) => new T.Vector2(d, s - crossing)))
    const geometry = new T.ShapeGeometry(shape).rotateX(-quarter)
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 6.1) / 4.3, (uv.getY(i) + crossing) / 4.3)
    put(geometry, material, crossing, 0, 0.003)
  }

  function line(s, d, length, width, material = white) {
    put(new T.PlaneGeometry(width, length).rotateX(-quarter), material, s, d, 0.008)
  }

  function curb(s, d, length, width) {
    put(new T.BoxGeometry(width, 0.18, length), concrete, s, d, 0.062)
  }

  function sign(s, d, angle, face) {
    put(new T.CylinderGeometry(0.042, 0.05, 2.5, 12), metal, s, d, 1.25)
    const geometry = face === stop ? new T.CircleGeometry(0.56, 8, Math.PI / 8) : new T.PlaneGeometry(1, 1)
    const front = geometry.translate(0, 0, 0.064).rotateY(-angle)
    const back = geometry.clone().rotateY(Math.PI)
    if (face === stop) back.translate(-0.12 * Math.sin(angle), 0, 0.12 * Math.cos(angle))
    put(front, face, s, d, 2.09)
    put(back, face === stop ? metal : face, s, d, 2.09)
  }

  // Cross street. Each corner is tangent to both road edges, clear of the signpost.
  for (const side of [-1, 1]) {
    const edge = -1.8 + side * 4.3
    const end = side * 335
    const from = -1.8 + side * 5
    pave([[crossing - 4.3, edge], [crossing - 4.3, end], [crossing + 4.3, end], [crossing + 4.3, edge]])
    for (const direction of [-1, 1]) {
      const mid = (from + end) / 2
      const width = Math.abs(end - from)
      line(crossing + direction * 3.6, mid, 0.14, width)
      line(crossing + direction * 0.12, mid, 0.11, width, yellow)
      const shoulderStart = -1.8 + side * 7
      const inner = crossing + direction * 4.3
      const outer = crossing + direction * 5.2
      pave([[inner, shoulderStart], [outer, shoulderStart], [outer, end], [inner, end]], shoulder)
      for (let distance = 18; distance <= 180; distance += 18) {
        const d = side * distance
        const s = crossing + direction * 4.6
        put(new T.BoxGeometry(0.045, 0.85, 0.09), white, s, d, 0.425)
        put(new T.BoxGeometry(0.055, 0.15, 0.095), metal, s, d, 0.74)
        put(new T.BoxGeometry(0.06, 0.08, 0.08), yellow, s, d, 0.74)
      }
      const corner = [[crossing + direction * 4.3, edge]]
      for (let i = 0; i <= 12; i++) {
        const a = quarter * i / 12
        corner.push([crossing + direction * (7 - 2.7 * Math.sin(a)), edge + side * 2.7 * (1 - Math.cos(a))])
      }
      pave(corner)
    }
  }

  // The first edge of each 48 cm stripe, not its centre, is the stopping boundary.
  for (const [s, d, angle] of bars) {
    const stripe = new T.PlaneGeometry(3.23, 0.48).rotateX(-quarter).translate(0, 0, -0.24)
    put(stripe.rotateY(-angle), white, s, d, 0.009)
    const cos = Math.cos(angle), sin = Math.sin(angle)
    sign(s + 0.55 * cos - 2.9 * sin, d + 0.55 * sin + 2.9 * cos, angle, stop)
  }

  pave(bays)
  for (let s = 83.5; s < 112; s += 3) curb(s, 5.65, 2.976, 0.21)
  sign(82, 6, 0, parking)
  pave(lot)
  sign(157, 5.4, 0, parking)
  curb(174.5, 40, 57, 0.22)
  curb(152.5, 7, 13, 0.22)
  curb(186, 7, 34, 0.22)
  for (const s of [146, 203]) curb(s, 23.5, 0.22, 33)

  for (const [i, space] of spaces.entries()) {
    const { s, d, width, length } = space
    const previous = spaces[i - 1]
    const parallel = d === 4
    const along = parallel ? length : width
    const across = parallel ? width : length
    if (previous?.d !== d || s - previous.s > along + 0.01) line(s - along / 2, d, 0.12, across)
    line(s + along / 2, d, 0.12, across)
    if (d === 23.5) continue
    const outer = d === 11 ? -1 : 1
    line(s, d + outer * across / 2, along, 0.12)
    if (parallel) {
      line(s, d - across / 2, along, 0.12)
    } else {
      curb(s, d + outer * 2.65, 1.8, 0.2)
    }
  }

  for (const s of [149, 174, 199]) {
    const d = 39.6
    put(new T.CylinderGeometry(0.25, 0.32, 0.75, 12), concrete, s, d, 0.375)
    put(new T.CylinderGeometry(0.07, 0.105, 6.7, 10), metal, s, d, 3.35)
    put(new T.BoxGeometry(1.8, 0.1, 0.1), metal, s, d - 0.88, 6.65)
    put(new T.BoxGeometry(0.86, 0.18, 0.42), metal, s, d - 1.92, 6.6)
    put(new T.BoxGeometry(0.74, 0.05, 0.34), white, s, d - 1.92, 6.5)
  }
}
