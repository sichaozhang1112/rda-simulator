import { Group, MathUtils, PerspectiveCamera, Vector3 } from 'three'

const aspect = 16 / 9
// Display order. Metres right, up, forward from car centre, then yaw, down-tilt and horizontal FOV in degrees.
const mounts = [
  [-0.88, 1.35,  0.85, -55, 5, 70],
  [    0, 1.52,  1.15,   0, 6, 70],
  [ 0.88, 1.35,  0.85,  55, 5, 70],
  [-0.88, 1.40, -1.05,-110, 5, 70],
  [    0, 1.36, -1.95, 180, 7, 110],
  [ 0.88, 1.40, -1.05, 110, 5, 70],
]

export function createRig() {
  const rig = new Group()
  for (const [right, height, forward, yaw, pitch, fov] of mounts) {
    const vertical = 2 * Math.atan(Math.tan(MathUtils.degToRad(fov / 2)) / aspect)
    const camera = new PerspectiveCamera(MathUtils.radToDeg(vertical), aspect, 0.18, 540)
    camera.position.set(right, height, -forward)
    camera.rotation.set(-MathUtils.degToRad(pitch), -MathUtils.degToRad(yaw), 0, 'YXZ')
    rig.add(camera)
  }
  return rig
}

export function poseRig(rig, car) {
  rig.position.set(car.x, 0, car.z)
  rig.rotation.y = -car.yaw
  rig.updateMatrixWorld(true)
}

// Normalized image coordinates, measured from the top left of one lens.
export function groundPoint(camera, u, v) {
  const origin = new Vector3().setFromMatrixPosition(camera.matrixWorld)
  const ray = new Vector3(2 * u - 1, 1 - 2 * v, 0).unproject(camera).sub(origin)
  if (ray.y >= -1e-8) return null
  const point = origin.addScaledVector(ray, -origin.y / ray.y)
  return [point.x, point.z]
}
