// Keep the renderer and collision checks on the same interpolation and visibility window.
function sample(poses, time) {
  const first = poses[0]
  if (time < first[0] - 0.05 || time > poses.at(-1)[0]) return null
  const i = poses.findIndex(p => p[0] >= time)
  if (i === 0) return first
  const a = poses[i - 1], b = poses[i]
  const t = (time - a[0]) / (b[0] - a[0])
  const at = k => a[k] + t * (b[k] - a[k])
  return [time, at(1), at(2), at(3), at(4)]
}

export function vehiclePose(meta, index, time, follower) {
  const poses = meta.cars[index]
  const first = poses[0]
  const moving = poses.some(p => Math.hypot(p[1] - first[1], p[2] - first[2]) > 5)
  if (!moving) return first
  return sample(poses, follower?.index === index ? follower.time : time)
}

export function recordedActors(meta, time, follower) {
  const [right, , back] = meta.worldToLocal
  const actors = []
  for (const { id, type, index, poses, length, width } of meta.annotations) {
    // Background vehicles have no independent mesh. Anchor them to their first box.
    let pose
    if (index !== undefined) pose = vehiclePose(meta, index, time, follower)
    else if (type === 'vehicle') pose = poses[0]
    else pose = sample(poses, time)
    if (!pose) continue
    const [, east, north, , angle] = pose
    const x = right[0] * east + right[1] * north
    const z = back[0] * east + back[1] * north
    // The first column of the source rotation is the longitudinal axis.
    const c = Math.cos(angle), s = Math.sin(angle)
    const yaw = Math.atan2(right[0] * c + right[1] * s, -back[0] * c - back[1] * s)
    actors.push({ id, type, x, z, yaw, length, width })
  }
  // Optional reviewed footprints are already in the simulator's local frame.
  if (meta.estimatedPosts) actors.push(...meta.estimatedPosts)
  return actors
}
