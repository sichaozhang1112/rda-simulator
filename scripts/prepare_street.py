"""Convert the two verified StreetWorld archives to local .splat assets."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from street_objects import annotations, vehicles
from street_sky import sky
from structures import structures

SCENES = {
    '4b786ea0cce864f7c032737cc7fb0dc066a5e8607165cad357a48ee034ff5305': '0329',
    'c9396167f3aeb1c1cbe2c630a5c50d4c57d8b1fa83ce6c98e577855de595bcfc': '0131',
}


def write_splat(path, points):
    # Standard 32-byte .splat rows. Keep the constant SH colour and ellipsoid covariance.
    buf = np.empty((len(points), 32), np.uint8)
    floats = buf[:, :24].view('<f4')
    floats[:, :3] = points[:, :3]
    floats[:, 3:] = np.exp(points[:, 7:10])
    buf[:, 24:27] = np.clip(255 * (0.5 + 0.28209479 * points[:, 3:6]), 0, 255).round()
    buf[:, 27] = (255 / (1 + np.exp(-points[:, 6]))).round()
    q = points[:, 10:14]
    buf[:, 28:] = np.clip(128 + 128 * q / np.linalg.norm(q, axis=1, keepdims=True), 0, 255).round()
    buf.tofile(path)


def convert(source):
    scene = SCENES.get(hashlib.sha256(source.read_bytes()).hexdigest())
    if not scene:
        raise ValueError('Expected a verified StreetWorld 0329 or 0131 archive')
    archive = np.load(source, allow_pickle=False)
    out = Path(__file__).resolve().parents[1] / 'public' / 'streetworld' / scene
    out.mkdir(parents=True, exist_ok=True)
    poses = json.loads(archive['ego_pose'].tobytes())
    samples = np.array([poses[key] for key in sorted(poses, key=int)])
    origin = samples[0, :3, 3]
    forward = samples[0, :3, 0].copy()
    forward[2] = 0
    forward /= np.linalg.norm(forward)
    up = np.array([0, 0, 1])
    basis = np.stack([np.cross(forward, up), up, -forward])
    track = (samples[:, :3, 3] - origin) @ basis.T
    metadata = {
        'sceneId': scene,
        'camera': json.loads(archive['camera'].tobytes()),
        'worldToLocal': basis.tolist(),
        'egoRotation': samples[0, :3, :3].tolist(),
        'track': track[::6, [0, 2]].round(4).tolist(),
        'annotations': annotations(archive, origin),
        'cars': [],
    }
    posts = out / 'estimated-posts.json'
    if posts.is_file():
        metadata['estimatedPosts'] = json.loads(posts.read_text())
    # Recenter in float64 before quantizing coordinates for the GPU.
    data = archive['background'].tobytes().split(b'end_header\n', 1)[1]
    raw = np.frombuffer(data, dtype='<f4').reshape(-1, 63)
    keep = (np.linalg.norm(raw[:, :3] - origin, axis=1) < 400) & (raw[:, 54] > -5.4)
    points = raw[keep][:, [0, 1, 2, 6, 7, 8, 54, 55, 56, 57, 58, 59, 60, 61]]
    points[:, :3] -= origin
    write_splat(out / 'background.splat', points)
    print(scene, len(points), 'background Gaussians')
    for i, (model, samples) in enumerate(vehicles(archive)):
        write_splat(out / f'{i}.splat', model)
        poses = np.array(samples)
        poses[:, 1:4] -= origin
        metadata['cars'].append(poses.round(6).tolist())
    (out / 'rig.json').write_text(json.dumps(metadata))
    sky(archive, out)
    structures(archive, out)


for name in sys.argv[1:]:
    convert(Path(name))
