# Design notes

## 1. Stack
| Concern | Choice | Reason |
|---|---|---|
| Language | JavaScript ES modules | Runs unbuilt in any modern browser and in Node, so engine and tests share one source. |
| UI | Plain DOM with a 40-line helper | No framework or install; nothing third-party sees your data. |
| Charts, map | Hand-written SVG | Cursor/zoom synchronisation needs full control; SVG exports directly. |
| Tests | `node --test` (built in) | Zero dependencies. |
| Storage | Browser localStorage + JSON export | Local-first and private. |
| Weather | Open-Meteo (no key), only on request | Free; route sample coordinates are sent only when you press Fetch. |
| Serving | Any static file server | Deploy by copying the folder. |

Trade-off: no static type checking and manual DOM updates. If the app grows past the
prototype, the natural step is TypeScript + Vite; `src/engine` is DOM-free and ports as is.
IndexedDB should replace localStorage when many photos or long rides are stored.

## 2. Architecture
```
src/engine/   pure functions, SI units, no DOM
  atmosphere  moist-air density            aero      posture -> frontal area -> CdA
  wind        relative air vector, yaw     route     parse, clean, resample, gradient
  resistance  Crr, drivetrain, inertia     weather   Open-Meteo, interpolation
  simulate    ODE integration, modes       uncertainty  Monte Carlo, sensitivity
src/ui/       store (persistence), charts, map, pages
tests/        engine tests against closed-form results
```
Data flow: setup (rider, bike, position) -> `buildParams` ; route file -> `processRoute` ;
weather -> `makeEnvironment(s, t)` ; all three -> `simulate` -> samples + summary -> pages.

## 3. Physics engine
- Relative air: v_x = v + w·cos(phi - psi), v_y = w·sin(phi - psi) (phi = direction wind comes FROM, psi = heading).
- Drag along travel: F_a = ½ρ·CdA(beta)·|v_rel|·v_x, beta = atan2(v_y, v_x), CdA(beta) = CdA0(1 + k·sin²beta).
- Rolling: Crr·m·g·cos(theta). Gravity: m·g·sin(theta). Bearings: 0.091 + 0.0087v (Martin et al. 1998).
- Drivetrain: P_wheel = eta·P_rider. Effective mass m + I_f/r² + I_r/r².

## 4. Route simulation mathematics
    ds/dt = v
    dv/dt = ( min(eta·P/v, F_max) - F_res(s, v, t) ) / m_eff
The cap F_max (largest force the rider can put through the pedals) removes the v -> 0
singularity physically instead of with an arbitrary epsilon. Integration is adaptive
Dormand-Prince RK45; energies are integrated as extra states so that
eta·E_pedal = E_aero + E_roll + E_bearing + E_gravity + E_brake + dKE is a built-in accuracy check.
The route is resampled to a uniform distance grid; gradient and heading come from it.

## 5. Camera-derived position -> aerodynamic estimate
1. Place body landmarks by hand (or, if installed, detect them with MediaPipe Pose Landmarker) on a photo,
   video frame or webcam capture; bicycle landmarks are placed by hand.
2. Scale pixels to metres from the wheelbase or a wheel diameter.
3. Joint angles from vectors between landmarks.
4. Frontal area from a segment-projection model: each body segment's vertical extent in side
   view times an anthropometric width, plus head/helmet and a fixed bicycle area.
5. Cd from a heuristic in torso angle and arm spacing; CdA = Cd·A + equipment offsets.
A single side view cannot observe width, depth or flow separation. Treat the result as
about ±12 % (1 standard deviation, an assumed figure). Differences between two positions
photographed identically are more informative than either absolute value. A measured CdA
(wind tunnel, field test) overrides the estimate.

## 6. CdA estimation
Over each 20-60 s window of a recording:
`eta·∫P dt − ΔKE − m·g·Δh − E_bearing = CdA·∫q_x ds + Crr·∫m·g ds`.
Both unknowns are linear, so the fit is weighted least squares with Huber weights; Crr can be
fixed, free, or given a Gaussian prior. The uncertainty combines the statistical error with
re-fits for assumed errors in power, efficiency, mass, air density, wind speed and direction
(and fixed Crr). Validation re-simulates speed from the recorded power and rebuilds virtual
elevation. Recordings are resampled to 1 s and split at gaps, stops and missing power.

## 7. Airflow camera
Pyramidal Lucas-Kanade block matching (`engine/flow.js`) on 320 px frames, either between
consecutive frames or against a reference frame (background-oriented schlieren). It measures
image displacement only. It is not a thermal camera and cannot see air without a tracer or a
temperature difference in front of a textured background. Nothing feeds into CdA.

## 8. Not done yet
- Pose detection is coded, but its library and model are not installed, so it has never run.
- No image segmentation (for frontal area from a front photo) or bicycle detection.
- No external elevation data.
- The yaw coefficient has no data behind it.
- CdA fitting has only been tested on simulated data.
