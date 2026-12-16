import json

import numpy as np
from PIL import Image, ImageFilter


def structures(archive, folder):
    """Project dense upright surfaces into the replay map. These are estimates only."""
    meta = json.loads((folder / 'rig.json').read_text())
    origin = np.array(json.loads(archive['ego_pose'].tobytes())['0'])[:3, 3]
    data = archive['background'].tobytes().split(b'end_header\n', 1)[1]
    raw = np.frombuffer(data, dtype='<f4').reshape(-1, 63)
    # Z is up in nuScenes. Use the nominal ego ground plane, rejecting faded splats,
    # pavement and foliage above vehicle height before looking for vertical support.
    height = raw[:, 2] - origin[2]
    keep = (height >= 0.35) & (height < 2.8) & (raw[:, 54] > -1)
    xyz = raw[keep, :3] - origin
    x, y, z = (xyz @ np.array(meta['worldToLocal']).T).T
    col = np.floor((x + 100) * 10).astype(int)
    row = np.floor((z + 140) * 10).astype(int)
    valid = (col >= 0) & (col < 2000) & (row >= 0) & (row < 2000)

    # Parked vehicles baked into the background have their own collision footprints.
    for actor in meta['annotations']:
        if actor['type'] != 'vehicle' or 'index' in actor:
            continue
        _, u, v, _, yaw = actor['poses'][0]
        dx, dy = xyz[:, 0] - u, xyz[:, 1] - v
        c, s = np.cos(yaw), np.sin(yaw)
        inside = np.abs(dx * c + dy * s) < actor['length'] / 2 + 0.3
        inside &= np.abs(dy * c - dx * s) < actor['width'] / 2 + 0.3
        valid &= ~inside

    # Count independent height bands in a 50 cm neighbourhood. A horizontal
    # surface can have thousands of splats at one height and still fail this test.
    pixels = row[valid] * 2000 + col[valid]
    bands = np.searchsorted([0.75, 1.25, 1.75, 2.25], y[valid])
    support = np.zeros((2000, 2000), dtype=np.uint8)
    density = np.zeros_like(support, dtype=np.uint16)
    for layer in range(5):
        counts = np.bincount(pixels[bands == layer], minlength=support.size).reshape(support.shape)
        hits = Image.fromarray((np.minimum(counts, 8) * 30).astype(np.uint8))
        near = np.asarray(hits.filter(ImageFilter.BoxBlur(2)))
        support += near > 0
        density += near

    upright = (support >= 3) & (density >= 8)
    alpha = np.where(upright, np.minimum(225, 32 * support + np.minimum(density, 90)), 0)
    mask = Image.fromarray(alpha.astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    overlay = Image.new('RGBA', mask.size, '#9cafbe')
    overlay.putalpha(mask)
    overlay.save(folder / 'structures.png')
