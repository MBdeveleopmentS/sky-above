"""Small pictures of satellites for the sky map. Run: python3 blender/build_sats.py [name ...]   (needs the bpy package and Pillow)

Simplified models from published overall dimensions, in metres, seen from below at an angle, as from the ground. +x is the direction of flight and lies to the
right in the picture. They are drawings of the kind of satellite, not photographs: rb stands for every rocket stage, sat and eo for satellites with no model of their own.
Writes img/s/<name>.webp, square with a transparent ground, and prints how many metres the picture's side spans (SAT_M in sky.js).
"""
import bpy, math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import build_assets as B
from build_assets import box, cyl, beam, module, finish, reset
OUT = os.path.join(B.ROOT, 'img', 's'); os.makedirs(OUT, exist_ok=True)

def wing(x0, y0, z, dx, dy, n, tilt=0):
    """A solar array: blanket, frame and cell lines."""
    c = [box(x0 + dx / 2, y0 + dy / 2, z, abs(dx), abs(dy), .05, 'panel')]; lng = abs(dy) > abs(dx)
    for k in range(n + 1): t = k / n; box(x0 + (dx / 2 if lng else dx * t), y0 + (dy * t if lng else dy / 2), z, abs(dx) if lng else .05, .05 if lng else abs(dy), .09, 'gold')
    for k in (0, .5, 1): box(x0 + (dx * k if lng else dx / 2), y0 + (dy / 2 if lng else dy * k), z, .07 if lng else abs(dx), abs(dy) if lng else .07, .1, 'truss')
def css():
    reset(); module(-6.5, 10.5, 2.1); module(2.2, 7.4, 1.45); bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=1.5, location=(7.0, 0, 0)); finish(bpy.context.object, 'white')
    for s in (-1, 1):
        module(7.0, 17.0, 2.1, y=s * 10.2, axis='y'); beam((7, s * 18, 0), (7, s * 21.5, 0), .45)
        for d in (-1, 1): wing(7 + d * 1.6, s * 19.0, .2, d * 25.0, s * 4.6, 16)
        for d in (-1, 1): wing(.5 + d * .2 - 1.0, s * 1.6, 1.4, d * 1.9, s * 10.5, 8)
    cyl(10.2, 0, 0, 1.4, 3.4, 'x', 'dark'); cyl(12.8, 0, 0, 1.25, 1.8, 'x', 'white', r2=.8); cyl(-15.8, 0, 0, 1.65, 7.5, 'x', 'white')
    for s in (-1, 1): wing(-18.6, s * 1.7, 0, 2.2, s * 6.0, 6); wing(8.6, s * 1.4, 0, 1.8, s * 5.2, 5)
    cyl(7.0, 0, -4.6, 1.4, 6.0, 'z', 'white')
def hst():
    reset(); cyl(-3.9, 0, 0, 2.13, 5.2, 'x', 'white', 40); cyl(2.6, 0, 0, 1.55, 7.8, 'x', 'white', 40); cyl(6.6, 0, 0, 1.62, .25, 'x', 'truss', 40)
    for k in (-6.2, -5.0, -3.6, -2.2, -1.2): cyl(k, 0, 0, 2.17, .1, 'x', 'truss', 40)
    for k in (.6, 2.4, 4.2): cyl(k, 0, 0, 1.59, .1, 'x', 'truss', 40)
    cyl(6.52, 0, 0, 1.45, .3, 'x', 'dark', 40); o = cyl(7.6, 0, 2.1, 1.55, .1, 'z', 'white', 40); o.rotation_euler = (0, -.75, 0)
    for s in (-1, 1): beam((.2, s * 1.4, 0), (.2, s * 3.2, 0), .12); wing(-1.1, s * 2.7, 0, 2.65, s * 7.1, 8)
    for s in (-1, 1): beam((-1.0, 0, s * 1.4), (1.8, 0, s * 4.4), .08); o = cyl(1.9, 0, s * 4.6, .65, .15, 'z', 'white')
def eo():
    reset(); box(0, 0, 0, 9.5, 2.7, 2.6, 'gold', bevel=.15); box(-3.2, 0, 1.35, 2.6, 2.4, .15, 'white'); box(3.4, 0, -1.5, 2.2, 2.2, .7, 'white', bevel=.1); cyl(.6, 0, -1.7, .75, .9, 'z', 'dark'); cyl(-2.3, 0, -1.8, .95, .25, 'z', 'white', r2=.35)
    box(-.2, 1.4, 0, 8.4, .12, 1.8, 'radiator'); beam((-3.6, -1.3, 0), (-3.6, -4.4, 0), .12); wing(-5.9, -4.4, 0, 4.6, -13.5, 14); beam((4.7, 0, -.6), (6.6, 0, -1.6), .07); cyl(6.7, 0, -1.7, .5, .15, 'z', 'white')
def sat():
    reset(); cyl(-.4, 0, 0, 1.15, 4.6, 'x', 'white', 32); cyl(2.6, 0, 0, 1.0, 1.6, 'x', 'gold', 32, r2=.6); cyl(-3.1, 0, 0, .8, .9, 'x', 'dark', 24)
    for k in (-1.8, -.4, 1.0): cyl(k, 0, 0, 1.19, .12, 'x', 'truss', 32)
    for s in (-1, 1): beam((-.4, s, 0), (-.4, s * 2.2, 0), .09); wing(-1.5, s * 2.2, 0, 2.2, s * 6.4, 7)
    cyl(.7, 0, -1.6, .7, .2, 'z', 'white', 24, r2=.3); beam((.7, 0, -1.0), (.7, 0, -1.6), .08); beam((-2, 0, -1), (-2.8, .4, -2.8), .04)
def star():
    reset(); box(0, 0, 0, 4.1, 2.7, .22, 'white', bevel=.05)
    for k in (-1.3, 0, 1.3): box(k, 0, -.15, 1.1, 2.3, .08, 'radiator')
    for s in (-1, 1): beam((0, s * 1.3, 0), (0, s * 2.4, 0), .1); wing(-2.0, s * 2.4, 0, 4.0, s * 10.6, 12)
def rb():
    reset(); cyl(.6, 0, 0, 1.95, 7.2, 'x', 'white', 48); cyl(4.7, 0, 0, 1.95, 1.0, 'x', 'white', 48, r2=1.4); cyl(5.3, 0, 0, 1.1, .5, 'x', 'dark', 32); cyl(-3.3, 0, 0, 1.96, .7, 'x', 'dark', 48)
    for k in (-2.4, .5, 3.4): cyl(k, 0, 0, 1.99, .12, 'x', 'truss', 48)
    cyl(-4.4, 0, 0, 1.15, 2.0, 'x', 'dark', 40, r2=.45)
    for s in (-1, 1): cyl(-3.9, s * 1.35, 0, .32, .9, 'x', 'truss', 20)
def ball():
    reset(); bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=1.08); o = bpy.context.object
    for n in ('white', 'panel', 'radiator'): o.data.materials.append(bpy.data.materials[n])
    for i, p in enumerate(o.data.polygons): p.material_index = (i * 7919) % 3
def iss(): B.iss()
SIZE = {'iss': 122, 'css': 62, 'hst': 21, 'eo': 24, 'sat': 18, 'star': 29, 'rb': 13, 'ball': 2.4}; PX = {'iss': 1024, 'css': 768}

def shoot(name):
    s = bpy.context.scene; m = SIZE[name] * 1.25; at = Vector({'iss': (-3, 0, 2), 'css': (0, 0, 0), 'eo': (-.5, -7.5, 0)}.get(name, (0, 0, 0))); cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); s.collection.objects.link(cam); cd.type = 'ORTHO'; cd.ortho_scale = m; cd.clip_end = 2000
    eye = Vector((-.22, .50, -.84)).normalized(); cam.location = at + eye * 300; f = -eye; right = (Vector((1, 0, 0)) - f * f.x).normalized(); up = right.cross(f); from mathutils import Matrix
    cam.rotation_euler = Matrix((right, up, -f)).transposed().to_euler(); s.camera = cam
    for d, e, a in (((-.75, .75, -.42), 2.6, .01), ((.8, -.5, -.6), .55, .4), ((0, 0, 1), .4, .5)):
        L = bpy.data.lights.new('s', 'SUN'); L.energy = e; L.angle = a; lo = bpy.data.objects.new('s', L); lo.rotation_euler = Vector(d).to_track_quat('Z', 'Y').to_euler(); s.collection.objects.link(lo)
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.5, .62, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .3
    for n, c, r, me in (('panel', (.035, .06, .19), .28, .2), ('gold', (.80, .50, .16), .35, .6), ('truss', (.62, .62, .60), .45, .3), ('white', (.86, .86, .84), .5, 0), ('radiator', (.93, .93, .92), .4, 0), ('dark', (.07, .07, .08), .4, .3)):
        b = bpy.data.materials[n].node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = me
    r = s.render; r.engine = 'CYCLES'; s.cycles.samples = 48; s.cycles.use_denoising = True; s.cycles.device = 'CPU'; r.film_transparent = True; r.resolution_x = r.resolution_y = int(PX.get(name, 384) * 1.5); r.image_settings.color_mode = 'RGBA'; s.view_settings.view_transform = 'Standard'; r.filepath = '/tmp/sat-%s.png' % name; bpy.ops.render.render(write_still=True)
    from PIL import Image
    i = Image.open(r.filepath); b = i.getbbox(); q = int(max(b[2] - b[0], b[3] - b[1]) * 1.04) + 2; x, y = (b[0] + b[2] - q) // 2, (b[1] + b[3] - q) // 2; span = m * q / i.width; z = PX.get(name, 384)
    i.crop((x, y, x + q, y + q)).resize((z, z), Image.LANCZOS).save(os.path.join(OUT, name + '.webp'), quality=86, method=6); print('SPAN', name, round(span, 1))
if __name__ == '__main__':
    for n in sys.argv[1:] or SIZE: globals()[n](); shoot(n)
