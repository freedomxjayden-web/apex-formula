# AF–07 original model

`af07.blend` is the editable native Blender file. `build_car.py` regenerates it and
exports `output/af07-source.glb`. All geometry, lettering and paint are original;
no F1 team model, logo or third-party 3D asset is included.

Run using the Blender executable (macOS example):

```sh
/Applications/Blender.app/Contents/MacOS/Blender -b --python art/build_car.py
npx -y @gltf-transform/cli@4.5.1 meshopt output/af07-source.glb public/models/af07-race.glb --level medium
npx -y @gltf-transform/cli@4.5.1 validate public/models/af07-race.glb
```

The script also renders `output/model-preview.png`. The source keeps editable
bevel and solidify modifiers; the GLB contains the evaluated geometry. Open the
file normally in Blender to edit the cockpit, sidepods, aerofoils, tyres, decal
lettering and materials. `COL_Studio` is not exported into the game.

The GLB is in metres, Y up, +Z forward, with local **+X on the driver's left**.
It is approximately 5.6 m long, 2.14 m wide and 1.6 m high. Tyre radius is 0.367 m.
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
and reduces the model download from about 1.7 MB to 461 KB.
