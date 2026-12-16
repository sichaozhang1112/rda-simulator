import { road } from './sim.js'
import { spaces } from '../scene/parking.js'

function place(s, d, model, yaw) {
  const lane = road(s)
  return {
    x: lane.x + Math.cos(lane.yaw) * d,
    z: lane.z + Math.sin(lane.yaw) * d,
    yaw: yaw ?? lane.yaw + Math.PI,
    model,
  }
}

const occupied = [2, 5, 7, 11, 12, 16, 19, 21, 23, 27, 30, 34, 38, 39, 43]
export const parked = [
  place(-13, -7.5, 0), place(33, -7.5, 1),
  ...occupied.map((index, i) => {
    const { s, d, yaw } = spaces[index]
    return place(s, d, [2, 1, 3, 0, 4][i % 5], yaw + (i % 3 === 1 ? Math.PI : 0))
  }),
]

export const emptySpaces = spaces.filter((_, i) => !occupied.includes(i))
