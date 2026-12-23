"""Path-traces the race night scenery with Blender's Cycles.  python scene.py <shot> [draft] [horses|motor]
Motor races use the horses' stadium and infield, with their own wall: python scene.py wall motor
World is in metres: x is the way the dogs run, y is depth away from the camera, z is up."""
import bpy, bmesh, math, random, sys, os
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/')
PH = HERE + '/ph/'; OUT = HERE + '/render/'
os.makedirs(OUT, exist_ok=True)
shot = sys.argv[1]; DRAFT = 'draft' in sys.argv; HORSES = 'horses' in sys.argv; H_ = 'h-' if HORSES else ''
R = random.Random(7)
BAY, TRAP_Y, BOX_L, BOX_H = .9, 8.3, 1.55, .98      # nearest lane centre is TRAP_Y, lanes are BAY apart
FOCAL, CAM_H = 1452., 1.63                          # must match lib/race-view.ts
RAIL_Y = 14.0
if HORSES: TRAP_Y, RAIL_Y, CAM_H = 14.2, 22.0, 2.6
if 'motor' in sys.argv: RAIL_Y = 22.5

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.cycles.use_denoising = True
try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
sc.cycles.max_bounces = 5; sc.cycles.diffuse_bounces = 3; sc.cycles.glossy_bounces = 3
sc.cycles.transparent_max_bounces = 12; sc.cycles.sample_clamp_indirect = 4
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Medium High Contrast'
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'

# ---------------------------------------------------------------- helpers
def link(o): sc.collection.objects.link(o); return o
def mat(name, color, rough=.6, metal=0., emit=0., emit_color=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*(emit_color or color), 1); b.inputs['Emission Strength'].default_value = emit
    return m
def bsdf(m): return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
def tex(m, path, scale, socket='Base Color', coords='Object', tint=None, bump=0., rot=(0, 0, 0)):
    nt = m.node_tree; N = nt.nodes; L = nt.links
    tc = N.new('ShaderNodeTexCoord'); mp = N.new('ShaderNodeMapping'); im = N.new('ShaderNodeTexImage')
    im.image = bpy.data.images.load(path); im.projection = 'BOX'; im.projection_blend = .2
    mp.inputs['Scale'].default_value = (scale,)*3; mp.inputs['Rotation'].default_value = rot
    L.new(tc.outputs[coords], mp.inputs[0]); L.new(mp.outputs[0], im.inputs[0]); out = im.outputs[0]
    if bump:
        bp = N.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = .02
        L.new(out, bp.inputs['Height']); L.new(bp.outputs[0], bsdf(m).inputs['Normal'])
        if socket is None: return im
    if tint:
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
        ins = [i for i in mx.inputs if i.type == 'RGBA']; L.new(out, ins[0]); ins[1].default_value = (*tint, 1); out = [o for o in mx.outputs if o.type == 'RGBA'][0]
    if socket: L.new(out, bsdf(m).inputs[socket])
    return im
def wear(m, amount=.25, scale=6):
    """Dirt and scuffs, so that painted metal does not look like plastic."""
    nt = m.node_tree; N = nt.nodes; L = nt.links; b = bsdf(m)
    n = N.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 9
    tc = N.new('ShaderNodeTexCoord'); L.new(tc.outputs['Object'], n.inputs['Vector'])
    r = N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .42; r.color_ramp.elements[1].position = .72
    c = b.inputs['Base Color'].default_value[:]
    r.color_ramp.elements[0].color = c; r.color_ramp.elements[1].color = (*[v*(1-amount)+d*amount for v, d in zip(c[:3], (.13, .10, .07))], 1)
    L.new(n.outputs[0], r.inputs[0]); L.new(r.outputs[0], b.inputs['Base Color'])
    rr = N.new('ShaderNodeMapRange'); rr.inputs[3].default_value = max(.08, b.inputs['Roughness'].default_value-.12); rr.inputs[4].default_value = min(1, b.inputs['Roughness'].default_value+.25)
    L.new(n.outputs[0], rr.inputs[0]); L.new(rr.outputs[0], b.inputs['Roughness'])
    return m
def box(x0, x1, y0, y1, z0, z1, m, bevel=0., parent=None):
    me = bpy.data.meshes.new('box'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co = Vector(((x1-x0)*v.co.x, (y1-y0)*v.co.y, (z1-z0)*v.co.z))
    bm.to_mesh(me); bm.free(); me.materials.append(m); o = link(bpy.data.objects.new('box', me)); o.location = ((x0+x1)/2, (y0+y1)/2, (z0+z1)/2)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
    if parent: o.parent = parent
    return o
def tube(a, b, r, m, sides=12, parent=None):
    a, b = Vector(a), Vector(b); d = b-a
    me = bpy.data.meshes.new('tube'); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r, depth=d.length)
    for f in bm.faces: f.smooth = len(f.verts) == 4
    bm.to_mesh(me); bm.free(); me.materials.append(m); o = link(bpy.data.objects.new('tube', me)); o.location = (a+b)/2
    o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
    if parent: o.parent = parent
    return o
FONT = None
def text(s, loc, size, m, rot=(math.pi/2, 0, 0), align='CENTER', parent=None, depth=.004):
    global FONT
    if FONT is None: FONT = bpy.data.fonts.load('C:/Windows/Fonts/arialbd.ttf')
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.size = size; c.font = FONT; c.align_x = align; c.align_y = 'CENTER'; c.extrude = depth
    c.materials.append(m); o = link(bpy.data.objects.new('t', c)); o.location = loc; o.rotation_euler = rot
    if parent: o.parent = parent
    return o
def area(loc, target, size, power, color=(1, 1, 1), size_y=None):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = power; l.color = color; l.size = size
    if size_y: l.shape = 'RECTANGLE'; l.size_y = size_y
    o = link(bpy.data.objects.new('a', l)); o.location = loc
    o.rotation_euler = (Vector(target)-Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
def spot(loc, target, power, angle=70, radius=.6, color=(1, .96, .9)):
    l = bpy.data.lights.new('s', 'SPOT'); l.energy = power; l.color = color; l.spot_size = math.radians(angle); l.spot_blend = .7; l.shadow_soft_size = radius
    o = link(bpy.data.objects.new('s', l)); o.location = loc
    o.rotation_euler = (Vector(target)-Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); return o
def world(color, strength, hdr=None):
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; N = w.node_tree.nodes; b = next(n for n in N if n.type == 'BACKGROUND')
    b.inputs[0].default_value = (*color, 1); b.inputs[1].default_value = strength
    if hdr:
        e = N.new('ShaderNodeTexEnvironment'); e.image = bpy.data.images.load(hdr); w.node_tree.links.new(e.outputs[0], b.inputs[0])
def render(name, w, h, samples):
    k = .5 if DRAFT else 1
    sc.render.resolution_x = int(w*k); sc.render.resolution_y = int(h*k); sc.render.resolution_percentage = 100
    sc.cycles.samples = max(16, samples//4) if DRAFT else samples
    sc.render.filepath = OUT+name+'.png'; bpy.ops.render.render(write_still=True); print('done', name, flush=True)
def ortho(x, z, width, w, h, y=0):
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = width if w >= h else width*h/w; c.clip_end = 400
    o = link(bpy.data.objects.new('c', c)); o.location = (x, y, z); o.rotation_euler = (math.pi/2, 0, 0); sc.camera = o
def merge(objs):
    """One mesh from many, with modifiers applied, so it can be repeated cheaply."""
    dg = bpy.context.evaluated_depsgraph_get(); bm = bmesh.new(); mats = []
    for o in objs:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(o.matrix_world); idx = []
        for m in me.materials:
            if m not in mats: mats.append(m)
            idx.append(mats.index(m))
        for p in me.polygons: p.material_index = idx[p.material_index]
        bm.from_mesh(me)
    out = bpy.data.meshes.new('merged'); bm.to_mesh(out); bm.free()
    for m in mats: out.materials.append(m)
    for o in objs: bpy.data.objects.remove(o)
    return out

# ---------------------------------------------------------------- people
def clothes():
    """Every person gets their own coat colour from a per-object random number."""
    m = mat('cloth', (.1, .1, .1), .85); nt = m.node_tree; N = nt.nodes
    i = N.new('ShaderNodeObjectInfo'); r = N.new('ShaderNodeValToRGB'); r.color_ramp.interpolation = 'CONSTANT'
    cols = [(.012, .014, .02), (.03, .035, .05), (.16, .02, .02), (.02, .05, .13), (.28, .27, .25), (.05, .05, .05), (.02, .08, .05), (.35, .30, .22), (.02, .02, .025), (.10, .12, .16), (.42, .20, .04), (.07, .04, .03), (.5, .5, .5), (.03, .10, .24), (.24, .03, .06), (.015, .015, .02)]
    e = r.color_ramp.elements; e[0].color = (*cols[0], 1); e[1].position = 1/16; e[1].color = (*cols[1], 1)
    for k in range(2, 16): x = e.new(k/16); x.color = (*cols[k], 1)
    nt.links.new(i.outputs['Random'], r.inputs[0]); nt.links.new(r.outputs[0], bsdf(m).inputs['Base Color']); return m
def skins(hair=False):
    m = mat('skin', (.5, .3, .2), .55); nt = m.node_tree; N = nt.nodes
    i = N.new('ShaderNodeObjectInfo'); mul = N.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 37.7 if hair else 91.3
    fr = N.new('ShaderNodeMath'); fr.operation = 'FRACT'; r = N.new('ShaderNodeValToRGB')
    cols = [(.02, .012, .008), (.05, .025, .012), (.20, .12, .05), (.28, .27, .26)] if hair else [(.62, .38, .27), (.55, .32, .21), (.30, .15, .08), (.10, .05, .03)]
    e = r.color_ramp.elements; e[0].color = (*cols[0], 1); e[1].position = .45; e[1].color = (*cols[1], 1)
    for p, c in ((.75, cols[2]), (1, cols[3])): x = e.new(p); x.color = (*c, 1)
    L = nt.links; L.new(i.outputs['Random'], mul.inputs[0]); L.new(mul.outputs[0], fr.inputs[0]); L.new(fr.outputs[0], r.inputs[0]); L.new(r.outputs[0], bsdf(m).inputs['Base Color']); return m
def make_people():
    cl, sk, hr = clothes(), skins(), skins(True); tr = mat('trousers', (.025, .028, .04), .9); ph = mat('phone', (.6, .75, 1), .3, emit=3)
    def limb(pts, rad, m):
        me = bpy.data.meshes.new('l'); bm = bmesh.new(); vs = [bm.verts.new(p) for p in pts]
        for a, b in zip(vs, vs[1:]): bm.edges.new((a, b))
        bm.verts.ensure_lookup_table(); bm.verts.index_update(); lay = bm.verts.layers.skin.verify()
        for v, r in zip(bm.verts, rad): v[lay].radius = (r if isinstance(r, tuple) else (r, r)); v[lay].use_root = v.index == 0
        bm.to_mesh(me); bm.free(); me.materials.append(m); o = link(bpy.data.objects.new('l', me))
        o.modifiers.new('s', 'SKIN').use_smooth_shade = True; s = o.modifiers.new('ss', 'SUBSURF'); s.levels = s.render_levels = 2; return o
    def ball(c, r, m):
        me = bpy.data.meshes.new('b'); bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1)
        for v in bm.verts: v.co = Vector((v.co.x*r[0]+c[0], v.co.y*r[1]+c[1], v.co.z*r[2]+c[2]))
        for f in bm.faces: f.smooth = True
        bm.to_mesh(me); bm.free(); me.materials.append(m); return link(bpy.data.objects.new('b', me))
    arms = {  # elbow and hand, for the left and right arm; people face the camera, -y
        'stand': (((-.27, 0, 1.12), (-.22, -.12, .88)), ((.27, 0, 1.12), (.22, -.12, .88))),
        'rail': (((-.27, -.12, 1.16), (-.14, -.36, 1.08)), ((.27, -.12, 1.16), (.14, -.36, 1.08))),
        'cheer': (((-.34, -.05, 1.55), (-.30, -.10, 1.86)), ((.34, -.05, 1.55), (.27, -.12, 1.88))),
        'fist': (((-.26, -.02, 1.12), (-.16, -.22, 1.02)), ((.34, -.08, 1.50), (.24, -.16, 1.80))),
        'phone': (((-.24, -.12, 1.20), (-.07, -.34, 1.45)), ((.24, -.12, 1.20), (.07, -.34, 1.45))),
        'clap': (((-.28, -.10, 1.18), (-.04, -.34, 1.30)), ((.28, -.10, 1.18), (.04, -.34, 1.30)))}
    out = []
    for name, (l, r) in arms.items():
        for wide in (1, .86):
            p = [limb([(0, 0, .86), (0, 0, 1.05), (0, .01, 1.28), (0, .01, 1.42), (0, 0, 1.52)], [(.17*wide, .12), (.16*wide, .12), (.20*wide, .13), (.17*wide, .10), (.06, .06)], cl)]
            for sx in (-1, 1): p.append(limb([(sx*.10, 0, .9), (sx*.11, -.01, .48), (sx*.12, 0, .04)], [.095, .07, .05], tr))
            for sx, (e, h) in ((-1, l), (1, r)):
                p.append(limb([(sx*.18*wide, .01, 1.41), e, h], [.065, .052, .04], cl)); p.append(ball(h, (.045, .045, .055), sk))
            p.append(ball((0, -.02, 1.66), (.082, .098, .118), sk)); p.append(ball((0, .012, 1.695), (.092, .10, .105), hr))
            if wide < 1: p.append(ball((0, .06, 1.60), (.085, .05, .14), hr))
            if name == 'phone': p.append(box(-.04, .04, -.40, -.385, 1.43, 1.57, ph))
            bpy.context.view_layer.update(); out.append((name, merge(p)))
    return out
def person(people, x, y, z, names=None, turn=.5):
    pool = [m for n, m in people if names is None or n in names]
    o = link(bpy.data.objects.new('p', R.choice(pool))); o.location = (x, y, z); o.rotation_euler[2] = R.uniform(-turn, turn); k = R.uniform(.92, 1.06); o.scale = (k, k, k)
    return o

# ---------------------------------------------------------------- grandstand: 120 m that repeats
SPAN = 120.
def stand(people, x0, density=1.):
    """Front rail at y=84. Main stand with a glass-fronted restaurant, then open terracing, then the tote board."""
    conc = mat('concrete', (.34, .33, .32), .9); tex(conc, PH+'concrete_wall_008_Diffuse.jpg', .35, tint=(.75, .74, .74))
    steel = mat('steel', (.55, .57, .6), .35, .9); dark = mat('dark', (.02, .024, .03), .5); white = mat('whitepaint', (.8, .81, .82), .45)
    roof = mat('roof', (.10, .12, .15), .4, .6); brand = mat('brand', (.014, .028, .075), .45)
    tube_l = mat('tube', (1, 1, 1), emit=16, emit_color=(1, .93, .82)); flood = mat('flood', (1, 1, 1), emit=70, emit_color=(.92, .96, 1))
    warm = mat('warm', (.42, .25, .14), .8); lit = mat('sign', (1, 1, 1), emit=5, emit_color=(1, .86, .42)); red = mat('signred', (1, .1, .1), emit=4, emit_color=(1, .10, .06))
    glass = bpy.data.materials.new('glass'); glass.use_nodes = True; N = glass.node_tree.nodes; N.clear(); L = glass.node_tree.links
    g, t, mx, o_ = N.new('ShaderNodeBsdfGlossy'), N.new('ShaderNodeBsdfTransparent'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeOutputMaterial')
    g.inputs['Roughness'].default_value = .05; t.inputs[0].default_value = (.82, .9, .9, 1); mx.inputs[0].default_value = .10
    L.new(t.outputs[0], mx.inputs[1]); L.new(g.outputs[0], mx.inputs[2]); L.new(mx.outputs[0], o_.inputs[0])
    X = lambda v: x0+v
    # -- main stand, 0..66
    a, b = 0, 66
    box(X(a), X(b), 84.6, 85, 0, .9, conc)
    for r in range(9): box(X(a), X(b), 85+r*.85, 94, r*.36, .45+r*.36, conc)
    for r in range(9):
        y, z = 85.45+r*.85, .45+r*.36; x = a+.4
        while x < b-.3:
            if abs((x % 11)-.4) > .75 and R.random() < .93*density: person(people, X(x), y+R.uniform(-.12, .12), z, None if r else ('rail', 'cheer', 'fist', 'phone'))
            x += R.uniform(.44, .72)
    for k in range(7):                                                   # stair rails and roof columns
        x = a+k*11
        for d in (-.75, .75): tube((X(x+d), 85.1, 1.4), (X(x+d), 92.6, 4.6), .03, steel)
        if 0 < k < 6: box(X(x-.13), X(x+.13), 92.4, 92.7, 3, 9.6, white)
    box(X(a), X(b), 92.8, 93.1, 3.3, 5.3, brand)                         # restaurant front
    box(X(a), X(b), 92.5, 101, 5.1, 5.45, conc); box(X(a), X(b), 100, 100.2, 5.4, 8.6, warm); box(X(a), X(b), 92.6, 101, 8.5, 8.8, white)
    box(X(a), X(b), 92.62, 92.64, 5.45, 8.5, glass)
    for k in range(34): box(X(a+k*2-.04), X(a+k*2+.04), 92.55, 92.7, 5.45, 8.5, dark)
    box(X(a), X(b), 92.55, 92.7, 6.45, 6.52, dark)
    for k in range(13):
        box(X(a+1+k*5), X(a+4.6+k*5), 95.5, 95.7, 8.42, 8.48, tube_l)
        area((X(a+2.8+k*5), 96.5, 8.3), (X(a+2.8+k*5), 96.5, 0), 3.2, 120, (1, .66, .36), 4)
    for k in range(16): c = [(.1, .35, .9), (.15, .6, .25), (.9, .45, .12), (.5, .55, .65)][k % 4]; box(X(a+1.2+k*4.1), X(a+3.0+k*4.1), 99.9, 99.95, 6.9, 7.9, mat('tv', c, emit=1.6))
    x = a+.7
    while x < b-.5:
        if R.random() < .75: person(people, X(x), R.uniform(93.2, 97), 5.45, ('stand', 'rail', 'phone', 'clap'), 1.2)
        x += R.uniform(.5, 1.5)
    r_ = box(X(a-1), X(b+1), 84.2, 102, 10.2, 10.45, roof); box(X(a-1), X(b+1), 84.0, 84.25, 9.75, 10.95, brand)      # roof and its front edge
    for k in range(12): tube((X(a+k*6), 84.4, 10.1), (X(a+k*6), 92.6, 8.9), .07, white)
    for k in range(11): box(X(a+1+k*6), X(a+5+k*6), 86.5, 86.62, 10.06, 10.12, tube_l)
    for k in range(6): area((X(a+5.5+k*11), 86.3, 9.95), (X(a+5.5+k*11), 88.6, 2), 9, 620, (1, .90, .76), 1.5)
    text('GREYHOUSE', (X(33), 83.95, 10.36), .95, lit); text('RACE NIGHT', (X(12), 83.95, 10.36), .62, white); text('RACE NIGHT', (X(54), 83.95, 10.36), .62, white)
    for c in (4, 22, 44, 62):                                            # floodlights on the roof
        for j in range(6): box(X(c-1.75+j*.6), X(c-1.3+j*.6), 84.3, 84.5, 11.5, 11.95, flood);
        box(X(c-1.95), X(c+1.95), 84.5, 84.6, 11.4, 12.05, dark); tube((X(c), 84.7, 10.4), (X(c), 84.7, 11.5), .06, steel)
    for e in (a-1.6, b+.2): box(X(e), X(e+1.4), 84.4, 102, 0, 11.3, conc)   # stair towers
    # -- open terracing, 72..100
    a, b = 71, 101
    for r in range(7): box(X(a), X(b), 85+r*.85, 92, r*.34, .45+r*.34, conc)
    for r in range(7):
        x = a+.3
        while x < b-.3:
            if R.random() < .84*density: person(people, X(x), 85.45+r*.85+R.uniform(-.12, .12), .45+r*.34, None if r else ('rail', 'cheer', 'fist', 'phone'))
            x += R.uniform(.46, .85)
    corr = mat('corr', (.3, .34, .38), .5, .5); tex(corr, PH+'corrugated_iron_02_Diffuse.jpg', .3, tint=(.55, .65, .8))
    box(X(a), X(b), 91.8, 92, 0, 6.3, corr); o = box(X(a-.5), X(b+.5), 86, 93, 6.2, 6.35, roof); o.rotation_euler[0] = math.radians(-5); box(X(a-.5), X(b+.5), 85.9, 86.05, 6.2, 6.85, white)
    for k in range(7): tube((X(a+k*5), 88.8, 1), (X(a+k*5), 88.8, 6.2), .07, white)
    for k in range(6): box(X(a+1+k*5), X(a+4+k*5), 88, 88.1, 6.08, 6.14, tube_l); area((X(a+2.5+k*5), 87.6, 6.0), (X(a+2.5+k*5), 88.4, 1), 3.5, 210, (1, .92, .8), 1)
    text('THE BACK STRAIGHT BAR', (X((a+b)/2), 85.85, 6.52), .42, brand)
    # -- tote board, 104..116
    a, b = 104.5, 116
    box(X(a), X(b), 88, 88.6, 2.2, 8.6, dark, .05)
    for k in (2, 9.5): box(X(a+k-.2), X(a+k+.2), 88.2, 88.5, 0, 2.3, steel)
    text('GREYHOUSE', (X((a+b)/2), 87.95, 7.75), 1.15, lit); text('RACE NIGHT', (X((a+b)/2), 87.95, 2.85), .62, red)
    for k in range(6 if HORSES else 0):
        x = a+2.15+(k % 3)*3.6; z = 6.1-(k//3)*1.75; ink = SILK[k+1][1]
        box(X(x-1.3), X(x+1.3), 87.93, 87.98, z-.75, z+.75, mat('p', SILK[k+1][0], emit=.5)); text(str(k+1), (X(x), 87.9, z), 1.3, mat('n', ink, emit=3 if sum(ink) > 1 else 0))
    for k in range(0 if HORSES else 6):
        c = [(.7, .02, .03), (.02, .10, .5), (.8, .8, .8), (.03, .03, .03), (.9, .28, .02), (.8, .8, .8)][k]; x = a+2.15+(k % 3)*3.6; z = 6.1-(k//3)*1.75
        box(X(x-1.3), X(x+1.3), 87.93, 87.98, z-.75, z+.75, mat('p', c, emit=.5)); text(str(k+1), (X(x), 87.9, z), 1.3, mat('n', (1, 1, 1), emit=3) if k in (0, 1, 3) else mat('n6', (.45, .005, .01), .6) if k == 5 else dark)
    # -- barrier of lit boards along the whole front
    cols = [((.014, .03, .10), 'GREYHOUSE', (1, .85, .4)), ((.30, .012, .02), 'RACE NIGHT', (1, 1, 1)), ((.015, .10, .06), 'EVERY 2 MINUTES' if HORSES else 'EVERY 4½ MINUTES', (1, 1, 1)), ((.02, .02, .025), 'HORSES 1 TO 6' if HORSES else 'TRAP 1 TO 6', (1, .6, .15))]
    n = 20
    for k in range(n):
        c, s, ink = cols[k % 4]; w = SPAN/n
        box(X(k*w-1.4), X(k*w+w-1.45), 82.0, 82.1, .12, 1.05, mat('led', c, .4, emit=.9)); text(s, (X(k*w+w/2-1.4), 81.96, .59), .52, mat('ink', ink, emit=2.6))
    for x in range(0, 120, 6): tube((X(x), 83.2, 0), (X(x), 83.2, 1.1), .03, steel)
    tube((X(0), 83.2, 1.1), (X(SPAN), 83.2, 1.1), .03, steel)
    if density > .5:
        for k in range(70): person(people, X(R.uniform(0, 119)), R.uniform(83.6, 84.3), 0, ('rail', 'stand', 'phone', 'fist'))
        for k in range(20): person(people, X(R.uniform(102, 119)), R.uniform(84, 87), 0)

def trees(x0, x1, y, n):
    lm = mat('leaf', (.022, .045, .016), .8); rr = random.Random(3)
    for _ in range(n):
        x = rr.uniform(x0, x1); h = rr.uniform(6, 12)
        for k in range(26):
            me = bpy.data.meshes.new('lf'); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1)
            for v in bm.verts: v.co *= rr.uniform(.75, 1.2)
            bm.to_mesh(me); bm.free(); me.materials.append(lm); o = link(bpy.data.objects.new('lf', me)); s = rr.uniform(.7, 1.7)
            o.location = (x+rr.gauss(0, 1.5), y+rr.gauss(0, 1), h*.65+rr.gauss(0, h*.17)); o.scale = (s, s, s*.8)

# ---------------------------------------------------------------- starting traps
COL = {1: (.60, .012, .02), 2: (.012, .065, .42), 3: (.80, .80, .78), 4: (.014, .014, .016), 5: (.88, .22, .012), 6: (.80, .80, .78)}
SILK = {1: ((.60, .012, .02), (1, 1, 1)), 2: (
    (.80, .80, .78), (.01, .01, .012)), 3: ((.012, .065, .42), (1, 1, 1)), 4: ((.86, .55, .012), (.01, .01, .012)), 5: ((.012, .17, .045), (1, 1, 1)),
    6: ((.014, .014, .016), (1, .62, .02)), 7: ((.88, .22, .012), (.01, .01, .012)), 8: ((.80, .20, .36), (.01, .01, .012))}
G_BAY, G_L, G_H = .95, 2.95, 2.5
def gate(opened=0.):
    """Starting gate for eight horses. Number 8 is nearest the camera. The front is the plane x=0."""
    last = TRAP_Y-G_BAY/2; far = last+8*G_BAY
    green = wear(mat('green', (.012, .085, .045), .36, .1), .25, 6); galv = wear(mat('galv', (.50, .52, .54), .38, .95), .4, 9); white = wear(mat('tw', (.74, .74, .72), .4), .22, 8)
    pad = wear(mat('pad', (.70, .68, .60), .75), .3, 5); pad2 = wear(mat('pad2', (.015, .11, .055), .75), .25, 5); blk = mat('rubber', (.012, .012, .013), .85); dk = mat('in', (.012, .014, .012), .95)
    for k in range(9):
        y = last+k*G_BAY; outer = k in (0, 8)
        box(-G_L, -.04, y-.03, y+.03, .28, G_H if outer else 1.9, green if outer else dk, .006)
        s = -1 if k == 0 else 1
        if outer:
            for j in range(4): box(-G_L+.08+j*.71, -G_L+.72+j*.71, y+s*.03, y+s*.085, 1.0, 1.62, pad, .03)
            for z in (.30, .95, 1.68, G_H-.04): box(-G_L, 0, y+s*.03, y+s*.07, z-.03, z+.03, galv, .008)
            for x in (-G_L+.03, -G_L*.5, -.06): box(x-.04, x+.04, y+s*.02, y+s*.075, .0, G_H+.05, galv, .008)
            box(-G_L*.5-1.12, -G_L*.5+1.12, y+s*.076, y+s*.10, 1.84, 2.32, green, .01); text('GREYHOUSE', (-G_L*.5, y+s*.104, 2.08), .33, white, (math.pi/2, 0, 0) if k == 0 else (math.pi/2, 0, math.pi))
        box(-.10, .02, y-.05, y+.05, 0, G_H+.1, white, .012); box(-.13, .045, y-.075, y+.075, .55, 1.95, pad2, .03)                 # front posts, padded
        box(-G_L, -G_L+.07, y-.04, y+.04, 0, G_H+.05, galv, .01)
    box(-G_L-.05, -G_L, last, far, .35, G_H, dk, .004)
    box(-G_L-.05, .05, last-.06, far+.06, G_H, G_H+.07, green, .01)
    for x in (-G_L, -1.5, -.05): box(x-.04, x+.04, last-.08, far+.08, G_H+.07, G_H+.15, galv, .008)
    for k in range(8):                                                  # number boards along the front
        t = 8-k; y = TRAP_Y+k*G_BAY; c, ink = SILK[t]
        box(-.30, .0, y-G_BAY/2+.04, y+G_BAY/2-.04, G_H+.15, G_H+.74, wear(mat(f'c{t}', c, .35), .12, 10), .02); text(str(t), (.008, y, G_H+.445), .62, mat('ink', ink, .45), (math.pi/2, 0, math.pi/2))
        for side in (-1, 1):                                             # two doors, hinged on the posts
            piv = link(bpy.data.objects.new('door', None)); piv.location = (.06, y+side*(G_BAY/2-.06), 0); piv.rotation_euler = (0, 0, side*math.radians(104)*opened); w = G_BAY/2-.075
            a, b = (-w, 0) if side > 0 else (0, w)
            for z in (.62, 1.12, 1.62, 2.02): tube((0, a, z), (0, b, z), .02, white, parent=piv)
            for q in (a, b): tube((0, q, .60), (0, q, 2.04), .022, white, parent=piv)
            for j in range(1, 6): q = a+(b-a)*j/6; tube((0, q, 1.12), (0, q, 2.02), .007, galv, 8, piv)
            box(-.03, .045, a+.02, b-.02, .66, 1.09, pad2, .03, piv)
        area((-1.4, y, G_H-.06), (-1.4, y, 0), .6, 3.5, (1, .9, .78))
    for y in (last-.30, far+.30):                                        # wheels
        for x in (-2.35, -.75):
            tube((x, y-.10, .40), (x, y+.10, .40), .40, blk, 48); tube((x, y-.105, .40), (x, y+.105, .40), .21, galv, 28); tube((x, y-.11, .40), (x, y+.11, .40), .07, white, 16)
            box(x-.05, x+.05, min(y, y*.5+.5*(last if y < last else far)), max(y, y*.5+.5*(last if y < last else far)), .36, .95, galv, .01)
def grass(name='grass', tint=(.55, .95, .45), scale=.30):
    m = mat(name, (.04, .10, .02), .85); tex(m, PH+'leafy_grass_Diffuse.jpg', scale, tint=tint); tex(m, PH+'leafy_grass_Diffuse.jpg', scale, socket=None, bump=1.); return m
def traps(opened=0., detail=True):
    """Six bays in one steel frame on wheels. Front is the plane x=0, trap 6 is nearest the camera. opened: 0..1"""
    last = TRAP_Y-BAY/2; far = TRAP_Y+BAY*5.5; mid = (last+far)/2
    galv = wear(mat('galv', (.50, .52, .54), .38, .95), .5, 9); navy = wear(mat('navy', (.018, .045, .14), .34, .1), .35, 7); white = wear(mat('tw', (.72, .72, .70), .4), .30, 8)
    blk = mat('rubber', (.012, .012, .013), .85); ins = wear(mat('inside', (.07, .06, .05), .85), .5, 12); wood = mat('mat', (.06, .045, .03), .95)
    yell = wear(mat('yellow', (.75, .45, .02), .45), .3)
    F = .06                                                             # floor height
    box(-BOX_L, 0, last, far, .03, F, wood)
    for k in range(7):                                                  # walls between the bays
        y = last+k*BAY; o = box(-BOX_L, -.015, y-.018, y+.018, F, BOX_H, navy if k in (0, 6) else ins, .004)
        box(-.06, .0, y-.035, y+.035, 0, BOX_H+.06, galv, .008)         # front posts
        if k in (0, 6):
            s = -1 if k == 0 else 1
            for x in (-BOX_L+.03, -BOX_L*.5, -.1): box(x-.025, x+.025, y+s*.02, y+s*.055, .02, BOX_H+.02, galv, .006)
            for z in (.10, .52, BOX_H-.03): box(-BOX_L, 0, y+s*.02, y+s*.05, z-.022, z+.022, galv, .006)
    box(-BOX_L-.03, -BOX_L, last, far, F, BOX_H, navy, .004)
    box(-BOX_L-.05, .02, last-.05, far+.05, BOX_H, BOX_H+.035, navy, .008)        # roof
    for k in range(7): y = last+k*BAY; box(-BOX_L-.05, .02, y-.02, y+.02, BOX_H+.035, BOX_H+.065, galv, .005)
    for x in (-BOX_L, -.55, 0): box(x-.02, x+.03, last-.05, far+.05, BOX_H+.035, BOX_H+.075, galv, .006)
    # number boxes standing on the front edge of the roof
    for k in range(6):
        t = 6-k; y = TRAP_Y+k*BAY; ink = white if t in (1, 2, 4) else mat('ink', (.5, .012, .02) if t == 6 else (.01, .01, .012), .5)
        b = box(-.30, -.02, y-BAY/2+.05, y+BAY/2-.05, BOX_H+.075, BOX_H+.44, wear(mat(f'c{t}', COL[t], .35), .15, 10), .015)
        if t == 6:
            for j in range(0, 7, 2): box(-.02, -.017, y-.40+j*.1145, y-.40+(j+1)*.1145, BOX_H+.085, BOX_H+.43, blk); box(-.295+j*.04, -.275+j*.04, y-BAY/2+.047, y-BAY/2+.05, BOX_H+.085, BOX_H+.43, blk)
            o = tube((-.018, y, BOX_H+.257), (-.012, y, BOX_H+.257), .155, white, 40)
        text(str(t), (-.008, y, BOX_H+.25), .40 if t != 6 else .30, ink, (math.pi/2, 0, math.pi/2))
    # front gate: one frame of bars for all six, hinged along the roof
    piv = link(bpy.data.objects.new('gate', None)); piv.location = (.035, 0, BOX_H-.01); top, bot = 0, -(BOX_H-.10)
    ang = -math.radians(112)*opened; piv.rotation_euler = (0, ang, 0)
    for k in range(6):
        y0 = last+k*BAY+.045; y1 = y0+BAY-.09
        for z in (top-.02, bot+.02): tube((0, y0, z), (0, y1, z), .016, galv, parent=piv)
        for y in (y0, y1): tube((0, y, top-.02), (0, y, bot+.02), .016, galv, parent=piv)
        for j in range(1, 11): y = y0+(y1-y0)*j/11; tube((0, y, top-.02), (0, y, bot+.02), .0065, galv, 8, piv)
        for z in (-.27, -.55): tube((.004, y0, z), (.004, y1, z), .008, galv, 8, piv)
    tube((0, last, 0), (0, far, 0), .02, yell, parent=piv)
    for y in (last-.09, far+.09): tube((-.5, y, BOX_H-.35), (.0, y, BOX_H-.05), .02, blk); box(-.62, -.40, y-.04, y+.04, BOX_H-.45, BOX_H-.28, yell, .01)
    # wheels and tow bar
    for y in (last-.20, far+.20):
        for x in (-1.12,):
            tube((x, y-.07, .20), (x, y+.07, .20), .20, blk, 40); tube((x, y-.075, .20), (x, y+.075, .20), .105, galv, 24)
    tube((-1.12, last-.2, .2), (-1.12, far+.2, .2), .025, galv)
    box(-.95, -.38, last-.062, last-.056, .34, .50, white); text('GREYHOUSE', (-.665, last-.066, .42), .093, navy)
    # a little light inside, as the mesh roof lets through
    for k in range(6): area((-.75, TRAP_Y+k*BAY, BOX_H-.04), (-.75, TRAP_Y+k*BAY, 0), .5, 1.6, (1, .9, .78))

def rail(x0, x1, y=RAIL_Y, spacing=2.):
    w = wear(mat('railw', (.80, .81, .82), .35), .18, 5); k = x0; kerb = mat('kerb', (.5, .5, .48), .9); steel = wear(mat('hr', (.45, .46, .48), .35, .9), .4)
    tube((x0-1, y, .62), (x1+1, y, .62), .042, w, 20)
    while k < x1+.01:
        tube((k, y+.16, 0), (k, y+.16, .45), .028, w); tube((k, y+.16, .45), (k, y, .62), .028, w); k += spacing
    box(x0-1, x1+1, y-.10, y-.04, 0, .13, kerb, .01); box(x0-1, x1+1, y-.17, y-.11, .10, .16, steel, .006)     # kerb, and the hare's running rail

def flood_light(strength=1.):
    """Even light from high towers on the camera's side and behind, like a floodlit track."""
    for x, y, p in ((-16, -9, 1.), (14, -9, 1.), (-12, 34, .85), (16, 34, .85)):
        spot((x, y, 15), (x*.12, 10.5, 0), 23000*p*strength, 62, .9, (1, .97, .92) if y < 0 else (.86, .93, 1))

def blob_lure(x, y):
    fur = mat('lure', (.85, .42, .10), .95); orange = mat('lure2', (.95, .25, .02), .8); st = mat('arm', (.4, .41, .43), .4, .9)
    tube((x, y, .13), (x, y-.55, .33), .016, st); box(x-.16, x+.16, y-.07, y+.07, .10, .2, st, .02)
    rr = random.Random(5)
    for k in range(9):                                                  # a stuffed sleeve with streamers flying back
        u = k/8; me = bpy.data.meshes.new('lu'); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=.085*math.sin(.5+u*2.2)+.02); bm.to_mesh(me); bm.free()
        for p in me.polygons: p.use_smooth = True
        me.materials.append(fur if k % 3 else orange); o = link(bpy.data.objects.new('lu', me)); o.location = (x+.22-u*.48, y-.56, .34+.015*math.sin(k)); o.scale = (1.3, 1, 1)
        d = o.modifiers.new('d', 'DISPLACE'); t = bpy.data.textures.new('c', 'CLOUDS'); t.noise_scale = .03; d.texture = t; d.strength = .05
    for k in range(16):
        z = .34+rr.uniform(-.05, .05); yy = y-.56+rr.uniform(-.04, .04); tube((x-.22, yy, z), (x-.22-rr.uniform(.18, .42), yy, z+rr.uniform(-.06, .08)), .007, fur if k % 2 else orange, 6)

# ---------------------------------------------------------------- shots
if shot in ('strip', 'strip-test'):
    ppl = make_people(); world((.05, .08, .16), .55); sc.render.film_transparent = True
    stand(ppl, 0); trees(-2, 122, 108, 26)
    # neighbours either side, so light and shadow carry across the join
    for k in range(4): area((15+k*30, 60, 14), (15+k*30, 86, 2), 14, 2600, (.95, .97, 1), 3)
    if shot == 'strip': ortho(60, 6.6, 120, 4320, 504); render(H_+'strip', 4320, 504, 96)           # z from -0.4 to 13.6
    else: ortho(22, 6.6, 34, 1600, 660); render('strip-test', 1600, 660, 48)
elif shot == 'rail':
    sc.render.film_transparent = True; world((.10, .14, .24), .8); rail(-8, 12); flood_light(); ortho(2, .36, 4, 960, 180); render('rail', 960, 180, 160)
elif shot == 'running-rail':                                            # white racecourse rail, 4 m that repeats
    sc.render.film_transparent = True; world((.10, .14, .24), .8); flood_light(); w = wear(mat('railw', (.84, .85, .86), .32), .10, 5)
    tube((-9, RAIL_Y, 1.12), (13, RAIL_Y, 1.12), .062, w, 24)
    for k in range(-4, 7): tube((k*2., RAIL_Y+.34, 0), (k*2., RAIL_Y+.34, .70), .035, w); tube((k*2., RAIL_Y+.34, .70), (k*2., RAIL_Y, 1.12), .035, w)
    ortho(2, .62, 4, 960, 312); render('h-rail', 960, 312, 160)
elif shot == 'wall':                                                    # a circuit's concrete wall and catch fence, 4 m that repeats
    sc.render.film_transparent = True; world((.10, .14, .24), .8); flood_light()
    con = wear(mat('con', (.62, .62, .6), .85), .3, 3); tex(con, PH+'concrete_wall_008_Diffuse.jpg', .45, tint=(.95, .95, .92))
    red = wear(mat('cr', (.55, .02, .025), .6), .25, 4); white = wear(mat('cw', (.85, .85, .83), .6), .2, 4)
    steel = wear(mat('fs', (.55, .57, .6), .35, .9), .3); wire = mat('fw', (.62, .64, .67), .4, .85)
    x0, x1, top = -9, 13, .95
    box(x0, x1, RAIL_Y, RAIL_Y+.6, 0, top, con, .03)                     # the wall, with a painted face of red and white blocks
    for k in range(-4, 6):
        box(k*2.+.01, k*2.+1.99, RAIL_Y-.004, RAIL_Y, .08, top-.06, red if k % 2 else white, .004)
    box(x0, x1, RAIL_Y-.01, RAIL_Y+.62, top-.03, top+.02, con, .01)
    for k in range(-2, 4):                                              # posts every 4 m, leaning a little towards the track
        tube((k*4., RAIL_Y+.42, top), (k*4., RAIL_Y+.42, 3.05), .045, steel, 14); tube((k*4., RAIL_Y+.42, 3.05), (k*4., RAIL_Y+.12, 3.4), .045, steel, 14)
    for z in (top+.12, 1.9, 3.0): tube((x0, RAIL_Y+.40, z), (x1, RAIL_Y+.40, z), .009, steel, 8)  # cables
    for k in range(-90, 132):                                           # the mesh, 10 cm diamonds
        x = k*.1; h = 3.0-top-.1
        tube((x, RAIL_Y+.38, top+.1), (x+h, RAIL_Y+.38, 3.0), .0045, wire, 5); tube((x, RAIL_Y+.385, top+.1), (x-h, RAIL_Y+.385, 3.0), .0045, wire, 5)
    ortho(2, 1.66, 4, 960, 840); render('m-rail', 960, 840, 160)        # z from -0.09 to 3.41
elif shot == 'lure':
    sc.render.film_transparent = True; world((.10, .14, .24), .9); blob_lure(0, RAIL_Y-.14); flood_light(); ortho(-.18, .30, 1.2, 420, 210); render('lure', 420, 210, 160)
elif shot == 'post':
    sc.render.film_transparent = True; world((.10, .14, .24), .8); flood_light()
    w = wear(mat('pw', (.82, .82, .8), .35), .15); r = wear(mat('pr', (.62, .012, .02), .35), .12); blk = mat('pb', (.015, .015, .018), .5); lamp = mat('pl', (1, 1, 1), emit=22, emit_color=(1, .95, .85))
    for k in range(6): tube((0, RAIL_Y+.3, k*.36), (0, RAIL_Y+.3, k*.36+.36), .062, w if k % 2 else r, 28)
    tube((0, RAIL_Y+.22, 2.38), (0, RAIL_Y+.32, 2.38), .40, w, 64); tube((0, RAIL_Y+.20, 2.38), (0, RAIL_Y+.30, 2.38), .34, r, 64); tube((0, RAIL_Y+.18, 2.38), (0, RAIL_Y+.28, 2.38), .20, w, 64)
    box(-.62, .62, RAIL_Y+.2, RAIL_Y+.27, 1.50, 1.88, blk, .02); text('FINISH', (0, RAIL_Y+.19, 1.69), .29, mat('pt', (1, 1, 1), emit=2.5))
    box(-.30, -.12, RAIL_Y+.05, RAIL_Y+.25, 1.94, 2.04, blk, .01); box(-.28, -.14, RAIL_Y+.045, RAIL_Y+.05, 1.95, 2.03, lamp); box(.12, .30, RAIL_Y+.05, RAIL_Y+.25, 1.94, 2.04, blk, .01); box(.14, .28, RAIL_Y+.045, RAIL_Y+.05, 1.95, 2.03, lamp)
    ortho(0, 1.65, 1.4, 336, 816); sc.camera.data.ortho_scale = 3.4; render('post', 336, 816, 160)
elif shot == 'infield':                                                  # 40 m that repeats, 35 m away
    sc.render.film_transparent = True; world((.08, .11, .2), .8)
    hedge = mat('hedge', (.018, .05, .012), .8); n = hedge.node_tree.nodes; nz = n.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 28; bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1; bp.inputs['Distance'].default_value = .12
    hedge.node_tree.links.new(nz.outputs[0], bp.inputs['Height']); hedge.node_tree.links.new(bp.outputs[0], bsdf(hedge).inputs['Normal'])
    def bush(x0, x1, h):
        me = bpy.data.meshes.new('h'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=2, y_segments=2, size=1); bm.free()
        o = box(x0, x1, 34.6, 35.4, 0, h, hedge); s = o.modifiers.new('s', 'SUBSURF'); s.subdivision_type = 'SIMPLE'; s.levels = s.render_levels = 6; d = o.modifiers.new('d', 'DISPLACE'); t = bpy.data.textures.new('c', 'CLOUDS'); t.noise_scale = .16; d.texture = t; d.texture_coords = 'GLOBAL'; d.strength = .22
    for a, b, h in ((1, 9, .62), (10.2, 13, .9), (25, 31, .62), (32.2, 39, .7), (41, 52, .62), (53.5, 57, .85), (59, 66, .6), (67.5, 70, .9), (71.5, 79, .66)): bush(a, b, h)
    fl = [mat('f1', (.7, .03, .05), .7), mat('f2', (.85, .6, .05), .7), mat('f3', (.8, .8, .82), .7)]
    for k in range(330):
        x = R.choice((R.uniform(1, 13), R.uniform(25, 39), R.uniform(41, 57), R.uniform(59, 79))); me = None; o = tube((x, R.uniform(33.6, 34.2), .12), (x, 34, R.uniform(.2, .3)), .026, R.choice(fl), 6)
    blk = mat('b', (.015, .017, .02), .5); st = mat('s', (.5, .52, .55), .4, .9); am = mat('am', (1, .6, .1), emit=6, emit_color=(1, .5, .06)); wh = mat('wh', (1, 1, 1), emit=3)
    box(15, 22.6, 35, 35.5, 1.0, 4.1, blk, .04)                          # big screen
    sc_m = mat('scr', (.004, .010, .030), .55, emit=.10, emit_color=(.03, .09, .30)); box(15.15, 22.45, 34.97, 35.0, 1.12, 3.98, sc_m)
    text('GREYHOUSE', (18.8, 34.9, 3.35), .78, mat('gold', (1, .8, .3), emit=3.5, emit_color=(1, .74, .25))); text('RACE NIGHT', (18.8, 34.9, 2.45), .62, wh); text('A RACE EVERY 2 MINUTES' if HORSES else 'A RACE EVERY 4½ MINUTES', (18.8, 34.9, 1.65), .36, am)
    for x in (16.2, 21.4): box(x-.1, x+.1, 35.1, 35.4, 0, 1.0, st)
    for x in (0, 24, 40, 58):
        if x < 79: tube((x+.6, 35, 0), (x+.6, 35, 3.4), .045, blk); box(x+.35, x+.85, 34.8, 35.2, 3.4, 3.48, mat('lh', (1, 1, 1), emit=24, emit_color=(1, .9, .72)))
    for k in range(6): spot((7+k*13, 14, 13), (7+k*13, 35, 0), 13000, 70, .8)
    ortho(40, 2.3, 80, 4000, 250); render(H_+'infield', 4000, 250, 128)      # z from -0.2 to 4.8
elif shot == 'gate':                                                     # seen from the race camera
    k = float(next(a for a in sys.argv[2:] if a.replace('.', '').isdigit())); sc.render.film_transparent = True
    world((.10, .14, .24), .8); flood_light(1.6); gate(k)
    g = box(-14, 16, 8, 30, -.1, 0, mat('turfc', (.06, .12, .035), .95)); g.is_shadow_catcher = True
    c = bpy.data.cameras.new('c'); W_, H_2 = 1040, 520; c.lens = 36*FOCAL/W_; c.sensor_width = 36; c.shift_y = -(.5-.35)*H_2/W_; c.clip_end = 400
    o = link(bpy.data.objects.new('c', c)); o.location = (1.9, 0, CAM_H); o.rotation_euler = (math.pi/2, 0, 0); sc.camera = o
    sc.render.use_border = True; sc.render.use_crop_to_border = True
    sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = 0, .56, .02, .86
    render(f'h-traps-{int(k*100):03d}', 2496, 1248, 128)
elif shot == 'traps':                                                    # seen from the race camera
    k = float(next(a for a in sys.argv[2:] if a.replace('.', '').isdigit())); sc.render.film_transparent = True
    world((.10, .14, .24), .8); flood_light(); traps(k)
    catcher = mat('sandc', (.45, .33, .22), .95); g = box(-12, 14, 4, 22, -.1, 0, catcher); g.is_shadow_catcher = True
    c = bpy.data.cameras.new('c'); W_, H_ = 1040, 520; c.lens = 36*FOCAL/W_; c.sensor_width = 36; c.shift_y = -(.5-.35)*H_/W_; c.clip_end = 400
    o = link(bpy.data.objects.new('c', c)); o.location = (1.9, 0, CAM_H); o.rotation_euler = (math.pi/2, 0, 0); sc.camera = o
    sc.render.use_border = True; sc.render.use_crop_to_border = True
    sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = 0, .56, .02, .86
    render(f'traps-{int(k*100):03d}', 2496, 1248, 128)
elif shot == 'hero':
    ppl = make_people(); world((.05, .08, .17), .5, None)
    sk = sc.world.node_tree; N = sk.nodes; tc = N.new('ShaderNodeTexCoord'); sep = N.new('ShaderNodeSeparateXYZ'); rp = N.new('ShaderNodeValToRGB'); bg = next(n for n in N if n.type == 'BACKGROUND')
    sk.links.new(tc.outputs['Generated'], sep.inputs[0]); sk.links.new(sep.outputs[2], rp.inputs[0]); sk.links.new(rp.outputs[0], bg.inputs[0])
    e = rp.color_ramp.elements; e[0].position = 0; e[0].color = (.20, .17, .22, 1); e[1].position = .5; e[1].color = (.012, .022, .065, 1); q = e.new(.10); q.color = (.07, .09, .19, 1); bg.inputs[1].default_value = .9
    if HORSES:
        gate(0.); w = wear(mat('railw', (.84, .85, .86), .32), .10, 5); tube((-160, RAIL_Y, 1.12), (30, RAIL_Y, 1.12), .062, w, 24)
        for k in range(-70, 14): tube((k*2., RAIL_Y+.34, 0), (k*2., RAIL_Y+.34, .70), .035, w); tube((k*2., RAIL_Y+.34, .70), (k*2., RAIL_Y, 1.12), .035, w)
        for x, y, p in ((14, 2, 1.), (-14, 2, .8), (-12, 40, .8), (16, 38, .8)): spot((x, y, 16), (x*.12, 17, 0), 36000*p, 66, .9, (1, .97, .92) if y < 10 else (.86, .93, 1))
    else: traps(0.); rail(-60, 20); flood_light(1.15)
    before = set(bpy.data.objects); stand(ppl, -158, 1.); stand(ppl, -38, 1.)
    for o in set(bpy.data.objects)-before: o.location.y -= 40
    trees(-200, 60, 85, 60); dk, fl = mat('mast', (.05, .055, .06), .5, .6), mat('mf', (1, 1, 1), emit=90, emit_color=(.92, .96, 1))
    for mx, my in ((-34, 17.5), (-78, 15)):
        tube((mx, my, 0), (mx, my, 12.5), .16, dk)
        for r in range(2):
            for j in range(5): box(mx+.2, mx+.3, my-1.5+j*.66, my-1.0+j*.66, 11.7+r*.75, 12.2+r*.75, fl)
        box(mx, mx+.2, my-1.7, my+1.8, 11.5, 13.1, dk)
    for k in range(9): area((-165+k*28, 22, 15), (-165+k*28, 46, 2), 14, 2000, (.95, .97, 1), 3)
    if HORSES:                                                            # turf everywhere, cut in bands
        gr = [grass('g1', (.62, 1.05, .50)), grass('g2', (.44, .78, .36))]
        for k in range(-26, 7): box(k*6., k*6.+6, -20, RAIL_Y, -.2, .0, gr[k % 2])
        box(-260, 60, RAIL_Y, 46, -.2, 0, gr[1])
    sand = mat('sand', (.5, .38, .26), .93); tex(sand, PH+'damp_sand_Diffuse.jpg', .42, tint=(.95, .85, .72)); tex(sand, PH+'damp_sand_Diffuse.jpg', .42, socket=None, bump=1.)
    turf = grass()
    me = bpy.data.meshes.new('g'); bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=260, y_segments=110, size=1)
    for v in bm.verts:                                                   # raked sand, scuffed by feet
        v.co.x = v.co.x*13-5; v.co.y = v.co.y*6.2+7.7
    bm.to_mesh(me); bm.free(); me.materials.append(sand); 
    if HORSES: me = bpy.data.meshes.new('none')
    g = link(bpy.data.objects.new('g', me)); s = g.modifiers.new('s', 'SUBSURF'); s.levels = s.render_levels = 2
    for size, amt in ((.16, .030), (.55, .035)):
        t = bpy.data.textures.new('c', 'CLOUDS'); t.noise_scale = size; d = g.modifiers.new('d', 'DISPLACE'); d.texture = t; d.strength = amt; d.mid_level = .75
    if not HORSES: box(-260, 60, -20, 14, -.2, -.03, sand); box(-260, 60, 14, 36, -.2, 0, turf); box(-260, 60, 36, 41.5, -.2, .01, sand)
    box(-260, 60, 41.5, 110, -.2, .02, mat('apron', (.2, .2, .2), .9))
    # tufts along the kerb
    bl = mat('blade', (.05, .13, .025), .7); tuft = []
    for k in range(5):
        me = bpy.data.meshes.new('tf'); bm = bmesh.new()
        for j in range(46):
            x, y, h, a = R.gauss(0, .06), R.gauss(0, .06), R.uniform(.05, .13), R.uniform(0, 6.28); dx, dy = math.cos(a)*.004, math.sin(a)*.004; lx, ly = R.gauss(0, .03), R.gauss(0, .03)
            bm.faces.new([bm.verts.new(p) for p in ((x-dx, y-dy, 0), (x+dx, y+dy, 0), (x+lx, y+ly, h))])
        bm.to_mesh(me); bm.free(); me.materials.append(bl); tuft.append(me)
    for k in range(9000): o = link(bpy.data.objects.new('tf', R.choice(tuft))); u = R.random()**2; o.location = (R.uniform(-14, 9), 9.+R.random()*14, 0) if HORSES else (R.uniform(-22, 6), 14.0+u*9, 0); o.rotation_euler[2] = R.uniform(0, 6)
    # two handlers in white coats behind the traps
    c = bpy.data.cameras.new('c'); c.lens = 31; c.sensor_width = 36; c.clip_end = 600; c.dof.use_dof = True; c.dof.focus_distance = 5.6; c.dof.aperture_fstop = 2.2
    o = link(bpy.data.objects.new('c', c)); o.location = (4.4, 6.0, 1.18); o.rotation_euler = (Vector((-.9, 11.1, 1.22))-o.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = o
    if HORSES: c.lens = 29; c.dof.focus_distance = 8.5; o.location = (5.6, 10.2, 1.75); o.rotation_euler = (Vector((-1.0, 18.1, 1.75))-o.location).to_track_quat('-Z', 'Y').to_euler()
    render(H_+'hero', 1920, 960, 160)
