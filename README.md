# Rube Goldberg Simulator

Design a Rube Goldberg machine in simulation, then build it for real — using
feedback from real-world runs to close the gap between the two.

## The idea

1. **Scene** — model the parts and lay out the machine in 3D, at real dimensions.
2. **Simulate** — run the machine in a physics engine and see whether each stage
   hands off to the next.
3. **Solve against reality** — build a stage, run it, and report what happened
   (e.g. how far the ball missed its target). The solver then:
   - calibrates the physics parameters so the simulation matches the real run,
   - freezes the elements that now work,
   - repositions the remaining elements,
   - and repeats until the whole machine works on the bench.

## Layout

| Path | Purpose |
|------|---------|
| `src/rgsim/scene/` | Parts, 3D models and scene assembly |
| `src/rgsim/sim/` | Physics simulation (MuJoCo) |
| `src/rgsim/solver/` | Calibration from real-world runs, freezing, repositioning |
| `tests/` | Tests |

These packages are empty placeholders for now.

## Development

Requires [uv](https://docs.astral.sh/uv/). Python 3.12 is installed automatically.

```sh
uv sync            # install dependencies
uv run pytest      # run tests
uv run ruff check  # lint
```

Units are SI throughout: metres, kilograms, seconds.
