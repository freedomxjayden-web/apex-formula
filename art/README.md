# AF–07 NIGHTFALL — rebuilt model

`af07.blend` is the editable native Blender file. `build_car.py` regenerates it and
exports `output/af07-source.glb`. All geometry, lettering and paint are original;
no F1 team model, logo or third-party 3D asset is included.

Run using the Blender executable (macOS example):

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python art/build_car.py
npx -y @gltf-transform/cli@4.5.1 meshopt output/af07-source.glb public/models/af07-driver.glb --level medium
npx -y @gltf-transform/cli@4.5.1 validate public/models/af07-driver.glb
```

This model replaces the earlier rounded red car. Its low proportions follow
the selected SF-24 references in [REFERENCES.md](REFERENCES.md), but all mesh
surfaces, minimal red accents, lettering and materials are original. The body
is satin graphite and carbon; team colours affect small accents only.

The script renders three clay views (`output/clay-*.png`), then front and rear
material views (`output/model-preview.png`, `output/model-rear.png`). The source keeps editable
bevel and solidify modifiers; the GLB contains the evaluated geometry. Open the
file normally in Blender to edit the cockpit, sidepods, aerofoils, tyres, decal
lettering and materials. `COL_Studio` is not exported into the game.

The GLB is in metres, Y up, +Z forward, with local **+X on the driver's left**.
It is approximately 5.5 m long, 2.0 m wide and 1.1 m high, with a 3.53 m wheelbase.
Tyre radius is 0.367 m; the rear tyres are wider than the fronts.
Original proportions are an artistic interpretation, not a homologated F1 car.

Animation nodes retained in the export:

- `Body`: pitch, body roll and suspension movement.
- `Helmet`: hidden in the driver's cockpit view.
- `SteeringWheel`: rotation around local Z.
- `Steer_FL`, `Steer_FR`, `Steer_RL`, `Steer_RR`: wheel pivots; front wheels steer around Y.
- `Spin_FL`, `Spin_FR`, `Spin_RL`, `Spin_RR`: wheel rolling around local X.

Input convention: negative steering means driver-left, positive means
driver-right. Because the model faces +Z, positive right input produces negative
Y yaw. Tyre rolling around +X cancels forward +Z velocity at the contact patch.

At runtime the loader batches each material within its own animation node, then
shares the resulting geometry between all eight cars. Team paint is independent;
carbon weave is generated locally. The Meshopt decoder is bundled with the game;
no external decoder/CDN requests are needed. Compression retains animation pivots
and retains all wheel and cockpit pivots. Use the CLI output to inspect the
compressed download size after rebuilding.

V1.3 driver joints: `UpperArm_L/R`, `Forearm_L/R`, `Hand_L/R`, `Wrist_L/R`, `Finger_L/R_0..3`, `Thumb_L/R`. Hands are wheel children; analytic two-segment arm IK reaches the wrist. Finger pose forms a fixed grasp, with a short index movement on shifting. `FrontAero` isolates damage visibility.

## NR–01 NIGHT RIDER (1.4)

Original modern race motorcycle and helmeted rider; no imported team logos,
commercial models, textures, or recordings. Black graphite/carbon surfaces with
original crimson accents. This is authored stylized realism, not a scan.

- Editable source: `nr01.blend`; generator: `build_bike.py` (Blender 5.2).
- Runtime: `public/models/nr01.glb`, Meshopt-compressed with bundled decoder.
- Dimensions: approximately 2.1 m long, 1.46 m wheelbase, 0.324 m tyre radius.
- Independent nodes: Body, Fork, Spin_F/R, SwingArm, Handlebar, Rider, Helmet;
  bilateral Hand/Wrist, UpperArm/Forearm, Thigh/Shin/Foot, Thumb, Lever,
  and four separately articulated fingers per hand.
- Runtime analytic arm/leg IK keeps grips and pegs attached; controlled fall
  animation releases hands and boots, grounds the rider, and resets on recovery.
- Falling is a bounded animation and slide, not a full rigid-body ragdoll.
- Motorcycle engine audio is original nonmusical uneven-fire pulse/noise synthesis.

Rebuild: run Blender with `-b --python art/build_bike.py`, then use the same
`gltf-transform meshopt --level medium` process as AF–07, exporting
`output/nr01-source.glb` to `public/models/nr01.glb`. Preview renders are in
`output/nr01-{quarter,side,rear,hands}.png` and excluded from version control.
