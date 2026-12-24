# Touge Drift

A downhill drift game for the browser: one boxy 1980s-style coupe, one Japanese mountain pass at night, drawn like a cel-shaded cartoon. Built with Three.js and TypeScript, with its own small car model.

## Run it

You need Node 20.19 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, normally http://localhost:5173. In Conductor, use the **play** action instead: it installs what is missing, starts the game and opens your browser.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the game with live reload |
| `npm run build` | Checks types and builds to `dist` |
| `npm run preview` | Serves the build |
| `npm test` | Runs the car, track, guardrail and score tests |

## Controls

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Accelerate | W or ↑ | Right trigger |
| Brake, then reverse | S or ↓ | Left trigger |
| Steer | A and D, or ← and → | Left stick |
| Handbrake | Space | A or right bumper |
| Back on the road | R | Y |
| Restart from the top | Hold R | Hold Y |
| Pause | P or Esc | Start |
| Tuning panel | T | |
| Sound on or off | M | |

## How to drift

1. Brake in a straight line. Hairpins want about 50 to 60 km/h.
2. Turn in and tap the handbrake. A short tap gives a small angle, half a second gives a big one.
3. Get back on the throttle. Steering into the bend opens the angle, centring the wheel lets it close, and steering the other way catches it.
4. To link bends, steer across early and let the car swing.

You can also start a slide by lifting off in a fast bend, by flicking the car the other way first, or with full throttle in a slow bend. Hold the handbrake too long and you will spin.

Points come from angle and speed. Each swing into the opposite direction raises the multiplier. A spin or a hard hit on the rail loses the drift under way.

## Tuning

Every handling and camera value is in [`src/sim/tuning.ts`](src/sim/tuning.ts), with its default, range and label. Press T in the game to change them live. Changes are kept in your browser; **Copy values** gives you the ones that differ, to paste back into the file, and **Back to defaults** clears them.

Good ones to start with:

- **Rear grip** against **Front grip**: closer together makes the back looser.
- **Handbrake torque**: how fast the back steps out.
- **Peak torque**: how easily power holds a slide.
- **Countersteer help** and **Slide steadiness**: how much the game helps. At zero, with **Spin help** also at zero, you are on your own.

## How the car works

The car is a rear-wheel-drive model with one tyre per axle, stepped 120 times a second whatever the frame rate. Each axle has a slip angle and a grip curve that peaks and then falls away. At the rear, wheelspin and sideways slip share one grip limit, so power or a locked wheel uses up the grip holding the back in line. Weight moves forward under braking and back under power.

## Where things live

| Path | Contents |
| --- | --- |
| `src/sim` | Car, tyres, track, guardrails, score and run. No drawing, so it runs in tests |
| `src/cars` | One data file per car: gearing, size, tuning changes and body shape |
| `src/render` | Road, mountain, sky, car model, camera, effects and the ink pass |
| `src/ui`, `src/audio.ts`, `src/input.ts` | HUD, tuning panel, sound and controls |

- **Several cars:** each `Car` keeps its own state and takes a plain `{ steer, throttle, brake, handbrake }` input. Nothing is shared between them.
- **Another car:** write a `CarSpec` next to `src/cars/coupe.ts`.
- **The road:** `track.at(s)` gives position, direction, curvature, gradient and width at any distance along the pass, `track.locate(x, z)` goes the other way, and `track.corners` lists the bends.

Adding `?demo` to the address lets a scripted driver take the wheel. `?debug` puts the running game on `window.touge` for scripted checks.

## Assets

There are no third-party assets. The car, scenery, textures and sounds are all made in code. The only library shipped with the game is [Three.js](https://github.com/mrdoob/three.js), under the MIT licence.
