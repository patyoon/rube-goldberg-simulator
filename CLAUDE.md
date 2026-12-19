# rube goldberg simulator

Build a deterministic, client-side Rube Goldberg Contraption Planner & Video Sim-to-Real Calibrator.



# Spec

Follow spec.md for the target product scope.

# Rules

- only metric units.
- pure client side, view, physics engine.
Execute this task in three strict phases without stopping for confirmation between implementation steps:
1. **Spec Phase:** Read plan.md and write a concise milestone checklist in `.claude/mission-plan.md` with explicit pass/fail verification commands.
2. **Build Phase:** Implement each milestone via parallel subagents. Keep changes small and run typechecks/unit tests after every milestone.
3. **Validate Phase:** Run the full test suite and use Playwright MCP (if UI is present) to verify zero console errors and end-to-end user flows. Fix any failures before concluding.