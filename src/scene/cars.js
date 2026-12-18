import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { parked } from '../simulation/layout.js'

const names = ['red-sedan-car', 'blue-pickup-truck', 'white-suv', 'gray-station-wagon', 'green-electric-hatchback']

function place(car, { x, z, yaw }) {
  car.position.set(x, 0, z)
  // GLB fronts face +Z. The simulator measures yaw clockwise from -Z.
  car.rotation.y = Math.PI - yaw
  car.updateMatrixWorld(true)
}

export async function addCars(scene, traffic) {
  const loader = new GLTFLoader()
  const models = await Promise.all(names.map(name => loader.loadAsync(`${import.meta.env.BASE_URL}cars/${name}.glb`)))

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  ctx.filter = 'blur(7px)'
  ctx.fillRect(22, 18, 84, 92)
  const shade = new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, opacity: 0.68, depthWrite: false,
  })

  const templates = models.map(({ scene }) => {
    const car = scene.children[0]
    car.receiveShadow = true
    const { max } = car.geometry.boundingBox
    const shadow = new Mesh(new PlaneGeometry(max.x * 2.8, max.z * 2.5), shade)
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.025
    car.add(shadow)
    return car
  })

  for (const pose of parked) {
    const car = templates[pose.model].clone()
    car.castShadow = true
    place(car, pose)
    scene.add(car)
  }

  // Moving cars use only contact shadows so they cannot leave a shadow on the baked map.
  const moving = traffic.map(pose => {
    const car = templates[pose.model].clone()
    place(car, pose)
    scene.add(car)
    return car
  })
  return function updateCars(poses = traffic) {
    moving.forEach((car, i) => place(car, poses[i]))
  }
}
