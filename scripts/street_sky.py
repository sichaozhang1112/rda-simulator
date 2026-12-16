"""Reproject the verified StreetWorld sky into the local Three.js frame."""
import io
import json
import zipfile

import numpy as np
from PIL import Image


def sky(archive, folder):
    # Only the raw RGB storage. Never deserialize the training checkpoint.
    with zipfile.ZipFile(io.BytesIO(archive['skymap'].tobytes())) as z:
        raw = z.getinfo('skymap/data/0')
        if raw.file_size != 6 * 1024 * 1024 * 3 * 4 or z.read('skymap/byteorder') != b'little':
            raise ValueError('Unexpected StreetWorld sky storage')
        faces = np.frombuffer(z.read(raw), '<f4').reshape(6, 1024, 1024, 3)

    basis = np.array(json.loads((folder / 'rig.json').read_text())['worldToLocal'], dtype=np.float32)
    height, width = 2048, 4096
    rgb = np.empty((height, width, 3), dtype=np.uint8)
    # Inverse of Three.js equirectUv, with the north pole at the top of the JPEG.
    lon = ((np.arange(width, dtype=np.float32) + 0.5) / width - 0.5) * (2 * np.pi)
    horizon = np.stack([np.cos(lon), np.zeros_like(lon), np.sin(lon)], axis=1) @ basis
    for row in range(0, height, 64):
        lat = (0.5 - (row + np.arange(64, dtype=np.float32) + 0.5) / height) * np.pi
        rays = np.cos(lat)[:, None, None] * horizon + np.sin(lat)[:, None, None] * basis[1]
        x, y, z = rays.transpose(2, 0, 1)

        # st-renderer SkyCubeMap uses nvdiffrast's OpenGL face order +X,-X,+Y,-Y,+Z,-Z.
        axis = np.abs(rays).argmax(axis=2)
        major = np.where(axis == 0, x, np.where(axis == 1, y, z))
        face = 2 * axis + (major < 0)
        u = np.where(axis == 0, z, x) * np.where((face == 0) | (face == 5), -1, 1)
        v = np.where(axis == 1, z, y) * np.where(face == 2, 1, -1)
        u = np.clip((u / np.abs(major) + 1) * 512 - 0.5, 0, 1023)
        v = np.clip((v / np.abs(major) + 1) * 512 - 0.5, 0, 1023)
        i, j = u.astype(int), v.astype(int)
        right, bottom = np.minimum(i + 1, 1023), np.minimum(j + 1, 1023)
        a, b = (u - i)[..., None], (v - j)[..., None]
        upper = (1 - a) * faces[face, j, i] + a * faces[face, j, right]
        lower = (1 - a) * faces[face, bottom, i] + a * faces[face, bottom, right]
        rgb[row:row + 64] = 255 * np.clip((1 - b) * upper + b * lower, 0, 1)
    Image.fromarray(rgb).save(folder / 'sky.jpg', quality=95, subsampling=0)
