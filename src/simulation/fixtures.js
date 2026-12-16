import { road } from './sim.js'

// The mesh and collision detector share these metre-scale footprints.
export const fixtures = []
function place(kind, s, d, length, width, height) {
  const lane = road(s)
  const yaw = lane.yaw
  const x = lane.x + d * Math.cos(yaw)
  const z = lane.z + d * Math.sin(yaw)
  fixtures.push({ id: `${kind}-${s}-${d}`, type: 'obstacle', x, z, yaw, length, width, kind, height })
}

for (const [s, d] of [[73, 2.95], [75, 2.95], [157, 3.15], [171, 3.15], [159.35, 7.35], [168.65, 7.35]]) {
  place('bollard', s, d, 0.24, 0.24, 0.94)
}
place('wall', 30, 3.25, 8, 0.38, 0.88)
for (const s of [146.4, 202.6]) {
  for (const d of [17.25, 29.75]) place('wall', s, d, 0.36, 6.2, 0.88)
}
