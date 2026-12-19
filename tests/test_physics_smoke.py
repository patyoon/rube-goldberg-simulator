"""Smoke test: the physics engine is installed and behaves sanely."""

import mujoco
import pytest

BALL_RADIUS = 0.02  # metres

DROP_SCENE = f"""
<mujoco>
  <option timestep="0.001"/>
  <worldbody>
    <geom name="floor" type="plane" size="1 1 0.1"/>
    <body name="ball" pos="0 0 0.5">
      <freejoint/>
      <geom name="ball" type="sphere" size="{BALL_RADIUS}" density="7800"/>
    </body>
  </worldbody>
</mujoco>
"""


def test_dropped_ball_comes_to_rest_on_floor():
    model = mujoco.MjModel.from_xml_string(DROP_SCENE)
    data = mujoco.MjData(model)

    while data.time < 3.0:
        mujoco.mj_step(model, data)

    ball_height = data.body("ball").xpos[2]
    assert ball_height == pytest.approx(BALL_RADIUS, abs=1e-3)
