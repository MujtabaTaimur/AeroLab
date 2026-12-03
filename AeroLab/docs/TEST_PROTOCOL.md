# Road test protocol: does rider position change CdA?

Status: planned. No runs have been done yet.

## Question and hypothesis
- **Question:** how much does CdA (drag area, m²) differ between two riding positions, and can a road test with a power meter detect it?
- **Positions:** A = hands on the hoods. B = hands on the drops, elbows bent. Use any two you can hold steadily.
- **Hypothesis:** CdA in B is lower than in A.

Write down your expected difference before the first run, and do not change it afterwards.

## Safety (comes first)
- Use a closed circuit where you can get permission. Otherwise use a quiet loop you know well, with no junctions that force you to stop.
- Wear a helmet, obey the law, and look at the road, not the head unit.
- Abandon a run for traffic, animals, wet surface or gusty wind. A repeated run costs less than a crash.

## Equipment
- Bike with power meter and speed sensor
- Head unit with barometric altimeter, set to **1-second recording** (not smart recording)
- Scales for rider, bike and everything carried
- Weather: temperature, station pressure (not sea-level corrected), humidity, wind speed and direction. A handheld anemometer at rider height is best.
- Tyre pressure gauge, camera for position photos

## Hold constant
Same bike, wheels, tyres, tyre pressure, clothing, helmet, bottles and loop. Note anything that changes.

## Before each session
1. Weigh rider plus bike plus kit, dressed as ridden.
2. Set tyre pressure and write it down.
3. Warm up 10 minutes, then zero the power meter.
4. Photograph each position from the side and front, camera in the same place.

## Session design
Ride **A, B, B, A**, 10 minutes per run, and save **each run as its own file**. The order balances slow changes in weather and fatigue. Do at least two sessions on different days (reverse to B, A, A, B in the second), giving four runs per position.

During each run:
- Hold one position throughout.
- Vary your effort so speed changes, and avoid braking.
- Do not ride behind or near other riders or vehicles.
- Aim for wind below about 2 m/s. This is a practical limit, not a validated one.

Record weather at the start of each run.

## Log (one row per run)
| Date | Run | Position | File | Mass (kg) | Pressure (hPa) | Temp (°C) | RH (%) | Wind (m/s) | Wind from (°) | Tyres (bar) | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|

## Analysis in AeroLab (Calibration page)
Use identical settings for every run:
- Upload the run. Enter the measured mass and weather.
- Wind measured at rider height: set **Wind at rider / 10 m wind = 1**. Wind from a forecast or weather station at 10 m: keep the default.
- Set power meter location. **Rolling resistance: fixed**, the same Crr for all runs.
- Window: 30 s. Press **Fit CdA**, then **Export result**.

A 10-minute run gives under 40 windows, so the app will warn that the result is rough. Report the warning. Confidence here comes from repeating runs.

## Comparing positions
1. In each session, average the two A results and the two B results, and take the difference d = A − B.
2. Also pair neighbouring runs (1 with 2, 3 with 4), giving n = 4 differences over two sessions.
3. Report the mean difference and its 95 % interval: mean ± t·s/√n, where s is the standard deviation of the differences (t = 3.18 for n = 4).
4. If the interval includes zero, the test **did not detect** a difference. That is a valid result.

Do not judge the difference from the app's uncertainty on each run. That figure includes errors such as power meter calibration that affect A and B alike and largely cancel. It still matters for the absolute CdA.

## Rules for rejecting runs
Decide these now: reject a run for braking hard, stopping, drafting, rain, a position you could not hold, or a power meter dropout. List every rejected run and why. Never reject one because the number looks wrong.

## Cross-check: coast-down
On a straight, level, traffic-free stretch with room to stop:
1. Accelerate to about 40 km/h, then stop pedalling and hold the position until about 15 km/h.
2. Do at least 12 runs, alternating direction to offset slope and wind. Keep one file per position, with more than 5 seconds of pause or recording gap between runs.
3. Fit with a **20 s** window and the same fixed Crr.

The file still needs a power channel (reading zero while coasting) and elevation. Pedalling sections left in the file are fitted too, so trim them if you want coasting only. The fit recovered CdA from a noise-free simulated coast-down; it has not been tried on a real one, and barometer noise matters more over short runs.

## Privacy
Recorded rides contain where you start and finish. Do not publish the raw files without trimming locations.
