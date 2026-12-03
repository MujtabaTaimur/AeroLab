# AeroLab

A website that works out how fast a cyclist should go, using physics. You put in the rider, bike
and route, and it estimates speed, power and time.

## Why drag matters

On a flat road, most of your effort at higher speeds goes into pushing air out of the way. How
much depends on your **CdA** (drag area). A lower riding position usually means a lower CdA.

## The formulas

Air resistance, where $\rho$ is air density and $v$ is speed in still air:

$$F_{drag} = \frac{1}{2} \rho \, C_dA \, v^2$$

Rolling resistance and gravity. For small slopes, $\cos\theta \approx 1$ and
$\sin\theta \approx$ gradient (a 5% hill is 0.05):

$$F_{roll} \approx C_{rr} \, m g \qquad F_{hill} \approx m g \times \text{gradient}$$

Power needed, where $\eta$ is how efficient the chain is (about 0.97):

$$P \approx \frac{(F_{drag} + F_{roll} + F_{hill}) \, v}{\eta}$$

### Example

At 35 km/h (9.72 m/s) on a flat road, with $C_dA = 0.37$, $C_{rr} = 0.0039$, $m = 85$ kg and
$\rho = 1.225$:

$$F_{drag} \approx 21.4 \text{ N} \qquad F_{roll} \approx 3.3 \text{ N}$$

$$P \approx \frac{(21.4 + 3.3) \times 9.72}{0.972} \approx 247 \text{ W}$$

### A quick estimate of speed

If you ignore everything except drag:

$$v \approx \sqrt[3]{\frac{2 \eta P}{\rho \, C_dA}}$$

For 220 W this gives about 35 km/h. Including rolling resistance gives about 33.5 km/h, so the
shortcut is a bit too fast. It also shows that going twice as fast needs about eight times the
power.

The app itself uses fuller versions of these, including wind, acceleration and wheel bearings.
They are explained on its Maths page.

## How to run it

```bash
npm start
```

Then open http://127.0.0.1:5178. You need Node and Python 3. Tests: `npm test`.

## Limitations

- It has not been checked against real rides yet.
- CdA guessed from riding position is rough (about ±12%).
- Finding CdA from ride data has only been tested on simulated rides.
- The airflow camera shows movement, not air speed.
- Automatic body-point detection does not work yet.

## Help used

I used AI to help build this project.
