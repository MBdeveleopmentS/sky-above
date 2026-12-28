# Blender models
`python3 blender/build_assets.py` (needs `pip install bpy`, tested with Blender 5.3.1) writes both models. `--render` also makes previews.
Random numbers are seeded, so the result repeats.

- **Station** (`iss.bin`, 20,204 triangles): from published overall sizes. Simplified. Module sizes are rounded and the docked craft are generic.
- **Moon ground** (`moon-ground.bin`, 82,720 triangles): invented craters with a realistic size distribution. Not a real place.

Format: header, bounding box, 16-bit positions, 8-bit normals, colour index, 32-bit indices; described at the top of the script.
`scene3d.js` lights them with one Sun, real shadows and no baked light. Units are metres.
