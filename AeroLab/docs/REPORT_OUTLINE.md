# Report outline (about 8–10 pages)

Working title: *Detecting the effect of rider position on aerodynamic drag area with a road test.*
Write sections 1–4 before testing. Leave results empty until you have them.

| # | Section | Pages | What goes in it | Figure or table |
|---|---|---|---|---|
| 0 | Abstract | ¼ | Question, method, headline number with interval, main limitation. Write last. | |
| 1 | Introduction | 1 | Why drag dominates at speed on level ground; question and hypothesis | |
| 2 | Theory | 1½ | CdA, power balance, relative wind, rolling resistance, energy over a window | Force diagram |
| 3 | Method | 2 | Positions, equipment, controls, run order, rejection rules, analysis settings | Setup and position photos |
| 4 | Verification of the code | 1 | Tests against analytic cases; recovery of a known CdA from simulated data | Table of cases and errors |
| 5 | Results | 1½ | Every run, rejected ones included; differences and 95 % interval; coast-down | CdA per run; virtual elevation |
| 6 | Uncertainty | 1 | Sources, which cancel in A − B, repeatability | Uncertainty budget |
| 7 | Comparison with predictions | ½ | Posture model and CFD against measurement | Predicted vs measured |
| 8 | Discussion and limitations | 1 | What the result does and does not show; what you would change | |
| 9 | Conclusion | ¼ | Answer the question in two or three sentences | |
| | References, acknowledgements | | Sources for every equation and constant; state how AI was used | |

## Core equation
Over each time window:

η ∫P dt − ΔE_k − m g Δh − E_bearing = CdA ∫q ds + Crr ∫m g cos θ ds

with q = ½ ρ |v_rel| v_x (1 + k sin²β), where v_x is the air speed along the direction of travel and β the yaw angle. Derive this yourself in section 2.

## Keep separate
- **Verification** (section 4): does the code solve the equations correctly? Simulated data can show this.
- **Validation** (sections 5–7): do the equations match reality? Only measurements can show this.

## Gaps to close or declare
- The app checks a fit against the same ride it came from. It cannot yet replay a second ride using an earlier fit, which would be the stronger test.
- CFD has not been started.
- The posture-based CdA estimate uses an assumed drag coefficient formula and has not been validated.
- The Airflow Camera shows image movement only, so use it for qualitative observation.
