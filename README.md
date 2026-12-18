# rda-simulator

A six-camera driving simulator. Drive with the keyboard in **Manual**, or click a target or sketch a route in **Auto**. Planning, vehicle control and replay run in the browser. There is no real vehicle connection or remote inference.

[Drive on GitHub Pages](https://sichaozhang1112.github.io/rda-simulator/) in a WebGL 2 browser. Try **Free drive** or **Stop test** on the simulated road. Real scenes require a local installation.

## Reconstructed street views

These screenshots show the simulator running with optional [StreetWorld scenes](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark). [Download and convert the scene data](#optional-real-scene-downloads) before selecting **Real scenes**.

**Singapore · one-north (0131)** — Turning left from the parking exit. The steering wheel and pedals show the applied inputs.

![Singapore one-north, six synchronized camera views during a left turn with Drive selected](docs/images/singapore-0131.jpg)

**Boston · Seaport (0329)** — Passing parked trucks on an industrial street. The rear camera shows a following car.

![Boston Seaport, six synchronized camera views with trucks beside the road and a car behind](docs/images/boston-0329.jpg)

Both screenshots are shared under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) and the [nuScenes Dataset Terms of Use](https://www.nuscenes.org/terms-of-use). RDA rendered six views from simulated vehicle poses using StreetWorld reconstructions of [nuScenes](https://www.nuscenes.org/) recordings by nuTonomy / Motional and added camera labels, controls and navigation. See [image credits and modifications](docs/ASSETS.md#readme-screenshots).

## Quick start

Use Node.js 24, npm and a WebGL 2 browser such as Chrome. From a fresh checkout run

```sh
npm ci
npm run dev
```

Open [Drive](http://127.0.0.1:5175/) on the same computer. The server listens on loopback only. Select **Simulated road**, then choose **Free drive** (default) or **Stop test**. Both use the included synthetic assets. Click **Start drive**, press **D** and use the arrow keys.

**Real scenes** appears only when local StreetWorld assets are installed. The repository includes the two example screenshots above. Recordings, converted scenes, annotations, maps and personal driving logs stay local. Follow the [download and setup instructions](#optional-real-scene-downloads) to install the scenes. Restart Vite after installing a scene. On a machine with the assets already prepared, start the server with `npm run dev` and choose the scene in the Drive tab.

## Controls

Select a scene, set the manual **Control delay** and click **Start drive**. Every drive starts stationary in **P** in **Manual**. Switch between **Manual** and **Auto** above the cameras at any time. A switch clears pending controls. The driving keys below apply in Manual. Esc and Backspace work in both modes.

| Key | Action |
| --- | --- |
| D / R / P | Select Drive / Reverse / Park. Release the key to keep the selected gear. |
| Left / Right | Turn the steering wheel. Release to recenter. |
| Up | Press the accelerator in the selected direction. |
| Down | Apply the brake. Braking takes priority over propulsion. |
| Esc | End the drive and open the result. |
| Backspace | Save a nonempty drive and return to settings. |

Stop before shifting. A request to change gear while moving is rejected at delivery and will never execute later. The wheel, pedal travel, percentages and highlighted gear reflect the simulated controls after delay. Positive wheel angles turn right. The marker completes a full turn every 360 degrees. Losing window focus releases held keys and cancels undelivered input.

The top row shows Front Left, Front, Front Right. The lower row shows Rear Left, Rear, Rear Right. Rear views use camera orientation without mirror reversal.

### Auto guidance

Select **Auto**. The brush replaces the steering wheel and pedals. Click the road for a point, or drag from near the car toward the destination within any one view. Release to replace the current instruction. Cyan marks the request and lime shows the latest planned path. A line is a soft reference. Its last point is the goal. Mark the ground, since the brush intersects each calibrated camera ray with a level plane. Sky, paths spanning multiple tiles and points beyond 128 m are rejected.

- **Drive** passes the goal at speed when clear. Send another instruction to continue. With no follow-up, the planner allows about another 16 m forward or 6 m in reverse, then brakes and selects P.
- **Park** aims to stop the car's center at the goal and select P. Either instruction can trigger reversing or a change of direction. Shifts take place at rest.
- **Stop** cancels the plan, brakes and selects P. Losing focus in Auto also cancels guidance. A blocked planner can wait and retry, or you can draw a new route.

Skydive can operate the same visible controls. A local browser integration can also call `window.rda.guide({camera: 1, mode: 'park', points: [[0.5, 0.8]]})` after selecting Auto. Cameras are numbered 0–5 in display order. Each pair is a fraction of the selected tile's width and height from its top left. Send multiple pairs for a stroke, or call `window.rda.stop()`. The local planner acts immediately, independently of manual key delay.

### Perception and planning limits

The simulator approximates ideal perception with an additional semantic pass for each calibrated camera. Scene boxes and synthetic road markings generate image keypoints with field-of-view and coarse depth masking out to 45 m. Visible boxes include inferred corners outside the image. The perception layer back-projects the keypoints, merges duplicate detections, estimates velocities from successive observations and briefly tracks objects through blind spots. StreetWorld road edges and possible transverse stop markings come from contrast in the rendered images. The planner has no input from the Replay map, recorded ego route or future traffic tracks.

Object detection relies on scene annotations. StreetWorld markings can be missed or misclassified, especially at night. Occlusion, unannotated structures, uneven ground and missing geometry limit coverage. At 10 Hz the planner tests short bicycle-model trajectories against the observed road edges, solid dividers, stop lines and predicted moving footprints. It limits speed on bends, stops at detected stop bars and yields to crossing traffic. Search extends up to 21.6 m and motion prediction up to four seconds. It cannot guarantee clearance or interpret every traffic rule or traffic light.

## When a drive ends

**Main menu** ends the drive and returns to scene selection. **Replay** ends the drive and opens its top-down route. **Esc** ends it on the results screen and **Backspace** returns to the menu. A manual exit records an ended run without awarding a pass. **P** parks the vehicle and leaves the simulation running.

- **Real scenes** allow free driving throughout the 200 × 200 m local map. Only moving the vehicle center outside the map ends the drive automatically. Contacts are logged without stopping the drive. The recorded traffic lasts about 19 seconds. The simulation continues afterward.
  - [Boston 0069](http://127.0.0.1:5175/?scene=0069) opens at a junction with a left turn by a bus stop.
  - [Singapore 0131](http://127.0.0.1:5175/?scene=0131) starts at a parking exit. Look behind to see the rows of parked vehicles.
  - [Boston 0171](http://127.0.0.1:5175/?scene=0171) runs between parked trucks in a loading area.
  - [Boston 0254](http://127.0.0.1:5175/?scene=0254) follows a straight warehouse road under a skybridge.
  - [Boston 0329](http://127.0.0.1:5175/?scene=0329) starts on a construction-area street.
  - [Singapore 0412](http://127.0.0.1:5175/?scene=0412) follows a residential street into a right bend.
  - [Singapore 0430](http://127.0.0.1:5175/?scene=0430) follows a residential road in Queenstown.
  - [Boston 0523](http://127.0.0.1:5175/?scene=0523) approaches a Seaport roundabout with construction barriers.
  - [Boston 0648](http://127.0.0.1:5175/?scene=0648) features a signalized intersection on wet pavement.
  - [Singapore 1092](http://127.0.0.1:5175/?scene=1092) shows a night drive with headlight reflections and dark side views.
- **Simulated road → Free drive** has a right bend, four curbside spaces, a four-way stop and a 41-space parking lot on the right past the intersection. Turn onto the cross street or continue to the lot. There is no time limit. To pass, stop entirely within a free space and hold the brake for one second. A collision or leaving the modeled driving area fails the drive. The boundaries approximate curves and entrances.
- **Simulated road → Stop test** uses the same synthetic road. Stop with the nearest front bumper corner more than zero and at most 4 m before the first white line at 120 m. Hold the brake at rest for a full second before the 90-second deadline. Reaching the deadline, moving the vehicle center to or beyond either lane edge (1.8 m from center), touching or crossing the line, or colliding with a modeled object fails the test.

### Boundary warning

The warning above the cameras uses the vehicle center and clears automatically when you move away. It gives no steering or braking assistance.

- **Real scenes** show the remaining distance within 1.5 m of the map edge. From the starting pose, the map extends 100 m to each side, 140 m ahead and 60 m behind. In **Replay**, zoom out to see the orange perimeter. The dashed teal line shows the original recording for reference. Leaving that path, crossing a curb or entering a parking area does not trigger a warning.
- **Free drive** warns within 1.5 m of the outer edge of the connected driving area, measured in road coordinates. Open connections between the street, parking spaces and lot are part of that area.
- **Stop test** warns within 0.6 m of a lane edge. The stop line is a scoring target and does not trigger the warning.

### Prompt for a Skydive guidance test

> Open http://127.0.0.1:5175/ and select Simulated road. Choose Stop test, click Start drive and switch to Auto. Use only the visible cameras and brush controls. Click or draw Drive targets along the right lane through the bend. Update the target before the car runs out of guidance. Choose Park and mark the road just before the first white stop line. Let the car hold the brake and report the result. Do not use source code, developer tools, logs, replay or scripted input to drive.

The automated checks exercise the simulator and planner. They do not measure Skydive's ability to select targets.

## Inspect a drive

Replay follows the driving mode at each sample. Manual samples and older recordings retain the route map. Auto samples show an ego-centered **Camera BEV** with the car facing up, observed objects and boundaries, target, reference stroke, planned path, planner status, target speed and actual controls. Scrubbing across a mode switch changes views. The export stores the Auto view in each corresponding frame's `autonomy` field, including the guidance and observations used at that time.

The **Replay** tab opens the most recent nonempty drive in this browser profile and origin. The **Replay** button during a drive opens that drive directly. If no control took effect and no contact occurred, the result explains that the run is empty. Any previous replay stays available from the tab. Play, pause, drag the time slider, click an incident to seek, drag the map to pan, and use the wheel, zoom buttons or **Fit route**. The complete path stays visible at the initial zoom. The car and traffic show their poses at the selected sample. The arrow indicates heading. The side panel names each contact and gives its simulation time and location.

Personal records are generated in your own browser. There is no public download of user drives. To keep a run, open **Replay** and click **Export JSON** before completing another drive. The downloaded file is named `rda-<mode>-<timestamp>.json`. A finished, failed, reset or manually ended run replaces the previous local IndexedDB record if it has applied controls or contacts. A blank restart does not erase it. The app also attempts to save on page exit. A crash or an interrupted browser write can lose an unfinished run. Export JSON before clearing site data. Export on the result screen describes that run. Export on Replay describes the stored run.

The export contains scene, start timestamp, step size, control delay, input events, vehicle and actor samples, contacts and the result. Input fields include request time in ms, physics tick, scheduled tick and applied time in ms. A null applied time indicates an undelivered event. Shift records include the requested gear, acceptance, resulting gear and rejection reason if applicable. Vehicle samples include time in seconds, position in metres, yaw, wheel angle and front-wheel angle in radians, gear, pedal fractions, speed magnitude in m/s and its derivative in m/s². The trajectory is sampled at 20 Hz plus shifts, contact onsets and the final state. It stores actor poses after traffic and follower updates, including the adjusted follower clock.

## Optional real scene downloads

The [StreetWorld Benchmark](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark) provides reconstructed scenes based on nuScenes recordings by nuTonomy / Motional. Review the [dataset license](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/blob/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/LICENSE) and [nuScenes Dataset Terms of Use](https://www.nuscenes.org/terms-of-use) before downloading. The assets are CC BY-NC-SA 4.0 with additional upstream terms. Use them locally for permitted noncommercial evaluation. See [attribution and conversion details](docs/ASSETS.md).

Download any of the ten scenes, the shared map and the map schema. These links pin the versions used by the converters.

| File | Use | Download size |
| --- | --- | ---: |
| [0069.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0069.npz) | Boston Seaport bus stop turn | 575 MB |
| [0131.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0131.npz) | Singapore parking exit | 605 MB |
| [0171.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0171.npz) | Boston Seaport truck parking | 504 MB |
| [0254.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0254.npz) | Boston warehouse skybridge | 474 MB |
| [0329.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0329.npz) | Boston Seaport | 244 MB |
| [0412.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0412.npz) | Singapore Holland Village bend | 556 MB |
| [0430.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0430.npz) | Singapore residential road | 506 MB |
| [0523.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0523.npz) | Boston roundabout | 511 MB |
| [0648.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/0648.npz) | Boston wet intersection | 386 MB |
| [1092.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/1092.npz) | Singapore Holland Village at night | 535 MB |
| [map_cache.npz](https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes/map_cache.npz) | Roads for Replay | 6.8 MB |
| [vectorized_map.proto](https://raw.githubusercontent.com/NVlabs/trajdata/a2a54e54ba0eacf46185d15a013f02d2a9d15d19/src/trajdata/proto/vectorized_map.proto) | NVlabs trajdata schema | 3 KB |

Run the following from the repository root in Bash or Zsh after `npm ci`. Stop Vite before converting. The commands use curl and Conda and keep input archives and generated Python bindings outside the repository. For a smaller download, list just the scene IDs you want, for example `scenes=(0430)`. Existing inputs are reused.

```sh
conda create -n rda-data -c defaults python=3.10 pip protobuf=3.20.3 libprotobuf=3.20.3
conda activate rda-data
python -m pip install numpy==1.23.5 Pillow==9.4.0
protoc --version

DATA="$HOME/rda-streetworld"
mkdir -p "$DATA"
base="https://huggingface.co/datasets/lvchangfu/streetworld-benchmark/resolve/830f6f5066dae7b57a1ff89f32b3fbbd1821a76f/nuscenes"
scenes=(0069 0131 0171 0254 0329 0412 0430 0523 0648 1092)
for file in "${scenes[@]}" map_cache; do
  test -f "$DATA/$file.npz" || curl -fL --retry 3 "$base/$file.npz" -o "$DATA/$file.npz"
done
curl -fL --retry 3 https://raw.githubusercontent.com/NVlabs/trajdata/a2a54e54ba0eacf46185d15a013f02d2a9d15d19/src/trajdata/proto/vectorized_map.proto -o "$DATA/vectorized_map.proto"
protoc -I "$DATA" --python_out="$DATA" "$DATA/vectorized_map.proto"
for id in "${scenes[@]}"; do
  python scripts/prepare_street.py "$DATA/$id.npz" &&
  PYTHONPATH="$DATA" python scripts/prepare_map.py "$DATA/map_cache.npz" "$DATA/$id.npz"
done
npm test
npm run dev
```

The tested environment used Python 3.10.10 and matching protobuf and protoc 3.20.3. The scripts check archive SHA-256 hashes. If a check fails, replace the affected file from the pinned link. Each ignored `public/streetworld/<id>/` folder should contain `rig.json`, `background.splat`, numbered vehicle splats, `sky.jpg`, `map.json` and `structures.png`. Open [Drive](http://127.0.0.1:5175/), select **Real scenes**, and check that the installed scenes appear. After a short drive, click **Replay** to verify the map. Run `npm run test:browser` in a second terminal for automated checks.

The optional `public/streetworld/<id>/estimated-posts.json` is a manually reviewed set of footprints. The downloads cannot recreate those annotations. Without that file, the estimated structure overlay still appears. Static posts do not participate in real-scene collision checks. Annotated vehicles, pedestrians and cyclists still do.

## What is measured

- Physics advances at 120 Hz from a monotonic browser clock. Slow frames catch up in fixed steps. Input delay defaults to 100 ms and accepts 0–2000 ms. Presses and releases take effect at the first step boundary at or after delivery. Resolution is 8.33 ms. Repeated transitions of the same key in one tick occupy successive ticks. GPU time, browser event delivery and agent latency are additional.
- The planar bicycle model has a 2.7 m wheelbase and a 4.5 × 1.8 m footprint. Steering wheel travel is rate-limited to 720°/s with a 0.18 s response time, speed-dependent steering range and a 15-to-1 ratio. The maximum front-wheel angle at rest is 0.58 rad. Motion uses signed travel and the steered front wheel. There is no yaw at rest.
- Throttle and brake travel at 2.5 and 5 full strokes per second. Forward drive is 2.9 × throttle × (1 − speed/18) m/s². Reverse uses 1.8 and 3 respectively. Brake deceleration is 7.2 × brake m/s². Resistance is 0.15 + 0.002 × speed² m/s². This is a simplified model with no tire saturation, suspension, slopes or vehicle-specific calibration.
- At every physics step, the detector clips each known oriented footprint against the car body in the ground plane. Tangency counts. One event is logged on entry into contact, with a point inside the overlap. The detector does not infer solidity from image pixels. **No detected collisions** applies only to the tested footprints.

## Scene coverage and limits

The real scenes are StreetWorld Gaussian reconstructions of nuScenes recordings. Driving and Replay use the same local map window as the map converter and structure overlay. The simulated pose is never snapped to the recorded path. Distant parts of the map may have little or no reconstructed geometry.

The real camera rig uses each recording's six focal lengths, principal points and rigid extrinsics. The initial vehicle orientation and the local map use a common frame with +X right, +Y up and −Z forward. A lens transform uses the inverse ego-to-camera matrix and flips optical Y and Z from OpenCV to OpenGL. The renderer recenters geometry before packing, uses constant spherical harmonic color, a reconstructed sky and one radial order for all six views. Each view uses its own projection, optical center and viewport. Expect blur, missing geometry, color artifacts and approximate transparency, especially in side and rear views, away from the capture path, and in Boston. Synthetic cameras use nominal [nuScenes layout and field-of-view values](https://arxiv.org/pdf/1903.11027#page=4) and approximate mounting positions.

Only the available annotation times support moving participants. The recordings span about 19 seconds. Independently reconstructed vehicles that move over 5 m follow interpolated tracks. Other cars use the first annotated pose, including those baked into the background. One following car in each recording slows or waits for the simulated car, then resumes along its recorded path. Other moving vehicles replay their source timing and can cross the user's path. Pedestrians and cyclists have time-limited collision boxes and Replay markers. They are not animated as separate 3D models in Drive. Occlusions, missing annotations, rigid boxes and the planar approximation limit detection accuracy.

The real overhead map uses the source road polygons, lane centers, walkways and crossings. Estimated structures come from dense vertical groups of background Gaussians between 0.35 and 2.8 m above the nominal ground plane. This layer may contain vegetation, incomplete surfaces and other artifacts. The archives have no labeled wall or bollard layer. A local installation may include individually checked post footprints. Replay indicates the coverage for each run. Other visible structures are context only.

The synthetic scene has 16 moving vehicles, 17 parked vehicles, six bollards and five wall sections. Traffic follows fixed lanes, brakes behind obstructions, and takes turns at the stop in arrival order when the crossing is clear. Traffic cars drive straight through the intersection. Synthetic collision checks cover vehicles, walls, bollards, signs, selected posts, curbs, lights and wheel stops. There are no synthetic pedestrians. Trees and buildings are scenery. Sharp cut-ins can still cause contact.

## Repository layout

| Directory | Contents |
| --- | --- |
| [src](src/) | Browser entry point, controls and styles |
| [src/simulation](src/simulation/) | Vehicle physics, input delay, traffic, collisions and scoring |
| [src/scene](src/scene/) | Six-camera rig, synthetic geometry and real-scene renderer |
| [src/replay](src/replay/) | Local history and interactive top-down replay |
| [public](public/) | Redistributable synthetic models and textures |
| [scripts](scripts/) and [test](test/) | Scene conversion, browser checks and automated tests |
| [docs](docs/) | Screenshots, asset credits and data license |

## Verification

- `npm test` runs the deterministic simulation and geometry tests. Checks that require a missing scene report an explicit skip. The optional post test checks the supplied footprint when available and checks for no extra collision otherwise.
- `npm run test:browser` uses a separate Chrome session for keyboard, delay, visualization, replay, export and reload checks. Start the dev server first. The script uses the simulated road when no recordings are installed.
- `npm run build` creates a production bundle. Vite copies everything under `public/`, including any locally installed scenes. Keep builds containing those files local.

GitHub Pages serves the root of the `gh-pages` branch. To update it, run `npm ci` and `npm run build -- --base=/rda-simulator/` in a fresh checkout of `main`. Verify that `dist/streetworld/` is absent, then publish the contents of `dist/` on `gh-pages`. Keep `.nojekyll` and the Three.js and Spark license notices in the branch root.

[Asset sources and conversion details](docs/ASSETS.md) cover the included CC0 assets and the optional licensed data.
