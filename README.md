# Rube Goldberg Simulator

A browser app for getting one real Rube Goldberg machine to work: lay it out in
3D, simulate it, run it on the bench, record where the ball really hit, then
let the app calibrate its physics, freeze what works and reposition the rest —
until the real bell rings.

See [spec.md](spec.md) for the full design and
[docs/superpowers/plans](docs/superpowers/plans) for the build plan.

## Elements

Steel ball, ramp, box, domino row, stick, seesaw, bell. The machine succeeds
when the bell is struck.

## Layout

| Path | Purpose |
|---|---|
| `web/src/model/` | Data model: Zod schemas, geometry, starting setup, save/load |
| `web/schema/` | Generated JSON Schema of the saved state |

## Development

Requires Node 22 (`web/.nvmrc`).

```sh
cd web
nvm use
npm install
npm test            # unit tests (Vitest)
npm run typecheck   # TypeScript
npm run schema      # regenerate web/schema/app-state.schema.json
```

Units are SI throughout: metres, kilograms, seconds, radians.
