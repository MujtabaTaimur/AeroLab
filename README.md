# AeroLab

A browser-based cycling aerodynamics simulator. It estimates drag area (CdA) and predicts speed,
power and time over a route, taking wind, gradient and air density into account.

## Features

- Rider, bike, tyre and riding position setup
- Route import from FIT, GPX, TCX or CSV files
- Weather from Open-Meteo or entered by hand
- Graphs, map, scenario comparison and uncertainty analysis
- CdA fitting from power meter rides
- Airflow camera showing movement of smoke or tufts
- A Maths page explaining the model

## The physics

Aerodynamic drag in still air:

$$F_{drag} = \frac{1}{2}\rho \, C_dA \, v^2$$

Rolling resistance and gravity, using small-angle approximations:

$$F_{roll} \approx C_{rr} \, mg \qquad F_{hill} \approx mg \times \text{gradient}$$

Rider power, where $\eta$ is drivetrain efficiency:

$$P \approx \frac{(F_{drag} + F_{roll} + F_{hill}) \, v}{\eta}$$

Over a route, the app solves Newton's second law step by step:

$$m_{eff}\frac{dv}{dt} = \frac{\eta P}{v} - F_{resist}$$

The full model also includes crosswind, wheel bearings and a limit on pedal force.

## Running it

Requires Python 3. Tests also need Node 20 or newer.

```bash
npm start
```

Open http://127.0.0.1:5178. To run the tests:

```bash
npm test
```

## Project layout

| Folder | Contents |
|---|---|
| `src/engine` | Physics and data processing |
| `src/ui` | Interface |
| `tests` | Engine tests |
| `samples` | Example route and simulated rides |


## Limitations

- Not yet validated against real riding
- CdA estimated from position is rough (about ±12%)
- CdA fitting has only been tested on simulated rides
- The airflow camera does not measure air speed or drag
- Automatic body-point detection is not working yet

## Acknowledgements

- Used Claude to identify what calculations, formulae and factors are required for this project.
- Project Development and Code is written by Mujtaba Taimur (author). 
