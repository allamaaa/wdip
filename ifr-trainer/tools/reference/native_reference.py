"""Flies tests/fixtures/reference-scenario.json in the official native build of JSBSim, as a reference for the WebAssembly build.

    pip install jsbsim==1.2.4 && python tools/reference/native_reference.py

Writes tests/fixtures/native-reference.json. Run it again whenever a file in public/aircraft/kestrel170/ changes.
"""
import hashlib, json, math, pathlib, shutil, tempfile
import jsbsim

ROOT = pathlib.Path(__file__).resolve().parents[2]
MODEL = ROOT / "public/aircraft/kestrel170"
scenario = json.loads((ROOT / "tests/fixtures/reference-scenario.json").read_text())
start = scenario["start"]

with tempfile.TemporaryDirectory() as directory:
    root = pathlib.Path(directory)
    (root / "aircraft/kestrel170").mkdir(parents=True)
    (root / "engine").mkdir()
    shutil.copy(MODEL / "kestrel170.xml", root / "aircraft/kestrel170")
    for name in ("kestrel_engine.xml", "kestrel_propeller.xml"):
        shutil.copy(MODEL / name, root / "engine")
    sim = jsbsim.FGFDMExec(str(root))
    sim.set_debug_level(0)
    assert sim.load_model("kestrel170")
    sim.set_dt(1 / 120)
    # The same order as FlightModel.create in src/sim/flightModel.ts.
    wind = start["windKt"] * 1852 / 3600 / 0.3048
    first = {
        "atmosphere/P-sl-psf": 29.92 * 70.72619,
        "ic/lat-geod-deg": start["latDeg"], "ic/long-gc-deg": start["lonDeg"],
        "ic/terrain-elevation-ft": start["groundElevationFt"], "ic/psi-true-deg": start["headingTrue"],
        "fcs/roll-trim-cmd-norm": 0.0312, "fcs/yaw-trim-cmd-norm": -0.003, "fcs/mixture-cmd-norm": 1,
        "ic/h-sl-ft": start["altitudeFt"], "fcs/flap-pos-deg": 0,
        "ic/vc-kts": start["calibratedKt"],
    }
    for name, value in first.items():
        sim[name] = value
    assert sim.run_ic()
    sim["propulsion/set-running"] = -1
    sim.do_trim(1)
    trim = sim["fcs/elevator-cmd-norm"] + sim["fcs/pitch-trim-cmd-norm"]
    throttle = sim["fcs/throttle-cmd-norm"]
    # From calm air into the wind, as in FlightModel.#enterWind.
    velocity = {
        "ic/vn-fps": sim["velocities/v-north-fps"] - wind * math.cos(math.radians(start["windFromTrue"])),
        "ic/ve-fps": sim["velocities/v-east-fps"] - wind * math.sin(math.radians(start["windFromTrue"])),
        "ic/vd-fps": sim["velocities/v-down-fps"],
    }
    attitude = {
        "ic/phi-rad": sim["attitude/phi-rad"], "ic/theta-rad": sim["attitude/theta-rad"], "ic/psi-true-rad": sim["attitude/psi-rad"],
    }
    toward = {"ic/vw-mag-fps": wind, "ic/vw-dir-deg": (start["windFromTrue"] + 180) % 360}
    for group in (velocity, attitude, velocity, toward):
        for name, value in group.items():
            sim[name] = value
    assert sim.run_ic()
    for name, value in {
        "fcs/elevator-cmd-norm": 0, "fcs/aileron-cmd-norm": 0, "fcs/rudder-cmd-norm": 0, "fcs/steer-cmd-norm": 0,
        "fcs/pitch-trim-cmd-norm": trim, "fcs/throttle-cmd-norm": throttle, "fcs/mixture-cmd-norm": 1,
    }.items():
        sim[name] = value
    samples = []
    for step in range(scenario["seconds"] * 120 + 1):
        for change in scenario["inputs"]:
            if step == change["at"] * 120:
                for name, value in change["set"].items():
                    sim[name] = value
        if step % 120 == 0:
            samples.append([sim[name] for name in scenario["record"]])
        sim.run()

out = {
    "jsbsim": jsbsim.__version__,
    "files": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(MODEL.iterdir())},
    "trim": {"pitchTrim": trim, "throttle": throttle},
    "record": scenario["record"],
    "samples": samples,
}
(ROOT / "tests/fixtures/native-reference.json").write_text(json.dumps(out, indent=1) + "\n")
print(f"JSBSim {jsbsim.__version__}: {len(samples)} samples, trim {trim:.6f}, throttle {throttle:.6f}")
