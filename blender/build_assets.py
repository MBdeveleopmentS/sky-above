"""Reproducible 3D assets. Run: python3 blender/build_assets.py [--render]   (needs the bpy package, or run inside Blender)

Writes data/models/iss.bin and data/models/moon-ground.bin, read by scene3d.js.
Format: "SKM1", uint32 vertices, uint32 indices, 3 float32 lo, 3 float32 hi,
        then per vertex uint16 x,y,z (normalised to lo..hi), int8 nx,ny,nz, uint8 colour index; padding to 4; uint32 indices.
Units: metres. ISS axes: +x = direction of flight, +z = away from Earth, y = along the truss.
The ISS is a simplified model built from published overall dimensions (truss 109 m, pressurised length about 51 m,
array wings about 35 m long). Module lengths and diameters are rounded. Attitude is nominal. It is not a CAD copy.
The lunar ground is an invented surface with a realistic crater size distribution. It is not a real place.
"""
import bpy, math, random, struct, sys, os
import numpy as np
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = os.path.join(ROOT, 'data', 'models'); os.makedirs(OUT, exist_ok=True)
COL = {'white': 0, 'truss': 1, 'panel': 2, 'radiator': 3, 'gold': 4, 'dark': 5, 'ground': 6}
RGB = [(.82, .82, .80), (.55, .55, .54), (.10, .11, .17), (.88, .88, .87), (.62, .47, .24), (.18, .18, .19), (.36, .35, .34)]

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n, i in COL.items():
        m = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes.get('Principled BSDF')
        if b: b.inputs['Base Color'].default_value = (*RGB[i], 1); b.inputs['Roughness'].default_value = .6
def finish(ob, mat, bevel=0):
    ob.data.materials.append(bpy.data.materials[mat])
    if bevel:
        m = ob.modifiers.new('b', 'BEVEL'); m.width = bevel; m.segments = 2; m.limit_method = 'ANGLE'
    return ob
def box(x, y, z, sx, sy, sz, mat, rot=(0, 0, 0), bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z), rotation=rot); o = bpy.context.object; o.scale = (sx, sy, sz); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True); return finish(o, mat, bevel)
AX = {'x': (0, math.pi / 2, 0), 'y': (math.pi / 2, 0, 0), 'z': (0, 0, 0)}
def cyl(x, y, z, r, l, axis, mat, seg=28, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=seg, radius=r, depth=l, location=(x, y, z), rotation=AX[axis])
    else: bpy.ops.mesh.primitive_cone_add(vertices=seg, radius1=r, radius2=r2, depth=l, location=(x, y, z), rotation=AX[axis])
    o = bpy.context.object
    for p in o.data.polygons: p.use_smooth = len(p.vertices) == 4
    return finish(o, mat)
def beam(a, b, r, mat='truss'):
    a, b = np.array(a, float), np.array(b, float); d = b - a; l = np.linalg.norm(d); from mathutils import Vector
    q = Vector(d).to_track_quat('Z', 'Y'); bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=r, depth=l, location=tuple((a + b) / 2), rotation=q.to_euler()); return finish(bpy.context.object, mat)

def module(x, l, r, mat='white', y=0, z=0, axis='x'):
    d = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[axis]; cyl(x, y, z, r, l - 1.2, axis, mat)
    for s in (-1, 1):
        c = s * (l / 2 - .3); o = cyl(x + d[0] * c, y + d[1] * c, z + d[2] * c, r, .6, axis, mat, r2=r * .62)
        if s < 0: o.rotation_euler = [a + (math.pi if i == (1 if axis == 'x' else 0) else 0) for i, a in enumerate(o.rotation_euler)]
    for k in range(-1, 2):   # shield seams
        c = k * (l - 2) / 3; cyl(x + d[0] * c, y + d[1] * c, z + d[2] * c, r + .05, .18, axis, 'truss')

def iss():
    reset()
    # Russian segment, aft (-x); US, European and Japanese modules forward
    module(-24.0, 13.1, 2.0); module(-10.8, 12.6, 2.0)                       # Zvezda, Zarya
    module(-1.6, 5.5, 2.25); module(5.6, 8.5, 2.15); module(13.4, 6.7, 2.2)   # Unity, Destiny, Harmony
    module(13.4, 6.9, 2.24, y=-7.0, axis='y'); module(13.4, 11.2, 2.2, y=9.2, axis='y')  # Columbus, Kibo
    module(15.0, 4.0, 2.2, y=9.0, z=4.4, axis='z'); box(13.4, 18.0, -.9, 5.4, 5.0, 3.2, 'white', bevel=.12)  # Kibo store, exposed deck
    module(-1.6, 6.7, 2.2, y=-5.7, axis='y'); module(-1.6, 5.5, 2.0, y=5.4, axis='y')      # Tranquility, Quest
    module(-23.5, 13.0, 2.0, z=-8.4, axis='z'); module(-7.0, 5.6, 1.7, z=-4.9, axis='z')   # Nauka, Rassvet
    cyl(-1.6, -7.4, -2.7, 1.45, 1.2, 'z', 'dark', 7, r2=1.05)                             # Cupola
    cyl(17.9, 0, 0, 1.2, 2.4, 'x', 'white'); cyl(21.4, 0, 0, 2.0, 4.6, 'x', 'white', r2=1.0)   # docking adapter, visiting capsule
    cyl(-33.8, 0, 0, 1.35, 6.2, 'x', 'dark'); cyl(-38.0, 0, 0, 1.0, 2.2, 'x', 'gold')      # visiting cargo ship
    for s in (-1, 1): box(-26.0, s * 9.0, 0, 3.4, 12.6, .08, 'panel'); beam((-26, s * 2, 0), (-26, s * 15, 0), .09)   # Zvezda arrays
    for s in (-1, 1): box(-34.0, s * 4.6, 0, 1.6, 5.6, .06, 'panel')
    # integrated truss: 109 m, a real lattice
    TX, TZ, W = 1.0, 6.0, 2.1; beam((-1.6 + 2.6, 0, 2.0), (TX, 0, TZ - W), .5)
    L = 54.5; n = 36; ys = np.linspace(-L, L, n + 1); C = [(-W, -W * .8), (W, -W * .8), (W, W * .8), (-W, W * .8)]
    for cx, cz in C: beam((TX + cx, -L, TZ + cz), (TX + cx, L, TZ + cz), .14)
    for i, y in enumerate(ys):
        for k in range(4):
            a, b = C[k], C[(k + 1) % 4]; beam((TX + a[0], y, TZ + a[1]), (TX + b[0], y, TZ + b[1]), .09)
            if i < n: beam((TX + a[0], y, TZ + a[1]), (TX + b[0], ys[i + 1], TZ + b[1]), .07)
    for y in (-33, -17, -6, 6, 17, 33): box(TX, y, TZ, 3.0, 5.5, 2.4, 'gold' if abs(y) == 6 else 'white', bevel=.1)
    # eight array wings, 4 on each side, two blankets each
    for s in (-1, 1):
        for y in (s * 36.5, s * 51.5):
            cyl(TX, y, TZ, .9, 2.6, 'y', 'truss', 16)
            for d in (-1, 1):
                x0 = TX + d * 3.6; beam((TX, y, TZ), (TX + d * 38.4, y, TZ), .22)
                for q in (-1, 1): 
                    box(x0 + d * 17.4, y + q * 3.0, TZ, 34.0, 4.9, .05, 'panel')
                    for k in range(18): box(x0 + d * (1.4 + k * 1.93), y + q * 3.0, TZ, .1, 4.9, .09, 'gold')
                box(x0 + d * .1, y, TZ, .5, 11.4, .5, 'truss'); box(x0 + d * 34.7, y, TZ, .4, 11.4, .3, 'truss')
    # heat radiators, hanging aft and Earthward
    for y in (-13.5, 13.5):
        for k in (-1, 0, 1): box(TX - 13.5, y + k * 3.9, TZ - 1.2, 23, 3.4, .08, 'radiator'); beam((TX, y + k * 3.9, TZ - 1.2), (TX - 25, y + k * 3.9, TZ - 1.2), .08)
    for y in (-42, 42): box(TX, y, TZ - 8.5, 3.2, .08, 12.5, 'radiator')
    # robotic arm
    p = [(6, 2, 8.5), (9.5, 5, 13.5), (15.5, 3.5, 11.5), (17, 2.5, 7.5)]
    for a, b in zip(p, p[1:]): beam(a, b, .19, 'white')
    for q in p: bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=.36, location=q); finish(bpy.context.object, 'truss')

def ground():
    """80 x 80 m around the viewer, finer near the middle, with a crater-count slope of about -2 and scattered rocks."""
    reset(); rnd = random.Random(1969); N = 200; g = np.linspace(-1, 1, N + 1); f = np.sign(g) * np.abs(g) ** 2.1 * 160; X, Y = np.meshgrid(f, f, indexing='ij'); Z = np.zeros_like(X)
    for a, w in ((1.8, 90), (.7, 37), (.18, 11)):
        for _ in range(4): t = rnd.random() * 6.283; Z += a / 4 * np.sin((X * math.cos(t) + Y * math.sin(t)) / w * 6.283 + rnd.random() * 6.283)
    for _ in range(620):
        r = min(26, .35 * (1 - rnd.random()) ** (-1 / 1.9)); R = 150 * math.sqrt(rnd.random()) if r > 1.5 else 34 * rnd.random() ** .8 + 1.2; t = rnd.random() * 6.283; cx, cy = R * math.cos(t), R * math.sin(t)
        if math.hypot(cx, cy) < r * 1.5: continue
        d = np.hypot(X - cx, Y - cy) / r; age = rnd.random() * .75 + .25; Z += np.where(d < 1, (d ** 2 - 1) * .2 * r * 2 * age + .06 * r * age, .06 * r * age * np.exp(-((d - 1) * 2.6)))
    Z -= Z[N // 2, N // 2]; vs = [(float(X[i, j]), float(Y[i, j]), float(Z[i, j])) for i in range(N + 1) for j in range(N + 1)]; fs = [(i * (N + 1) + j, (i + 1) * (N + 1) + j, (i + 1) * (N + 1) + j + 1, i * (N + 1) + j + 1) for i in range(N) for j in range(N)]
    me = bpy.data.meshes.new('g'); me.from_pydata(vs, [], fs); me.update(); ob = bpy.data.objects.new('ground', me); bpy.context.collection.objects.link(ob); finish(ob, 'ground')
    for p in me.polygons: p.use_smooth = True
    for _ in range(130):
        r = .05 * (1 - rnd.random()) ** (-1 / 2.2); r = min(r, 1.1); R = 2.5 + 40 * rnd.random() ** 1.4; t = rnd.random() * 6.283; x, y = R * math.cos(t), R * math.sin(t); i = int(np.argmin(abs(f - x))); j = int(np.argmin(abs(f - y)))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2 if r > .25 else 1, radius=r, location=(x, y, float(Z[i, j]) + r * .25)); o = bpy.context.object
        for v in o.data.vertices: v.co *= .72 + .5 * rnd.random()
        o.scale = (1, .8 + .3 * rnd.random(), .62); finish(o, 'ground')

def export(path):
    dg = bpy.context.evaluated_depsgraph_get(); P, Nn, C, I = [], [], [], []
    for ob in bpy.context.scene.objects:
        if ob.type != 'MESH': continue
        ev = ob.evaluated_get(dg); me = ev.to_mesh(); me.transform(ob.matrix_world); me.calc_loop_triangles(); c = COL[ob.data.materials[0].name]; seen = {}
        for t in me.loop_triangles:
            for li in t.loops:
                l = me.loops[li]; n = me.corner_normals[li].vector; k = (l.vertex_index, round(n[0], 2), round(n[1], 2), round(n[2], 2))
                if k not in seen: seen[k] = len(P); P.append(tuple(me.vertices[l.vertex_index].co)); Nn.append(tuple(n)); C.append(c)
                I.append(seen[k])
        ev.to_mesh_clear()
    P = np.array(P, 'f4'); lo, hi = P.min(0), P.max(0); q = np.round((P - lo) / (hi - lo) * 65535).astype('<u2'); v = np.zeros(len(P), dtype=[('p', '<u2', 3), ('n', 'i1', 3), ('c', 'u1')]); v['p'] = q; v['n'] = np.clip(np.round(np.array(Nn) * 127), -127, 127); v['c'] = C; b = v.tobytes(); b += b'\0' * (-len(b) % 4)
    with open(path, 'wb') as fo: fo.write(b'SKM1' + struct.pack('<II', len(P), len(I)) + lo.astype('<f4').tobytes() + hi.astype('<f4').tobytes() + b + np.array(I, '<u4').tobytes())
    print(os.path.basename(path), len(P), 'vertices', len(I) // 3, 'triangles', os.path.getsize(path), 'bytes', 'size', np.round(hi - lo, 1))

def render(path, eye, at, lens=35):
    from mathutils import Vector
    s = bpy.context.scene; cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); s.collection.objects.link(cam); cam.location = eye; cam.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = lens; cam.data.clip_end = 2000; s.camera = cam
    L = bpy.data.lights.new('s', 'SUN'); L.energy = 4; lo = bpy.data.objects.new('s', L); lo.rotation_euler = (.9, .5, .3); s.collection.objects.link(lo); s.render.engine = 'CYCLES'; s.cycles.samples = 24; s.cycles.device = 'CPU'; s.render.resolution_x, s.render.resolution_y = 900, 600; s.render.filepath = path; bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    R = '--render' in sys.argv
    iss(); export(os.path.join(OUT, 'iss.bin'));  R and render(os.path.join(ROOT, 'blender', 'preview-iss.png'), (75, -85, 60), (-3, 0, 3), 38)
    ground(); export(os.path.join(OUT, 'moon-ground.bin')); R and render(os.path.join(ROOT, 'blender', 'preview-ground.png'), (0, 0, 1.7), (20, 8, .6), 26)
