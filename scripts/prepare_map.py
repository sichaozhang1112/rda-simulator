"""Project selected StreetWorld map layers into the same frame as the calibrated cameras."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from vectorized_map_pb2 import RoadArea, VectorizedMap
from street_objects import SCENES

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != '22b16c6f54f06a7e65fb9e2f590aa2077f53d63b7ff5fb2519ab4d6e43dc76c3':
    raise ValueError('Expected the StreetWorld nuScenes map_cache.npz archive')
cache = np.load(source, allow_pickle=False)
manifest = json.loads(cache['manifest'].tobytes())


def convert(source, scene_id):
    scene = np.load(source, allow_pickle=False)
    name = json.loads(scene['scene'].tobytes())['map_id']
    folder = Path(__file__).resolve().parents[1] / 'public' / 'streetworld' / scene_id
    meta = json.loads((folder / 'rig.json').read_text())
    basis = np.array(meta['worldToLocal'])[[0, 2], :2]
    origin = np.array(json.loads(scene['ego_pose'].tobytes())['0'])[:2, 3]
    data = VectorizedMap.FromString(cache[manifest[name]].tobytes())
    shift = np.array([data.shifted_origin.x, data.shifted_origin.y]) - origin
    layers = {k: [] for k in ['roads', 'holes', 'lanes', 'walkways', 'crosswalks']}

    def add(layer, line):
        xy = np.column_stack((line.dx_mm, line.dy_mm)).cumsum(axis=0) / 1000 + shift
        p = xy @ basis.T
        if len(p) and (p.max(axis=0) >= [-100, -140]).all() and (p.min(axis=0) <= [100, 60]).all():
            layers[layer].append(p.round(2).tolist())

    for obj in data.elements:
        if obj.HasField('road_area'):
            # This release wraps each RoadArea polygon in one extra protobuf field.
            area = RoadArea.FromString(obj.road_area.exterior_polygon.SerializeToString())
            add('roads', area.exterior_polygon)
            for hole in area.interior_holes:
                add('holes', hole)
        elif obj.HasField('road_lane'):
            add('lanes', obj.road_lane.center)
        elif obj.HasField('ped_walkway'):
            add('walkways', obj.ped_walkway.polygon)
        elif obj.HasField('ped_crosswalk'):
            add('crosswalks', obj.ped_crosswalk.polygon)
    print(name, {k: len(v) for k, v in layers.items()})
    (folder / 'map.json').write_text(json.dumps(layers, separators=(',', ':')))


for filename in sys.argv[2:]:
    archive = np.load(filename, allow_pickle=False)
    scene_id = json.loads(archive['scene'].tobytes())['scene_name']
    if scene_id not in SCENES:
        raise ValueError('Unsupported StreetWorld scene')
    convert(filename, scene_id)
