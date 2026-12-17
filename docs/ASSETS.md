# Asset preparation and attribution

## Optional recorded scenes

The input archives are from [StreetWorld Benchmark](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark) by [Lvchang Fu and collaborators](https://zju3dv.github.io/StreetWorld/). Reconstruction and packaging © 2026 StreetWorld contributors. The original [nuScenes](https://www.nuscenes.org/) dataset and maps are by nuTonomy / Motional. StreetWorld is independent of Motional.

The reconstructed scenes and map cache use [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) subject to the [nuScenes Dataset Terms of Use](https://www.nuscenes.org/terms-of-use). See [the publisher's license and attribution notice](STREETWORLD-LICENSE.txt). These data terms apply to the optional assets. The conversion workflow is intended for local noncommercial evaluation. Keep the raw archives, converted files, exported scene data, personal records and builds containing these assets local.

| [Published file directory](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/tree/main/nuscenes) | Bytes | Local conversion |
| --- | ---: | --- |
| nuscenes/0069.npz | 575405350 | Boston Seaport bus stop turn |
| nuscenes/0131.npz | 604637410 | Singapore one-north |
| nuscenes/0171.npz | 504420967 | Boston Seaport truck parking |
| nuscenes/0254.npz | 474493813 | Boston warehouse skybridge |
| nuscenes/0329.npz | 244153226 | Boston Seaport |
| nuscenes/0412.npz | 556185534 | Singapore Holland Village bend |
| nuscenes/0430.npz | 506486929 | Singapore Queenstown |
| nuscenes/0523.npz | 510678246 | Boston Seaport roundabout |
| nuscenes/0648.npz | 386003195 | Boston Seaport wet intersection |
| nuscenes/1092.npz | 534779691 | Singapore Holland Village at night |
| nuscenes/map_cache.npz | 6791649 | Shared map data |

See the [download commands](../README.md#optional-real-scene-downloads) for the exact inputs. The repository includes conversion code, attribution and the two README screenshots. The scene assets must be prepared locally. If your use is permitted, download the selected scene archives and map cache from the published directory into a folder outside this repository. The conversion writes to the ignored `public/streetworld/` directory. Use Python with NumPy and Pillow. Map preparation also uses protobuf, protoc and the [trajdata map schema](https://raw.githubusercontent.com/NVlabs/trajdata/a2a54e54ba0eacf46185d15a013f02d2a9d15d19/src/trajdata/proto/vectorized_map.proto). Set the DATA environment variable to the folder containing the archives and schema. The example below installs two scenes. Use any IDs in the table and pass the same archives to both Python scripts. The commands below assume a matching Python protobuf runtime and compiler, tested with 3.20.3.

```sh
python3 scripts/prepare_street.py "$DATA/0131.npz" "$DATA/0329.npz"
protoc -I "$DATA" --python_out="$DATA" "$DATA/vectorized_map.proto"
PYTHONPATH="$DATA" python3 scripts/prepare_map.py "$DATA/map_cache.npz" "$DATA/0131.npz" "$DATA/0329.npz"
```

The optional local `estimated-posts.json` file contains individually reviewed obstacle footprints for a scene. The public checkout omits these estimates. Without them static structures on the recorded map are for context only.

The converters check SHA-256 against published file hashes. NumPy loading disables pickle. The verified checkpoint layouts are read as ZIP entries containing raw numeric buffers. No training code or object deserialization is needed. The implementation references the [ST Renderer](https://github.com/lllcccfff/st-renderer) coordinate and storage conventions.

Local changes include removing distant or low-opacity background points, translating to a local origin, converting to 32-byte Gaussian records, retaining constant color in place of higher harmonics, resampling the sky, extracting rigid vehicle tracks and annotation boxes, and projecting maps and estimated structures. The road area polygons in this map archive have one additional nested field compared to the linked schema. Each polyline starts its own cumulative millimetre deltas. Positions use the shifted map origin and the same initial vehicle basis as the cameras.

## README screenshots

The [Singapore one-north image](images/singapore-0131.jpg) uses scene 0131 and the [Boston Seaport image](images/boston-0329.jpg) uses scene 0329 from the [StreetWorld Benchmark release](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/tree/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes).

Original recordings and maps by [nuScenes](https://www.nuscenes.org/), nuTonomy / Motional. Gaussian reconstruction and packaging © 2026 [StreetWorld contributors](https://zju3dv.github.io/StreetWorld/). RDA converted the reconstructions as described above, rendered six synchronized camera views from simulated vehicle poses and added its camera labels, steering wheel, pedal and gear indicators, and navigation buttons. Both images are unretouched Chrome captures from local test drives. Blur and reconstruction artifacts remain visible.

These two image adaptations are shared for noncommercial demonstration under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), subject to the [nuScenes Dataset Terms of Use](https://www.nuscenes.org/terms-of-use). Retain the [attribution, license and warranty disclaimer](STREETWORLD-LICENSE.txt) and identify further changes. No affiliation with or endorsement by the source providers is implied.

## Simulated road

The five vehicle meshes are listed in [vehicle sources](VEHICLES.md). They use simplified geometry with fixed wheels and lights. The following Poly Haven assets are [CC0](https://polyhaven.com/license).

- [Asphalt 02](https://polyhaven.com/a/asphalt_02) for the road. Tire wear and lane lines are drawn in the local texture.
- [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock), [Grass Path 2](https://polyhaven.com/a/grass_path_2) and [Gravel](https://polyhaven.com/a/gravel) for terrain and shoulders, resized or converted to WebP.
- [Kloofendal 48d Partly Cloudy Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, converted from HDR to WebP.

The road, houses, fixtures, vegetation, signs and parking geometry are generated locally. [Three.js](https://threejs.org/) provides WebGL rendering. [Spark](https://sparkjs.dev/) draws the recorded Gaussian scenes.
