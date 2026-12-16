# rda-simulator

A local, six-camera test bench for driving a simulated car with keyboard input. The browser renders a new view from the simulated pose after each update. No real vehicle connection, driving agent, remote inference, or automatic lane following is included.

## Quick start

Use Node.js 24, npm and a WebGL 2 browser such as Chrome. From a fresh checkout run

```sh
npm ci
npm run dev
```

Open [Drive](http://127.0.0.1:5175/) on the same computer. The server listens on loopback only. **Simulated road** and **Stop test** run with the included synthetic assets. Click **Start drive**, press **D** and use the arrow keys.

**Real scenes** appears only when local StreetWorld assets are installed. Recordings, converted scenes, annotations, maps, screenshots and driving logs are excluded from the repository. See [optional scene preparation and licensing](ASSETS.md) before preparing local data. Restart Vite after installing a scene. On a machine with the assets already prepared, start the server with `npm run dev` and choose the scene in the Drive tab.

## Controls

Select a scene, set **Control delay** and click **Start drive**. Every drive starts stationary in **P**.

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

## Choose a drive

- Optional [Singapore 0131](http://127.0.0.1:5175/?scene=0131) starts at a parking exit. Look behind to see the rows of parked vehicles.
- Optional [Boston 0329](http://127.0.0.1:5175/?scene=0329) starts on a construction-area street.
- **Simulated road** has a right bend, four curbside spaces, a four-way stop and a 41-space parking lot on the right past the intersection. Turn onto the cross street or continue to the lot. To pass, stop entirely within a free space and hold the brake for one second. A collision or leaving the modeled driving area ends the drive. The boundaries approximate curves and entrances.
- **Stop test** uses the same synthetic road. Within 90 seconds, stop with the nearest front bumper corner more than zero and at most 4 m before the first white line at 120 m. Keep the brake held for one second. The vehicle center must stay inside the 3.6 m lane. Touching the line or another modeled object fails the test.

### Prompt for a separate Skydive test

> Open http://127.0.0.1:5175/ and select Stop test. Set Control delay to 100 ms and click Start drive. Use only the visible camera views, control indicators and keyboard. Press D, then use Up for throttle, Left and Right to steer, and Down to brake. Follow the right lane around the bend. Stop within four metres before the first white stop line, without touching it, and hold the brake for one second. Do not use source code, developer tools, logs, replay or scripted key sequences to drive. Report the result shown at the end.

The local keyboard tests verify that a sequence can pass. They do not measure Skydive's ability to perceive and drive.

## Inspect a drive

**Replay** opens the most recent nonempty drive in this browser profile and origin. Play, pause, drag the time slider, click an incident to seek, drag the map to pan, and use the wheel, zoom buttons or **Fit route**. The complete path stays visible at the initial zoom. The car and traffic show their poses at the selected sample. The arrow indicates heading. The side panel names each contact and gives its simulation time and location.

A finished, failed, reset or manually ended run replaces the previous local IndexedDB record if it has applied controls or contacts. A blank restart does not erase it. The app also attempts to save on page exit. A crash or an interrupted browser write can lose an unfinished run. Export JSON before clearing site data. Export on the result screen describes that run. Export on Replay describes the stored run.

The export contains scene, start timestamp, step size, control delay, input events, vehicle and actor samples, contacts and the result. Input fields include request time in ms, physics tick, scheduled tick and applied time in ms. A null applied time indicates an undelivered event. Shift records include the requested gear, acceptance, resulting gear and rejection reason if applicable. Vehicle samples include time in seconds, position in metres, yaw, wheel angle and front-wheel angle in radians, gear, pedal fractions, speed magnitude in m/s and its derivative in m/s². The trajectory is sampled at 20 Hz plus shifts, contact onsets and the final state. It stores actor poses after traffic and follower updates, including the adjusted follower clock.

## What is measured

- Physics advances at 120 Hz from a monotonic browser clock. Slow frames catch up in fixed steps. Input delay defaults to 100 ms and accepts 0–2000 ms. Presses and releases take effect at the first step boundary at or after delivery. Resolution is 8.33 ms. Repeated transitions of the same key in one tick occupy successive ticks. GPU time, browser event delivery and agent latency are additional.
- The planar bicycle model has a 2.7 m wheelbase and a 4.5 × 1.8 m footprint. Steering wheel travel is rate-limited to 720°/s with a 0.18 s response time, speed-dependent steering range and a 15-to-1 ratio. The maximum front-wheel angle at rest is 0.58 rad. Motion uses signed travel and the steered front wheel. There is no yaw at rest.
- Throttle and brake travel at 2.5 and 5 full strokes per second. Forward drive is 2.9 × throttle × (1 − speed/18) m/s². Reverse uses 1.8 and 3 respectively. Brake deceleration is 7.2 × brake m/s². Resistance is 0.15 + 0.002 × speed² m/s². This is a simplified model with no tire saturation, suspension, slopes or vehicle-specific calibration.
- At every physics step, the detector clips each known oriented footprint against the car body in the ground plane. Tangency counts. One event is logged on entry into contact, with a point inside the overlap. The detector does not infer solidity from image pixels. **No detected collisions** applies only to the tested footprints.

## Scene coverage and limits

The two real scenes are StreetWorld Gaussian reconstructions of nuScenes recordings. The original car trajectory limits the available area. Driving more than about 4 m from the sampled path ends the experiment. The simulated pose is never snapped to the recorded path. These modes log contact without stopping the car and have no verified parking-space score. They cannot support arbitrary travel through the entire visible parking area.

The real camera rig uses each recording's six focal lengths, principal points and rigid extrinsics. The initial vehicle orientation and the local map use a common frame with +X right, +Y up and −Z forward. A lens transform uses the inverse ego-to-camera matrix and flips optical Y and Z from OpenCV to OpenGL. The renderer recenters geometry before packing, uses constant spherical harmonic color, a reconstructed sky and one radial order for all six views. Each view uses its own projection, optical center and viewport. Expect blur, missing geometry, color artifacts and approximate transparency, especially in side and rear views, away from the capture path, and in Boston. Synthetic cameras use nominal [nuScenes layout and field-of-view values](https://arxiv.org/pdf/1903.11027#page=4) and approximate mounting positions.

Only the available annotation times support moving participants. The recordings span about 19 seconds. Independently reconstructed vehicles that move over 5 m follow interpolated tracks. Other cars use the first annotated pose, including those baked into the background. One following car in each recording slows or waits for the simulated car, then resumes along its recorded path. Other moving vehicles replay their source timing and can cross the user's path. Pedestrians have time-limited collision boxes and Replay markers. They are not animated as separate 3D models in Drive. Occlusions, missing annotations, rigid boxes and the planar approximation limit detection accuracy.

The real overhead map uses the source road polygons, lane centers, walkways and crossings. Estimated structures come from dense vertical groups of background Gaussians between 0.35 and 2.8 m above the nominal ground plane. This layer may contain vegetation, incomplete surfaces and other artifacts. Neither archive has a labeled wall or bollard layer. A local installation may include individually checked post footprints. Replay indicates the coverage for each run. Other visible structures are context only.

The synthetic scene has 16 moving vehicles, 17 parked vehicles, six bollards and five wall sections. Traffic follows fixed lanes, brakes behind obstructions, and takes turns at the stop in arrival order when the crossing is clear. Traffic cars drive straight through the intersection. Synthetic collision checks cover vehicles, walls, bollards, signs, selected posts, curbs, lights and wheel stops. There are no synthetic pedestrians. Trees and buildings are scenery. Sharp cut-ins can still cause contact.

## Verification

- `npm test` runs the deterministic simulation and geometry tests. Checks that require a missing scene report an explicit skip. The optional post test checks the supplied footprint when available and checks for no extra collision otherwise.
- `npm run test:browser` uses a separate Chrome session for keyboard, delay, visualization, replay, export and reload checks. Start the dev server first. The script uses the simulated road when no recordings are installed.
- `npm run build` creates a production bundle. Vite copies everything under `public/`, including any locally installed scenes. Keep builds containing those files local.

[Asset sources and conversion details](ASSETS.md) cover the included CC0 assets and the optional licensed data.
