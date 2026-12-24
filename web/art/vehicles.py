"""Path-traces the race cars and motorbikes with Blender's Cycles, side on, as the race camera sees them.
python vehicles.py <car|bike> [draft] [mask|rider] [numbers, such as 1,2]   mask: render/car-mask.png, where the wheels show;
rider: render/bike-rider.png, where the rider shows, for vehicles_real.py
Writes render/car-N.png or render/bike-N.png for each number, and render/car.json or bike.json: where the wheels are in the
picture, for the browser to turn them. World is in metres: x is the way they race, y is away from the camera, z is up."""
import bpy, bmesh, math, sys, os, json
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
HERE = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/')
OUT = HERE + '/render/'; os.makedirs(OUT, exist_ok=True)
KIND = sys.argv[1]; DRAFT = 'draft' in sys.argv; MASK = 'mask' in sys.argv; RIDER = 'rider' in sys.argv
NUMBERS = next((list(map(int, a.split(','))) for a in sys.argv[2:] if a[0].isdigit()), list(range(1, 16)))

# number: main colour, second colour, and the colour of the number on its white disc
LIVERY = {
    1: ((.62, .015, .02), (.95, .95, .95), (.0, .0, .0)),
    2: ((.012, .07, .42), (.95, .62, .02), (.0, .0, .0)),
    3: ((.86, .86, .86), (.02, .04, .2), (.0, .0, .0)),
    4: ((.012, .012, .014), (.75, .6, .08), (.0, .0, .0)),
    5: ((.9, .24, .0), (.02, .02, .025), (.0, .0, .0)),
    6: ((.02, .30, .09), (.95, .95, .95), (.0, .0, .0)),
    7: ((.89, .54, .0), (.02, .02, .025), (.0, .0, .0)),          # yellow and black
    8: ((.105, .023, .33), (.95, .95, .95), (.0, .0, .0)),        # purple and white
    9: ((.75, .03, .25), (.02, .02, .025), (.0, .0, .0)),         # pink and black
    10: ((.08, .46, .8), (.95, .95, .95), (.0, .0, .0)),          # sky blue and white
    11: ((.195, .007, .018), (.75, .6, .08), (.0, .0, .0)),       # maroon and gold
    12: ((.004, .255, .255), (.95, .95, .95), (.0, .0, .0)),      # teal and white
    13: ((.26, .6, .01), (.02, .02, .025), (.0, .0, .0)),         # lime and black
    14: ((.48, .5, .54), (.62, .015, .02), (.0, .0, .0)),         # silver and red
    15: ((.007, .017, .073), (.62, .015, .02), (.0, .0, .0)),     # navy and red
}

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.use_denoising = True
try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
sc.cycles.filter_width = 1.0
sc.cycles.max_bounces = 8; sc.cycles.glossy_bounces = 5; sc.cycles.transparent_max_bounces = 8; sc.cycles.sample_clamp_indirect = 8
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
sc.render.film_transparent = True

# ---------------------------------------------------------------- materials
def mat(name, color, rough=.4, metal=0., coat=0., emit=0., ior=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat: b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .03
    if emit: b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = emit
    if ior: b.inputs['IOR'].default_value = ior
    return m
def paint(name, color, metal=.25): return mat(name, color, .32, metal, coat=1.)
def leather(name, base, areas=()):
    """Matt racing leather with a fine grain and soft folds. `areas` colours parts of it, by where they are on the rider:
    (colour, [(x from, x to, |y| from, z from, z to), ...]), each a sewn-on panel."""
    m = mat(name, base, .55, coat=.12); nt = m.node_tree; N = nt.nodes; L = nt.links
    b = next(n for n in N if n.type == 'BSDF_PRINCIPLED'); tc = N.new('ShaderNodeTexCoord')
    grain = N.new('ShaderNodeTexNoise'); grain.inputs['Scale'].default_value = 160; grain.inputs['Detail'].default_value = 6
    folds = N.new('ShaderNodeTexNoise'); folds.inputs['Scale'].default_value = 7; folds.inputs['Detail'].default_value = 2
    for t in (grain, folds): L.new(tc.outputs['Object'], t.inputs['Vector'])
    b1 = N.new('ShaderNodeBump'); b1.inputs['Strength'].default_value = .06
    b2 = N.new('ShaderNodeBump'); b2.inputs['Strength'].default_value = .3
    L.new(grain.outputs['Fac'], b1.inputs['Height']); L.new(folds.outputs['Fac'], b2.inputs['Height'])
    L.new(b1.outputs['Normal'], b2.inputs['Normal']); L.new(b2.outputs['Normal'], b.inputs['Normal'])
    xyz = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Object'], xyz.inputs[0])
    def op(kind, a, v):
        n = N.new('ShaderNodeMath'); n.operation = kind; L.new(a, n.inputs[0])
        if isinstance(v, (int, float)): n.inputs[1].default_value = v
        else: L.new(v, n.inputs[1])
        return n.outputs[0]
    ay = op('ABSOLUTE', xyz.outputs[1], 0)
    rgb = N.new('ShaderNodeRGB'); rgb.outputs[0].default_value = (*base, 1); colour = rgb.outputs[0]
    for col, boxes in areas:
        mask = None
        for x0, x1, y0, z0, z1 in boxes:
            k = op('MULTIPLY', op('MULTIPLY', op('GREATER_THAN', xyz.outputs[0], x0), op('LESS_THAN', xyz.outputs[0], x1)),
                   op('MULTIPLY', op('GREATER_THAN', ay, y0), op('MULTIPLY', op('GREATER_THAN', xyz.outputs[2], z0), op('LESS_THAN', xyz.outputs[2], z1))))
            mask = k if mask is None else op('MAXIMUM', mask, k)
        mix = N.new('ShaderNodeMix'); mix.data_type = 'RGBA'; L.new(mask, mix.inputs[0]); L.new(colour, mix.inputs[6])
        mix.inputs[7].default_value = (*col, 1); colour = mix.outputs[2]
    L.new(colour, b.inputs['Base Color'])
    return m
GLASS = mat('glass', (.006, .008, .012), .03, coat=1., ior=1.5)
RUBBER = mat('rubber', (.018, .018, .019), .82)
TREAD = mat('tread', (.025, .025, .027), .6)                       # a slick, worn smooth and a little shiny
CARBON = mat('carbon', (.02, .021, .024), .28, coat=.6)
RIM = mat('rim', (.08, .08, .085), .3, 1.)
RIM_LIP = mat('rimlip', (.7, .7, .72), .18, 1.)
DISC = mat('disc', (.35, .34, .33), .45, 1.)
CHROME = mat('chrome', (.9, .9, .92), .08, 1.)
WHITE = mat('white', (.92, .92, .9), .35, coat=.8)
BLACK = mat('black', (.012, .012, .014), .4)
RED_LAMP = mat('tail', (.55, .01, .01), .15, coat=1., emit=.6)
HEAD_LAMP = mat('head', (.85, .87, .9), .05, coat=1., emit=.4)

# ---------------------------------------------------------------- shapes
def link(o): sc.collection.objects.link(o); return o
def from_bm(name, bm, m, smooth=True):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = smooth
    o = link(bpy.data.objects.new(name, me))
    for x in (m if isinstance(m, list) else [m]): o.data.materials.append(x)
    return o

def slab(name, outline, y0, y1, m, bevel=.04, segments=4, glass_slopes=None):
    """A flat outline in x and z, given thickness from y0 to y1, with rounded edges. `glass_slopes`: faces that lean
    forward or back more than this become glass, as a windscreen does."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, y0, z)) for x, z in outline]
    face = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    for v in [e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)]: v.co.y = y1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if glass_slopes is not None:
        for f in bm.faces:
            if abs(f.normal.y) < .5 and abs(f.normal.x) > glass_slopes: f.material_index = 1
    o = from_bm(name, bm, [m, GLASS] if glass_slopes is not None else m)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = segments; b.limit_method = 'ANGLE'
        b.angle_limit = math.radians(25); b.harden_normals = True
    return o

def flat(name, outline, y, m, lift=0.):
    """A thin shape lying on a side, such as a window or a stripe: an outline in x and z at depth y."""
    bm = bmesh.new(); bm.faces.new([bm.verts.new((x, y - lift, z)) for x, z in outline])
    return from_bm(name, bm, m, smooth=False)

def arc(cx, cz, r, a0, a1, n=16):
    return [(cx + r * math.cos(a0 + (a1 - a0) * k / n), cz + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]

def lathe_y(name, profile, m, segs=96, at=(0, 0, 0)):
    """Turns a profile of (radius, y) points about an axis along y."""
    bm = bmesh.new(); rings = []
    for r, y in profile:
        rings.append([bm.verts.new((at[0] + r * math.cos(2 * math.pi * k / segs), at[1] + y, at[2] + r * math.sin(2 * math.pi * k / segs))) for k in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs): bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    return from_bm(name, bm, m)

def box(name, x0, x1, y0, y1, z0, z1, m, bevel=0.):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    o = from_bm(name, bm, m, smooth=False); o.scale = (x1 - x0, y1 - y0, z1 - z0); o.location = ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 3
    return o

def cyl_y(name, r, y0, y1, m, at, segs=48):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=y1 - y0)
    o = from_bm(name, bm, m); o.rotation_euler[0] = math.pi / 2; o.location = (at[0], (y0 + y1) / 2, at[1]); return o

def text(s, loc, size, m, align='CENTER', depth=.002):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x = align; cu.align_y = 'CENTER'; cu.extrude = depth
    try: cu.font = bpy.data.fonts.load('C:/Windows/Fonts/arialbd.ttf')
    except Exception: pass
    o = link(bpy.data.objects.new('t', cu)); o.location = loc; o.rotation_euler = (math.pi / 2, 0, 0); o.data.materials.append(m); return o

def disc_y(name, r, y, m, at, segs=64):
    bm = bmesh.new(); bm.faces.new([bm.verts.new((at[0] + r * math.cos(2 * math.pi * k / segs), y, at[1] + r * math.sin(2 * math.pi * k / segs))) for k in range(segs)])
    return from_bm(name, bm, m, smooth=False)

def wheel(name, cx, cz, R, rim_r, width, y_out, spokes, caliper, front=True, disc=.82):
    """A tyre, a spoked rim, the brake disc and its caliper, on the near side, centred at (cx, cz)."""
    parts = []
    y_in = y_out + width
    sh = .028                                                         # rounded shoulders
    parts.append(lathe_y(name + 'tyre', [(rim_r + .005, y_out + .012), (R - sh, y_out), (R - .004, y_out + sh * .6), (R, y_out + sh * 1.4),
                                          (R, y_in - sh * 1.4), (R - .004, y_in - sh * .6), (R - sh, y_in), (rim_r + .005, y_in - .012)], RUBBER, 128, (cx, 0, cz)))
    parts[-1].data.materials.append(TREAD)
    parts.append(lathe_y(name + 'lip', [(rim_r + .006, y_out + .01), (rim_r - .012, y_out + .004), (rim_r - .02, y_out + .03)], RIM_LIP, 96, (cx, 0, cz)))
    parts.append(lathe_y(name + 'barrel', [(rim_r - .02, y_out + .03), (rim_r - .03, y_out + .12), (rim_r - .03, y_in)], RIM, 64, (cx, 0, cz)))
    parts.append(disc_y(name + 'back', rim_r - .03, y_out + .16, BLACK, (cx, cz)))
    parts.append(cyl_y(name + 'disc', rim_r * disc, y_out + .07, y_out + .1, DISC, (cx, cz)))
    a = math.radians(35 if front else 145)                            # the caliper sits behind the wheel's middle
    box(name + 'cal', -.06, .06, y_out + .045, y_out + .085, -.035, .035, caliper, .01).location = (cx + rim_r * (disc - .1) * math.cos(a), y_out + .065, cz + rim_r * (disc - .1) * math.sin(a))
    hub = cyl_y(name + 'hub', rim_r * .22, y_out + .01, y_out + .05, RIM, (cx, cz))
    cyl_y(name + 'nut', rim_r * .1, y_out - .004, y_out + .02, RIM_LIP, (cx, cz), 6)
    for k in range(spokes):                                             # spokes: from the hub to the rim, a pair at a time
        for side in (-1, 1):
            a = 2 * math.pi * k / spokes + side * .07
            bm = bmesh.new()
            r0, r1 = rim_r * .2, rim_r - .018
            w0, w1 = .018, .012
            pts = []
            for r, w, y in ((r0, w0, y_out + .02), (r1, w1, y_out + .02), (r1, w1, y_out + .045), (r0, w0, y_out + .045)):
                pass
            verts = []
            for r, w in ((r0, w0), (r1, w1)):
                for dy in (.018, .05):
                    for s in (-1, 1):
                        p = Vector((r * math.cos(a) - s * w * math.sin(a), 0, r * math.sin(a) + s * w * math.cos(a)))
                        verts.append(bm.verts.new((cx + p.x, y_out + dy + (r - r0) * .06, cz + p.z)))
            bmesh.ops.convex_hull(bm, input=verts)
            o = from_bm(name + 'spoke', bm, RIM, smooth=False); bv = o.modifiers.new('b', 'BEVEL'); bv.width = .003; bv.segments = 2
    return hub

def number_disc(n, at, y, r, ink):
    disc_y('roundel', r, y - .003, WHITE, at)
    text(str(n), (at[0], y - .006, at[1] - r * .02), r * 1.45, mat('ink', ink, .4))

# ---------------------------------------------------------------- the car
def loft(name, stations, shape, m, cap=True):
    """A body lofted through cross-sections. Each station is (x, bottom, top, half width); `shape` is the right half of
    the section as (y, z) in parts of the half width and of the height, from the bottom middle round to the top middle."""
    half = shape + [(-y, z) for y, z in reversed(shape[1:-1])]
    bm = bmesh.new(); rings = []
    for x, zb, zt, w in stations:
        rings.append([bm.verts.new((x, -y * w, zb + z * (zt - zb))) for y, z in half])
    n = len(half)
    for a, b in zip(rings, rings[1:]):
        for k in range(n): bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    if cap:
        bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(name, bm, m)

def smooth_stations(points, xs):
    """Values at each x, from (x, value) points joined smoothly."""
    def at(x):
        for (x0, v0), (x1, v1) in zip(points, points[1:]):
            if x0 <= x <= x1:
                t = (x - x0) / (x1 - x0); t = t * t * (3 - 2 * t); return v0 + (v1 - v0) * t
        return points[0][1] if x < points[0][0] else points[-1][1]
    return [at(x) for x in xs]

def livery_texture(n, main, second, ink):
    """The car's paint, drawn flat in x and z and thrown onto its side, as a GT team paints one: a dark sill, a sweep of
    the second colour from the nose to the tail, a white pinstripe along it, the number on the door and made-up sponsors."""
    from PIL import Image, ImageDraw, ImageFont
    W_, H_ = 3000, 800; X0, X1, Z0, Z1 = -.3, 4.9, 0., 1.4
    px = lambda x, z: ((x - X0) / (X1 - X0) * W_, (1 - (z - Z0) / (Z1 - Z0)) * H_)
    srgb = lambda c: tuple(int(255 * (v ** (1 / 2.2))) for v in c)
    dark = sum(main) < .3
    im = Image.new('RGB', (W_, H_), srgb(main)); d = ImageDraw.Draw(im)
    sweep = [(4.9, .5), (3.3, .62), (2.1, .8), (.9, .9), (-.3, .93), (-.3, .74), (.9, .71), (2.0, .62), (3.2, .44), (4.9, .36)]
    d.polygon([px(*p) for p in sweep], fill=srgb(second))
    line = [px(*p) for p in sweep[5:]]
    d.line(line, fill=(236, 236, 232), width=10)
    d.polygon([px(-.3, 0), px(4.9, 0), px(4.9, .27), px(-.3, .29)], fill=(22, 22, 25))      # the sill, in carbon
    font = lambda s: ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', int(s))
    box = srgb(second) if dark else (18, 18, 20)
    x0, z0, x1, z1 = 1.4, .42, 1.93, .55                                                  # a sponsor at the front of the door
    d.rounded_rectangle([px(x0, z1), px(x1, z0)], 12, fill=box)
    d.text(((px(x0, 0)[0] + px(x1, 0)[0]) / 2, px(0, (z0 + z1) / 2)[1]), 'GREYHOUSE', fill=(240, 240, 236), font=font(48), anchor='mm')
    cx, cz = px(2.45, .56); r = .21 / (Z1 - Z0) * H_
    d.ellipse([cx - r - 8, cz - r - 8, cx + r + 8, cz + r + 8], fill=(18, 18, 20))
    d.ellipse([cx - r, cz - r, cx + r, cz + r], fill=(240, 240, 236))
    d.text((cx, cz + r * .04), str(n), fill=srgb(ink), font=font(r * 1.5), anchor='mm')
    path = OUT + f'livery-{n}.png'; im.save(path); return path, (X0, X1, Z0, Z1)

def painted(name, n, main, second, ink):
    path, (X0, X1, Z0, Z1) = livery_texture(n, main, second, ink)
    m = paint(name, main); nt = m.node_tree; N = nt.nodes
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); im = N.new('ShaderNodeTexImage')
    im.image = bpy.data.images.load(path); im.extension = 'EXTEND'
    mp.inputs['Location'].default_value = (-X0 / (X1 - X0), 0, -Z0 / (Z1 - Z0))
    mp.inputs['Scale'].default_value = (1 / (X1 - X0), 1, 1 / (Z1 - Z0))
    sepx = N.new('ShaderNodeSeparateXYZ'); comb = N.new('ShaderNodeCombineXYZ')
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], sepx.inputs[0])
    nt.links.new(sepx.outputs['X'], comb.inputs['X']); nt.links.new(sepx.outputs['Z'], comb.inputs['Y'])
    nt.links.new(comb.outputs[0], im.inputs['Vector'])
    nt.links.new(im.outputs['Color'], next(n_ for n_ in N if n_.type == 'BSDF_PRINCIPLED').inputs['Base Color'])
    return m

def build_car(n):
    """A GT race car: long and low, a long bonnet and a fastback roof, the arches tight round big wheels on slicks, and
    the aero a real one carries: splitter and dive planes, skirts, a diffuser and a high wing on swan-neck mounts."""
    main, second, ink = LIVERY[n]
    PAINT = painted('paint', n, main, second, ink); PLAIN = paint('plain', main)
    caliper = mat('caliper', (.9, .55, .02) if n != 5 else (.85, .05, .03), .35, coat=.8)
    R, RIM_R, WIDTH = .35, .275, .32
    RX, FX = .95, 3.6                                                  # rear and front axles
    xs = [-.1 + 4.82 * k / 96 for k in range(97)]
    top = smooth_stations([(-.1, .8), (-.05, .93), (.06, .975), (.4, .955), (RX, .985), (1.55, .925), (2.3, .88), (3.0, .86),
                           (FX, .89), (3.98, .8), (4.32, .67), (4.56, .52), (4.72, .34)], xs)
    bottom = smooth_stations([(-.1, .24), (.15, .12), (.5, .09), (4.3, .09), (4.6, .13), (4.72, .2)], xs)
    width = smooth_stations([(-.1, .85), (.3, .95), (RX, 1.), (1.5, .93), (2.4, .92), (3.1, .95), (FX, 1.), (4.3, .96), (4.72, .82)], xs)
    SECTION = [(0, 0), (.72, 0), (.92, .03), (.985, .14), (1., .34), (.995, .5), (.975, .66), (.94, .8), (.87, .92), (.7, .985), (.4, 1.), (0, 1.)]
    body = loft('body', list(zip(xs, bottom, top, width)), SECTION, PAINT)
    for cx in (RX, FX):                                                # wheel arches, cut tight round the tyres, with black liners
        cut = cyl_y('arch', .39, -1.2, 1.2, BLACK, (cx, R), 96)
        b = body.modifiers.new('arch', 'BOOLEAN'); b.object = cut; b.operation = 'DIFFERENCE'; b.solver = 'EXACT'; cut.hide_render = True
        bm = bmesh.new(); segs = 64; rings = []
        for y in (-.95, .95):
            rings.append([bm.verts.new((cx + .385 * math.cos(a), y, R + .385 * math.sin(a))) for a in [math.radians(-20 + 220 * k / segs) for k in range(segs + 1)]])
        for k in range(segs): bm.faces.new((rings[0][k], rings[0][k + 1], rings[1][k + 1], rings[1][k]))
        from_bm('liner', bm, BLACK)
    cx_ = [.42 + 2.94 * k / 48 for k in range(49)]                      # the glasshouse: a fastback, set well back
    ctop = smooth_stations([(.42, .93), (1.0, 1.02), (1.6, 1.12), (2.05, 1.165), (2.45, 1.16), (2.8, 1.08), (3.1, .96), (3.36, .84)], cx_)
    cw = smooth_stations([(.42, .7), (1.2, .76), (2.2, .8), (3.0, .8), (3.36, .78)], cx_)
    cabin = loft('cabin', [(x, .78, t, w) for x, t, w in zip(cx_, ctop, cw)], [(0, 0), (1., 0), (1., .08), (.95, .45), (.86, .78), (.66, .96), (.3, 1.), (0, 1.)], GLASS)
    cabin.data.materials.append(PLAIN)
    for f in cabin.data.polygons:                                       # painted roof, rear pillars and the sill under the glass
        x, y, z = f.center; nz = abs(f.normal.z)
        if z < .9 or (x < 1.45 and nz < .75) or (z > 1.1 and 1.45 < x < 2.55 and nz > .55) or (2.78 < x < 2.86 and nz < .75):
            f.material_index = 1
    # carbon aero: splitter with end plates and dive planes, skirts, a diffuser
    slab('splitter', [(3.98, .055), (4.84, .055), (4.84, .085), (3.98, .095)], -1., 1., CARBON, .008, 2)
    slab('splitter-end', [(4.5, .06), (4.82, .06), (4.8, .2), (4.55, .24)], -1.01, -.985, CARBON, .004, 2)
    for z, x0 in ((.36, 4.42), (.47, 4.36)):
        slab('canard', [(x0, z), (x0 + .26, z - .03), (x0 + .28, z - .015), (x0 + .02, z + .02)], -1.02, -.93, CARBON, .004, 2)
    slab('skirt', [(1.36, .07), (3.2, .07), (3.2, .19), (1.36, .21)], -1.005, -.82, CARBON, .012, 2)
    slab('diffuser', [(-.2, .09), (.4, .09), (.34, .27), (-.1, .32)], -.82, .82, CARBON, .008, 2)
    for y in (-.8, -.4, 0., .4):
        slab('strake', [(-.2, .09), (.25, .09), (.2, .2), (-.18, .3)], y, y + .012, CARBON, .002, 1)
    for x in (1.98, 3.08):                                              # the door's shut lines
        flat('shut', [(x, .24), (x + .012, .24), (x + .012, .86), (x, .86)], -.995, BLACK, .0)
    for k in range(5):                                                  # the vents behind the front wheel
        flat('vent', [(2.92 + k * .045, .38), (2.95 + k * .045, .38), (2.98 + k * .045, .7), (2.95 + k * .045, .7)], -.965, BLACK, .0)
    flat('hook', [(4.52, .17), (4.64, .17), (4.64, .2), (4.52, .2)], -.83, mat('hookc', (.9, .3, .02), .4), .0)
    flat('tail', [(-.08, .78), (.04, .82), (.08, .92), (-.04, .9)], -.86, RED_LAMP, .002)
    flat('head', [(4.16, .64), (4.44, .56), (4.58, .47), (4.46, .6), (4.22, .69)], -.965, HEAD_LAMP, .002)
    slab('mirror-arm', [(2.92, .9), (2.98, .9), (2.98, .97), (2.92, .97)], -.9, -.76, CARBON, .005, 2)
    slab('mirror', [(2.82, .93), (3.08, .94), (3.06, 1.03), (2.86, 1.04)], -1.03, -.89, PLAIN, .025, 3)
    slab('wing', [(-.28, 1.27), (-.02, 1.33), (.26, 1.345), (.33, 1.33), (.0, 1.295)], -.95, .95, CARBON, .006, 2)
    slab('flap', [(.18, 1.355), (.36, 1.39), (.4, 1.385), (.22, 1.35)], -.95, .95, CARBON, .004, 2)
    for y in (-.97, .955): slab('plate', [(-.32, 1.17), (.44, 1.2), (.44, 1.44), (-.32, 1.41)], y, y + .015, CARBON, .004, 2)
    for y in (-.42, .4):                                                # swan-neck mounts: up from the boot lid, over and down onto the wing
        slab('neck', [(.36, .94), (.46, .94), (.42, 1.2), (.3, 1.39), (.18, 1.4), (.2, 1.35), (.3, 1.33), (.36, 1.2)], y, y + .02, CARBON, .004, 2)
    cyl_y('exhaust', .045, -1.03, -.82, CHROME, (1.5, .2)); disc_y('exhaust-hole', .033, -1.031, BLACK, (1.5, .2))
    wheel('rear', RX, R, R, RIM_R, WIDTH, -.985, 10, caliper, False)
    wheel('front', FX, R, R, RIM_R, WIDTH, -.985, 10, caliper, True)
    return {'middle_x': 2.31, 'wheels': [(RX, R, R), (FX, R, R)], 'front': 4.84, 'back': -.32, 'top': 1.44}

# ---------------------------------------------------------------- the motorbike and its rider
def blob(family, parts, m, res=.012):
    """Smooth, joined shapes from metaballs: (kind, from, to, radius) capsules and ('ball', centre, sizes) ellipsoids."""
    mb = bpy.data.metaballs.new(family); mb.resolution = res; mb.render_resolution = res * .6; mb.threshold = .6
    o = link(bpy.data.objects.new(family, mb)); mb.materials.append(m)
    for part in parts:
        if part[0] == 'cap':
            _, a, b, r = part; a, b = Vector(a), Vector(b); e = mb.elements.new(); e.type = 'CAPSULE'
            e.co = (a + b) / 2; e.radius = r; e.size_x = (b - a).length / 2
            e.rotation = Vector((1, 0, 0)).rotation_difference(b - a)
        else:
            _, c, size = part; e = mb.elements.new(); e.type = 'ELLIPSOID'; e.co = c; e.radius = 1.
            e.size_x, e.size_y, e.size_z = size
    return o

def build_bike(n):
    main, second, ink = LIVERY[n]
    PAINT = paint('paint', main); TRIM = paint('trim', second)
    LEATHER = mat('leather', main, .45, coat=.3); LEATHER2 = mat('leather2', second, .45, coat=.3)
    caliper = mat('caliper', (.9, .55, .02), .35, coat=.8)
    RX, FX = .36, 1.78; RR, FR = .315, .3
    # bodywork, lofted, with flat sides and crisp edges as a modern fairing has
    SEC = [(0, 0), (.8, 0), (.97, .07), (1., .42), (.98, .78), (.88, .95), (.5, 1.), (0, 1.)]
    def body(name, pts, m, xs_n=40):
        x0, x1 = pts[0][0], pts[-1][0]; xs = [x0 + (x1 - x0) * k / xs_n for k in range(xs_n + 1)]
        bot = smooth_stations([(x, b) for x, b, t, w in pts], xs); top = smooth_stations([(x, t) for x, b, t, w in pts], xs)
        wid = smooth_stations([(x, w) for x, b, t, w in pts], xs)
        return loft(name, list(zip(xs, bot, top, wid)), SEC, m)
    body('tail', [(.0, .955, 1.0, .03), (.08, .92, 1.0, .07), (.3, .84, .97, .12), (.6, .74, .9, .155)], PAINT)
    body('seat', [(.55, .8, .86, .13), (.75, .8, .855, .15), (.98, .8, .87, .16)], mat('seatc', (.02, .02, .022), .7))
    body('tank', [(.95, .8, .9, .17), (1.1, .8, 1.01, .21), (1.32, .8, 1.03, .2), (1.48, .82, 1.0, .17)], PAINT)
    body('upper', [(1.0, .52, .82, .24), (1.3, .48, .92, .3), (1.55, .6, .99, .3), (1.72, .7, 1.0, .27), (1.9, .74, .97, .2), (2.05, .8, .88, .07)], PAINT, 60)
    body('lower', [(.92, .2, .55, .2), (1.15, .14, .53, .25), (1.45, .15, .5, .26), (1.6, .3, .62, .22)], PAINT)
    flat('flash', [(.95, .42), (1.62, .5), (1.62, .56), (.95, .5)], -.262, TRIM, .0)
    body('screen', [(1.58, .97, 1.0, .2), (1.72, .99, 1.12, .16), (1.86, .96, 1.07, .12), (1.97, .9, .96, .07)], mat('screenc', (.03, .035, .04), .02, coat=1.))
    body('mudguard', [(1.6, .54, .6, .07), (1.78, .6, .65, .08), (1.98, .52, .57, .06)], PAINT)
    flat('lamp', [(1.93, .82), (2.04, .82), (2.03, .86), (1.95, .87)], -.2, HEAD_LAMP, .0)
    for k in range(3):                                                    # vents in the side fairing
        flat('vent', [(1.5 + k * .06, .64), (1.53 + k * .06, .64), (1.58 + k * .06, .8), (1.55 + k * .06, .8)], -.302, BLACK, .0)
    flat('vent2', [(1.0, .58), (1.24, .56), (1.2, .64), (1.02, .66)], -.245, BLACK, .0)
    # the number on a white panel low on the fairing and on the tail, and the name on the tank
    flat('panel', [(1.2, .2), (1.5, .2), (1.52, .47), (1.22, .47)], -.262, WHITE, .0)
    text(str(n), (1.36, -.266, .335), .24, mat('ink', ink, .4))
    flat('tailpanel', [(.18, .87), (.44, .82), (.44, .94), (.18, .975)], -.125, WHITE, .0)
    text(str(n), (.31, -.13, .9), .085, mat('ink2', ink, .4))
    # forks, swingarm, exhaust, pegs
    gold = mat('gold', (.85, .6, .2), .2, 1.)
    for y, m_ in ((-.1, gold), (.1, gold)):
        f = cyl_y('fork', .027, -.42, .42, m_, (0, 0), 24); f.rotation_euler = (math.pi / 2, math.radians(-23), 0); f.location = (FX - .17, y, FR + .38)
    swing = slab('swingarm', [(RX - .03, RR - .035), (RX + .02, RR + .04), (1.0, .47), (1.02, .38)], -.15, -.1, mat('alu', (.55, .55, .57), .3, 1.), .01, 2)
    ti = mat('ti', (.42, .4, .45), .22, 1.)
    pipe = loft('pipe', [(.56 + .3 * k / 12, .38 + .1 * k / 12 - .06, .38 + .1 * k / 12 + .06, .06) for k in range(13)], [(0, 0), (.7, .03), (1., .5), (.7, .97), (0, 1.)], ti)
    pipe.location.y = -.2
    box('peg', .76, .82, -.25, -.16, .49, .52, CHROME)
    wheel('rear', RX, RR, RR, .216, .19, -.095, 5, caliper, False, .5)
    wheel('front', FX, FR, FR, .216, .12, -.06, 5, caliper, True, .74)
    # The rider, tucked in behind the screen. Dark leathers (white for the black bike) with panels in the team's colours, so
    # he stands out from his bike: shoulders and back in the main colour, a stripe down the side and forearms in the second,
    # and a helmet in the second colour too. A hump behind the helmet, a slider on the knee, black gloves and boots. Limbs are a grown man's.
    base = (.85, .85, .84) if sum(main) < .1 else (.026, .026, .03)    # white leathers on a black or navy bike
    SUIT = leather('suit', base, [
        (main, [(1.15, 1.4, .14, 1.03, 1.3), (.9, 1.26, 0, 1.12, 1.3)]),
        (second, [(1.46, 1.66, .19, .8, 1.1), (.84, 1.24, .15, 1.0, 1.04)])])
    def limbs(s_):
        sh, el, wr = (1.27, .19 * s_, 1.06), (1.43, .28 * s_, .91), (1.62, .17 * s_, .975)
        hip, kn, an = (.86, .14 * s_, .97), (1.2, .35 * s_, .75), (.95, .23 * s_, .53)
        return [('cap', sh, el, .078), ('cap', el, wr, .064), ('cap', hip, kn, .122), ('cap', kn, an, .088),
                ('ball', sh, (.1, .09, .09)), ('ball', (1.05, .26 * s_, .63), (.1, .075, .11))]
    blob('Suit', [('ball', (.83, 0, .98), (.18, .21, .15)), ('cap', (.88, 0, 1.0), (1.24, 0, 1.09), .17),
                  ('ball', (1.2, 0, 1.04), (.17, .21, .14)), ('cap', (1.3, 0, 1.11), (1.38, 0, 1.13), .075)]
         + limbs(-1) + limbs(1), SUIT)
    blob('Hump', [('ball', (1.13, 0, 1.17), (.19, .09, .075)), ('ball', (1.25, 0, 1.19), (.08, .07, .06))], leather('hump', main))
    blob('Glove', [('ball', (1.655, -.17, .98), (.075, .06, .065)), ('ball', (1.655, .17, .98), (.075, .06, .065)),
                   ('ball', (1.67, -.2, 1.0), (.05, .03, .03))], leather('glove', (.02, .02, .022), [(main, [(1.6, 1.75, .19, .98, 1.1)])]))
    blob('Boot', [('cap', (.95, -.23, .56), (.88, -.22, .41), .09), ('cap', (.88, -.22, .43), (1.04, -.22, .45), .072),
                  ('cap', (.95, .23, .56), (.88, .22, .41), .09)], leather('boot', (.03, .03, .033), [((.85, .85, .84), [(.8, 1.1, .2, .38, .47)])]))
    blob('Slider', [('ball', (1.21, -.43, .74), (.08, .02, .05))], mat('puck', (.92, .85, .15), .5))
    blob('Helmet', [('ball', (1.45, 0, 1.15), (.24, .19, .19)), ('ball', (1.34, 0, 1.18), (.15, .16, .14)), ('ball', (1.56, 0, 1.08), (.12, .13, .1))],
         paint('lid', second), .007)
    blob('Spoiler', [('cap', (1.27, 0, 1.255), (1.33, 0, 1.27), .035)], paint('spoiler', main), .006)
    blob('Visor', [('ball', (1.575, -.03, 1.155), (.1, .19, .075))], mat('visor', (.32, .16, .62), .06, 1., coat=1.), .005)
    return {'middle_x': 1.06, 'wheels': [(RX, RR, RR), (FX, FR, FR)], 'front': 2.1, 'back': .0, 'top': 1.32}

# ---------------------------------------------------------------- light: a floodlit circuit at night
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs[0].default_value = (.05, .07, .12, 1); bg.inputs[1].default_value = .6
def area(loc, target, size, power, color=(1, .97, .92)):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'; l.size = size; l.size_y = size * .5; l.energy = power; l.color = color
    o = link(bpy.data.objects.new('a', l)); o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
# a dome to mirror: dark sky, a pale band of stands and lights at the horizon, so paint and glass have something to show
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=96, v_segments=48, radius=60)
dome = from_bm('dome', bm, mat('room', (1, 1, 1), 1.)); dome.visible_camera = False; dome.visible_shadow = False
m = dome.data.materials[0]; nt = m.node_tree; N = nt.nodes
tc = N.new('ShaderNodeTexCoord'); sep = N.new('ShaderNodeSeparateXYZ'); rp = N.new('ShaderNodeValToRGB'); em = N.new('ShaderNodeEmission')
out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
nt.links.new(tc.outputs['Object'], sep.inputs[0]); mp = N.new('ShaderNodeMapRange'); mp.inputs['From Min'].default_value = -60; mp.inputs['From Max'].default_value = 60
nt.links.new(sep.outputs[2], mp.inputs['Value']); nt.links.new(mp.outputs[0], rp.inputs[0]); nt.links.new(rp.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs['Surface'])
e = rp.color_ramp.elements; e[0].position = .45; e[0].color = (.06, .06, .07, 1); e[1].position = .62; e[1].color = (.02, .03, .06, 1)
q = e.new(.505); q.color = (.22, .22, .25, 1); q = e.new(.53); q.color = (.12, .13, .17, 1)
em.inputs[1].default_value = 1.
# floodlights: high up, in front and behind, as along a circuit
for x, y, p in ((-14, -18, 6500), (14, -18, 6500), (0, 22, 6000), (-20, 10, 3000), (22, 8, 3000)):
    area((x, y, 16), (2.3, 0, .4), 7, p)
area((2.3, -9, 4), (2.3, 0, .6), 6, 220, (.85, .9, 1))                 # soft fill from the camera side
catcher = box('ground', -10, 15, -6, 8, -.1, 0, mat('g', (.2, .2, .2), .9)); catcher.is_shadow_catcher = True

# ---------------------------------------------------------------- camera, as the race camera sees a runner 16 m off
def camera(mid_x, width_m, w, h, height=2.3, dist=16., look_z=.6):
    c = bpy.data.cameras.new('c'); c.sensor_width = 36; c.lens = 36 * dist / width_m; c.clip_end = 300
    o = link(bpy.data.objects.new('c', c)); o.location = (mid_x, -dist, height)
    o.rotation_euler = (Vector((mid_x, 0, look_z)) - o.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = o
    sc.render.resolution_x, sc.render.resolution_y = w, h
    return o

def pixel(cam, p):
    v = world_to_camera_view(sc, cam, Vector(p)); return (v.x * sc.render.resolution_x, (1 - v.y) * sc.render.resolution_y)

for n in NUMBERS:
    for o in list(sc.objects):
        if o.type not in ('LIGHT', 'CAMERA') and o.name not in ('dome', 'ground'): bpy.data.objects.remove(o)
    for o in list(sc.objects):
        if o.type == 'CAMERA': bpy.data.objects.remove(o)
    if KIND == 'car':
        info = build_car(n); W_PX, H_PX, WIDTH_M = 1400, 460, 5.65
        cam = camera(2.26, WIDTH_M, W_PX, H_PX, look_z=.7)
    else:
        info = build_bike(n); W_PX, H_PX, WIDTH_M = 900, 540, 2.7
        cam = camera(1.06, WIDTH_M, W_PX, H_PX, look_z=.66)
    if DRAFT: sc.render.resolution_x //= 2; sc.render.resolution_y //= 2
    sc.cycles.samples = 48 if DRAFT else 256
    sc.render.filepath = OUT + f'{KIND}-{n}.png'
    if RIDER:
        for o in sc.objects:
            if o.type in ('LIGHT', 'CAMERA'): continue
            o.is_holdout = o.name.split('.')[0] not in ('Suit', 'Hump', 'Glove', 'Boot', 'Slider', 'Helmet', 'Spoiler', 'Visor')
            if o.name == 'ground': o.hide_render = True
        sc.cycles.samples = 32; sc.render.filepath = OUT + f'{KIND}-rider.png'
        bpy.ops.render.render(write_still=True); print('rendered', KIND, 'rider', flush=True); break
    if MASK:
        # Only what turns with the wheels: tyre, rim, spokes and brake disc, where nothing in front hides them. The race
        # turns these and draws the rest of the bike or car, such as a swingarm or caliper, over them again.
        turning = ('tyre', 'lip', 'barrel', 'back', 'disc', 'hub', 'nut', 'spoke')
        for o in sc.objects:
            if o.type in ('LIGHT', 'CAMERA'): continue                          # the rider and the numbers are not meshes
            name = o.name.split('.')[0]
            o.is_holdout = not any(name == side + part for side in ('rear', 'front') for part in turning)
            if o.name == 'ground': o.hide_render = True
        sc.cycles.samples = 32; sc.render.filepath = OUT + f'{KIND}-mask.png'
        bpy.ops.render.render(write_still=True); print('rendered', KIND, 'mask', flush=True); break
    bpy.ops.render.render(write_still=True)
    meta = {'width': sc.render.resolution_x, 'height': sc.render.resolution_y, 'wheels': [], 'metresPerPixel': None}
    for wx, wz, r in info['wheels']:
        near = -1.0 if KIND == 'car' else -.1
        c = pixel(cam, (wx, near, wz)); top = pixel(cam, (wx, near, wz + r))
        meta['wheels'].append({'x': round(c[0], 1), 'y': round(c[1], 1), 'r': round(math.dist(c, top), 1)})
    a = pixel(cam, (info['back'], 0, 0)); b = pixel(cam, (info['front'], 0, 0)); mid = pixel(cam, (info['middle_x'], 0, 0))
    meta.update(middle=round(mid[0], 1), ground=round(mid[1], 1), noseMetres=info['front'] - info['middle_x'],
                metresPerPixel=(info['front'] - info['back']) / (b[0] - a[0]))
    json.dump(meta, open(OUT + f'{KIND}.json', 'w'), indent=1)
    print('rendered', KIND, n, meta, flush=True)
