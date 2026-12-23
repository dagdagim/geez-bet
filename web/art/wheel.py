"""Path-traces the Spin wheel with Blender's Cycles, seen from straight above.  python wheel.py <bowl|rotor|both> [draft]
The bowl stands still. The rotor, with the pockets and numbers, turns on top of it in the browser, so it is lit evenly
from above and looks right at any angle. World is in metres: the wheel is 0.86 m across, centred on the origin."""
import bpy, bmesh, math, sys, os
HERE = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/')
OUT = HERE + '/render/'
os.makedirs(OUT, exist_ok=True)
DRAFT = 'draft' in sys.argv
SHOTS = ['bowl', 'rotor'] if 'both' in sys.argv else [a for a in sys.argv[1:] if a in ('bowl', 'rotor')]
SIZE = 512 if DRAFT else 2048        # pixels across: big enough for a full-screen wheel on a sharp screen
SCALE = 0.88                          # metres across the picture

WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
RED = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
STEP = 2 * math.pi / len(WHEEL)      # pocket i is centred i*STEP clockwise from the top of the picture

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.use_denoising = True
try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
sc.cycles.filter_width = 1.0        # a narrower pixel filter than the 1.5 default: crisper edges and numbers
sc.cycles.max_bounces = 6; sc.cycles.glossy_bounces = 4; sc.cycles.sample_clamp_indirect = 6
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Medium High Contrast'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.render.resolution_x = sc.render.resolution_y = SIZE

# ---------------------------------------------------------------- materials
def mat(name, color, rough=.4, metal=0., coat=0., emit=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat: b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .06
    if emit: b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = emit
    return m

def wood(name, dark, light, rough=.35, scale=55.):
    """Lacquered wood, turned on a lathe: soft grain rings round the centre with fine pores, under a clear coat. Low
    contrast, so it reads as polished wood and not as a pattern."""
    m = mat(name, dark, rough, coat=1.)
    nt = m.node_tree; b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    co = nt.nodes.new('ShaderNodeTexCoord')
    grain = nt.nodes.new('ShaderNodeMapping'); grain.inputs['Scale'].default_value = (1, 14, 1)   # streaks run along y
    wave = nt.nodes.new('ShaderNodeTexWave'); wave.wave_type = 'RINGS'; wave.rings_direction = 'Z'
    wave.inputs['Scale'].default_value = scale * 1.6; wave.inputs['Distortion'].default_value = .9
    wave.inputs['Detail'].default_value = 2; wave.inputs['Detail Scale'].default_value = 1.5
    pores = nt.nodes.new('ShaderNodeTexNoise'); pores.inputs['Scale'].default_value = 900; pores.inputs['Detail'].default_value = 2
    mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'FLOAT'; mix.inputs[0].default_value = .18
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position = .05; ramp.color_ramp.elements[1].position = 1.
    soft = lambda f: tuple(d + (l - d) * f for d, l in zip(dark, light))  # the grain only faintly darker or lighter
    ramp.color_ramp.elements[0].color = (*soft(.3), 1); ramp.color_ramp.elements[1].color = (*soft(.7), 1)
    nt.links.new(co.outputs['Object'], wave.inputs['Vector'])
    nt.links.new(co.outputs['Object'], grain.inputs['Vector']); nt.links.new(grain.outputs['Vector'], pores.inputs['Vector'])
    nt.links.new(wave.outputs['Fac'], mix.inputs[2]); nt.links.new(pores.outputs['Fac'], mix.inputs[3])
    nt.links.new(mix.outputs[0], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    return m

CHROME = mat('chrome', (.92, .92, .94), .08, 1.)
BRASS = mat('brass', (.95, .72, .38), .18, 1.)
MAHOGANY = wood('mahogany', (.075, .018, .008), (.22, .065, .025), .3)
MAPLE = wood('maple', (.16, .075, .03), (.30, .16, .07), .22, 30.)
WALNUT = wood('walnut', (.035, .016, .008), (.11, .05, .022), .3, 70.)
RED_M = mat('red', (.48, .012, .014), .3, coat=.8)
BLACK_M = mat('black', (.012, .012, .014), .3, coat=.8)
GREEN_M = mat('green', (.0, .2, .055), .3, coat=.8)
INK = mat('ink', (.97, .96, .92), .35, coat=.5, emit=.35)   # a little glow keeps the numbers clean white
SHADOW = mat('gap', (.006, .005, .005), .9)

def pocket_mat(n): return GREEN_M if n == 0 else RED_M if n in RED else BLACK_M

# ---------------------------------------------------------------- shapes
def link(o): sc.collection.objects.link(o); return o
def obj(name, bm, m):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = link(bpy.data.objects.new(name, me)); o.data.materials.append(m); return o

def lathe(name, profile, m, segs=256):
    """Turns a profile of (radius, height) points about the centre."""
    bm = bmesh.new(); rings = []
    for r, z in profile:
        rings.append([bm.verts.new((r * math.sin(2 * math.pi * k / segs), r * math.cos(2 * math.pi * k / segs), z)) for k in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    return obj(name, bm, m)

def sector(name, r0, r1, a0, a1, z0, z1, m, segs=10, thick=.004):
    """A slab between two radii and two angles, its top sloping from z0 at r0 to z1 at r1."""
    bm = bmesh.new(); top, bot = [], []
    for k in range(segs + 1):
        a = a0 + (a1 - a0) * k / segs
        for r, z, lst in ((r0, z0, top), (r1, z1, top), (r0, z0 - thick, bot), (r1, z1 - thick, bot)):
            lst.append(bm.verts.new((r * math.sin(a), r * math.cos(a), z)))
    for k in range(segs):
        i, j = 2 * k, 2 * k + 2
        bm.faces.new((top[i], top[j], top[j + 1], top[i + 1]))
        bm.faces.new((bot[i + 1], bot[j + 1], bot[j], bot[i]))
        bm.faces.new((top[i + 1], top[j + 1], bot[j + 1], bot[i + 1]))
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bm.faces.new((top[0], top[1], bot[1], bot[0])); bm.faces.new((bot[-1], bot[-2], top[-2], top[-1]))
    return obj(name, bm, m)

def box(name, size, loc, rot_z, m, bevel=.0008):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    o = obj(name, bm, m); o.scale = size; o.location = loc; o.rotation_euler[2] = rot_z
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
    return o

def cylinder(name, r, z0, z1, m, loc=(0, 0), rot=None, segs=48):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=z1 - z0)
    o = obj(name, bm, m); o.location = (loc[0], loc[1], (z0 + z1) / 2)
    if rot: o.rotation_euler = rot
    return o

def sphere(name, r, loc, m):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=r)
    o = obj(name, bm, m); o.location = loc; return o

def text(name, s, loc, size, rot_z, m):
    cu = bpy.data.curves.new(name, 'FONT'); cu.body = s; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
    cu.extrude = .0004
    o = link(bpy.data.objects.new(name, cu)); o.location = loc; o.rotation_euler[2] = rot_z; o.data.materials.append(m)
    return o

# ---------------------------------------------------------------- the bowl, which stands still
bowl = []
bowl.append(lathe('rim', [(.44, 0), (.44, .062), (.437, .07), (.43, .074), (.418, .074), (.409, .07), (.405, .066)], MAHOGANY))
bowl.append(lathe('track', [(.405, .066), (.39, .0635), (.37, .06), (.348, .057)], MAPLE))
bowl.append(lathe('apron', [(.348, .057), (.33, .052), (.305, .043), (.285, .035), (.276, .031)], WALNUT))
bowl.append(lathe('lip', [(.276, .031), (.274, .028), (.274, .0)], BRASS))
bowl.append(lathe('well', [(.274, .0), (.0, .0)], SHADOW, segs=128))
for k in range(8):                                          # diamonds that knock the ball about, upright and flat in turn
    a = k * math.pi / 4 + math.pi / 8; r = .318; z = .047
    upright = k % 2 == 0
    d = box(f'diamond{k}', (.011, .024, .007) if upright else (.024, .011, .007), (r * math.sin(a), r * math.cos(a), z + .003), -a, CHROME, .0015)
    d.rotation_euler[0] = math.radians(8)
    bowl.append(d)

# ---------------------------------------------------------------- the rotor, which turns
rotor = []
R_NUM0, R_NUM1 = .218, .268                                 # number ring
R_POC0, R_POC1 = .17, .214                                  # pockets
for i, n in enumerate(WHEEL):
    a0, a1 = i * STEP - STEP / 2, i * STEP + STEP / 2
    rotor.append(sector(f'num{i}', R_NUM0, R_NUM1, a0, a1, .024, .021, pocket_mat(n)))
    rotor.append(sector(f'pocket{i}', R_POC0, R_POC1, a0, a1, .012, .010, pocket_mat(n)))
    a = i * STEP; r = (R_NUM0 + R_NUM1) / 2 + .002
    rotor.append(text(f'n{i}', str(n), (r * math.sin(a), r * math.cos(a), .0255), .026, -a, INK))
    # frets between the pockets, and between the numbers
    fa = a0
    rotor.append(box(f'fret{i}', (.0024, R_POC1 - R_POC0 + .004, .014), ((R_POC0 + R_POC1) / 2 * math.sin(fa), (R_POC0 + R_POC1) / 2 * math.cos(fa), .018), -fa, CHROME))
    rotor.append(box(f'line{i}', (.0012, R_NUM1 - R_NUM0, .0012), ((R_NUM0 + R_NUM1) / 2 * math.sin(fa), (R_NUM0 + R_NUM1) / 2 * math.cos(fa), .0245), -fa, BRASS, 0))
rotor.append(lathe('pocket-wall-out', [(R_POC1, .010), (R_POC1, .026), (R_NUM0, .026), (R_NUM0, .024)], CHROME))
rotor.append(lathe('pocket-wall-in', [(R_POC0, .010), (R_POC0, .026), (R_POC0 - .004, .027)], CHROME))
rotor.append(lathe('rotor-edge', [(R_NUM1, .021), (R_NUM1 + .002, .0225), (R_NUM1 + .002, .012)], BRASS))
rotor.append(lathe('cone', [(R_POC0 - .004, .027), (.15, .03), (.12, .036), (.09, .043), (.06, .05), (.042, .054), (.036, .056)], MAHOGANY))
rotor.append(lathe('cone-ring', [(.122, .0362), (.118, .0372), (.112, .0382)], BRASS))
# the turret: a spindle with four arms, each with a ball on its end
rotor.append(lathe('turret-foot', [(.036, .056), (.03, .062), (.016, .066), (.012, .07)], CHROME, 96))
rotor.append(cylinder('spindle', .009, .06, .1, CHROME))
rotor.append(sphere('top', .013, (0, 0, .104), CHROME))
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    arm = cylinder(f'arm{k}', .0045, -.03, .03, CHROME, loc=(.03 * math.sin(a), .03 * math.cos(a)), rot=(math.pi / 2, 0, -a))
    arm.location[2] = .086; rotor.append(arm)
    rotor.append(sphere(f'knob{k}', .0085, (.062 * math.sin(a), .062 * math.cos(a), .086), CHROME))

# ---------------------------------------------------------------- light and camera
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs[0].default_value = (.035, .03, .028, 1); bg.inputs[1].default_value = 1
def area(loc, size, power, color=(1, .95, .88)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'DISK'; l.size = size; l.energy = power; l.color = color
    o = link(bpy.data.objects.new('a', l)); o.location = loc
    d = -__import__('mathutils').Vector(loc); o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); return o
area((0, 0, 1.6), 1.2, 0.0)                                 # one big soft light straight above, the same all round
# a dim dome all round, seen only in reflections, so that chrome and lacquer have a room to mirror
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=32, radius=4)
dome = obj('dome', bm, mat('room', (.55, .5, .44), 1., emit=.12)); dome.visible_camera = False; dome.visible_shadow = False
for k in range(12):                                         # a ring of lamps, for the shine on the chrome and lacquer
    a = 2 * math.pi * k / 12
    area((1.2 * math.sin(a), 1.2 * math.cos(a), 1.1), .5, 4)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = SCALE
c = link(bpy.data.objects.new('c', cam)); c.location = (0, 0, 2); sc.camera = c

for shot in SHOTS:
    for o in bowl: o.hide_render = shot != 'bowl'
    for o in rotor: o.hide_render = shot != 'rotor'
    sc.render.film_transparent = True
    sc.cycles.samples = 32 if DRAFT else 320
    sc.render.filepath = OUT + f'wheel-{shot}.png'
    bpy.ops.render.render(write_still=True)
    print('rendered', shot, flush=True)
