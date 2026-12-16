"""Extract rigid vehicles and collision boxes from the verified StreetWorld scenes."""
import io
import json
from pathlib import Path
import zipfile

import numpy as np

SCENES = json.loads((Path(__file__).resolve().parents[1] / 'src/scenes.json').read_text())


def _objects(archive):
    scene = json.loads(archive['scene'].tobytes())
    count = SCENES.get(scene['scene_name'], {}).get('vehicles')
    if scene['dataset'] != 'nuscenes' or archive['format_version'].item() != 1 or count is None:
        raise ValueError('Unverified StreetWorld tensor layout')

    boxes = json.loads(archive['bounding_box'].tobytes())
    offsets = json.loads(archive['object_offset'].tobytes())
    # The offset IDs identify the separate object models. Other boxes
    # belong to the background. Rigid vehicles precede pedestrians and cyclists.
    ids = [key for key in boxes if key in offsets and boxes[key]['type'] == 'vehicle']
    if len(ids) != count or ids != list(offsets)[:count]:
        raise ValueError('Unexpected vehicle order in StreetWorld archive')
    for key, corrections in offsets.items():
        if not np.all(np.array(list(corrections.values())) == np.eye(4)):
            raise ValueError(f'Unexpected pose corrections for {key}')
    return boxes, ids


def _track(box):
    poses = box['local2world']
    times = sorted(poses, key=int)
    transforms = np.array([poses[t] for t in times]).reshape(-1, 4, 4)
    # All rotations in these scenes are about world Z.
    yaw = np.unwrap(np.arctan2(transforms[:, 1, 0], transforms[:, 0, 0]))
    seconds = np.array(times, dtype=np.int64) / 1e6
    return np.column_stack((seconds, transforms[:, :3, 3], yaw))


def annotations(archive, origin):
    """Keep one box per source ID, referencing rendered cars by their model index."""
    boxes, ids = _objects(archive)
    result = []
    for key, box in boxes.items():
        length, width, _ = box['size']
        actor = dict(id=key, type=box['type'], length=length, width=width)
        if key in ids:
            actor['index'] = ids.index(key)
        else:
            track = _track(box)
            track[:, 1:4] -= origin
            actor['poses'] = track.round(6).tolist()
        result.append(actor)
    return result


def vehicles(archive):
    """Yield local XYZ/DC/logit/log-scale/WXYZ and [seconds, world XYZ, yaw] tracks."""
    boxes, ids = _objects(archive)

    with zipfile.ZipFile(io.BytesIO(archive['objects'].tobytes())) as objects:
        if objects.read('object/byteorder') != b'little':
            raise ValueError('Unexpected StreetWorld tensor byte order')
        for index, key in enumerate(ids):
            # Each rigid state has 28 contiguous float32 storages including
            # optimizer data. Read only the required buffers, never data.pkl.
            def tensor(slot, width):
                raw = objects.read(f'object/data/{28 * index + slot}')
                return np.frombuffer(raw, dtype='<f4').reshape(-1, width)

            xyz = tensor(0, 3)
            dc = tensor(1, 9)[:, :3]  # constant RGB term, excluding temporal harmonics
            rotation = tensor(4, 4)
            rotation = rotation / np.linalg.norm(rotation, axis=1, keepdims=True)
            points = np.column_stack((xyz, dc, tensor(5, 1), tensor(3, 3), rotation))
            yield points, _track(boxes[key]).tolist()
