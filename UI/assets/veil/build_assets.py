"""Run in Blender background mode to build VEIL Stage 2.4 Thai Futurism chamber & RoverC assets."""
from pathlib import Path
import math
import random
import runpy
import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.context.preferences.filepaths.save_version = 0


# Runtime space: X right, Y up, Z toward operator (eye at (0,0,0) facing -Z).
# Blender space: X right, Y forward (-Z), Z up (+Y).
def space(xyz):
    x, y, z = xyz
    return (x, -z, y)


S_MAT = Matrix((
    (1, 0, 0, 0),
    (0, 0, -1, 0),
    (0, 1, 0, 0),
    (0, 0, 0, 1),
))
S_INV = S_MAT.inverted()


def runtime_rot_to_blender_euler(rx=0.0, ry=0.0, rz=0.0):
    """Convert Three.js YXZ Euler rotation into Blender Euler."""
    r_rt = Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(rz, 4, "Z")
    return (S_MAT @ r_rt @ S_INV).to_euler()


def material(name, rgb, metallic, roughness, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    if emission is not None and "Emission Color" in shader.inputs:
        shader.inputs["Emission Color"].default_value = (*emission, 1)
        shader.inputs["Emission Strength"].default_value = emission_strength
    return mat


# Distinct PBR surface hierarchy (Obsidian, Dark Wine/Burgundy, Imperial & Antique Gold)
graphite = material("Matte graphite", (.088, .085, .092), .36, .60)
satin_black = material("Satin black metal", (.046, .044, .049), .76, .35)
titanium = material("Brushed dark titanium", (.168, .162, .172), .86, .30)
lacquer = material("Deep black lacquer", (.022, .020, .023), .12, .18)
wall_lacquer = material("Chamber satin lacquer", (.022, .018, .021), .14, .42)
burgundy_acoustic = material("Deep burgundy acoustic", (.040, .008, .013), .18, .62)
wine_lacquer = material("Dark wine lacquer", (.024, .006, .010), .12, .22)
black_rubber = material("Isolation elastomer rubber", (.020, .019, .022), .02, .85)
gold = material("Champagne gold inlay", (.584, .371, .107), .90, .22)
bronze = material("Architectural bronze", (.314, .171, .047), .82, .34)
steel = material("Brushed stainless steel", (.36, .37, .39), .90, .28)
ivory = material("Warm ivory index", (.78, .72, .59), .08, .38)
pcb = material("RoverC carrier PCB", (.028, .052, .048), .22, .62)
copper_ribbon = material("CSI flex ribbon", (.32, .20, .12), .55, .42)
optic = material("Optical sapphire glass", (.012, .040, .050), .14, .06)
cove_warm = material("Architectural warm cove", (.84, .68, .42), .0, .45, emission=(.88, .68, .42), emission_strength=0.88)
act_led = material("Pi ACT indicator", (.18, .15, .10), .1, .25, emission=(.15, .12, .08), emission_strength=0.1)


def generate_textures():
    rng = random.Random(36024)
    size = 128
    base = bpy.data.images.new("VEIL machined graphite", width=size, height=size, alpha=False)
    pixels = []
    for y in range(size):
        grain = .008 * (math.sin(2 * math.pi * 19 * y / size) + math.sin(2 * math.pi * 41 * y / size))
        for _ in range(size):
            v = .102 + grain + rng.uniform(-.010, .010)
            pixels.extend((v, v * 1.02, v * 1.05, 1))
    base.pixels.foreach_set(pixels)
    base.pack()
    for mat, base_mix in ((graphite, 0.0), (titanium, 0.62), (satin_black, 0.25)):
        nodes = mat.node_tree.nodes
        shader = nodes.get("Principled BSDF")
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = base
        if base_mix > 0:
            mix = nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.inputs["Factor"].default_value = base_mix
            mix.inputs["B"].default_value = shader.inputs["Base Color"].default_value
            mat.node_tree.links.new(tex.outputs["Color"], mix.inputs["A"])
            mat.node_tree.links.new(mix.outputs["Result"], shader.inputs["Base Color"])
        else:
            mat.node_tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])


generate_textures()


def bevel(obj, width):
    if width <= 0:
        return
    mod = obj.modifiers.new("Machined edges", "BEVEL")
    mod.width = width
    mod.segments = 1 if width < .009 else 2
    normal = obj.modifiers.new("Weighted face normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True


def apply_box_uvs(obj):
    data = obj.data
    if not data.uv_layers:
        data.uv_layers.new(name="Surface UV")
    uv = data.uv_layers.active
    for polygon in data.polygons:
        n = polygon.normal
        axes = sorted(range(3), key=lambda i: abs(n[i]))[:2]
        for loop_index in polygon.loop_indices:
            co = data.vertices[data.loops[loop_index].vertex_index].co
            uv.data[loop_index].uv = tuple(co[a] * 2.2 for a in axes)


def mesh(name, vertices, faces, mat, edge=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata([space(v) for v in vertices], [], faces)
    data.update()
    editable = bmesh.new()
    editable.from_mesh(data)
    bmesh.ops.recalc_face_normals(editable, faces=editable.faces[:])
    editable.to_mesh(data)
    editable.free()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    apply_box_uvs(obj)
    if edge:
        bevel(obj, edge)
    return obj


def box(name, loc, size, mat, edge=.008, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=space(loc))
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if any(rot):
        obj.rotation_euler = runtime_rot_to_blender_euler(*rot)
    obj.data.materials.append(mat)
    apply_box_uvs(obj)
    if edge > 0:
        bevel(obj, edge)
    return obj


def cylinder(name, loc, radius, depth, axis, mat, segments=24, edge=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth, location=space(loc))
    obj = bpy.context.object
    obj.name = name
    obj.rotation_euler = Vector(space(axis)).to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    apply_box_uvs(obj)
    bev = min(radius * .16, .008) if edge is None else edge
    if bev > 0:
        bevel(obj, bev)
    return obj


def section_plate(name, outline, back, front, mat, edge):
    n = len(outline)
    verts = [plane(*point) for plane in (back, front) for point in outline]
    faces = [tuple(range(n)), tuple(range(n, n * 2))]
    faces.extend((i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n))
    return mesh(name, verts, faces, mat, edge)


def corner_loop(w, h, c, z, y=.06):
    return [(x, v + y, z) for x, v in [
        (-w + c, -h), (w - c, -h), (w, -h + c), (w, h - c),
        (w - c, h), (-w + c, h), (-w, h - c), (-w, -h + c),
    ]]


def surround(name, sections, mat, edge):
    vertices = [v for section in sections for v in corner_loop(*section)]
    faces = []
    for a in range(len(sections)):
        b = (a + 1) % len(sections)
        for i in range(8):
            j = (i + 1) % 8
            faces.append((8 * a + i, 8 * a + j, 8 * b + j, 8 * b + i))
    return mesh(name, vertices, [tuple(reversed(f)) for f in faces], mat, edge)


def add_dok_phikun_medallion(name, center_xyz, normal_axis, radius, depth, mat_petals, mat_core):
    """Precision-machined 8-petal Dok Phikun structural rosette with stepped housing."""
    cx, cy, cz = center_xyz
    nx, ny, nz = normal_axis
    axis = Vector(space((nx, ny, nz))).normalized()
    q = axis.to_track_quat("Z", "Y")
    sx, sy, sz = space(center_xyz)
    objs = []
    # Stepped machined outer bezel & recessed seat
    objs.append(cylinder(f"{name} | outer bezel", center_xyz, radius * 1.18, depth * 0.55, (nx, ny, nz), titanium, segments=32, edge=.004))
    objs.append(cylinder(f"{name} | inner disc", (cx + nx * depth * 0.08, cy + ny * depth * 0.08, cz + nz * depth * 0.08),
                         radius * 1.04, depth * 0.50, (nx, ny, nz), lacquer, segments=32, edge=.002))
    objs.append(cylinder(f"{name} | bronze ring", (cx + nx * depth * 0.16, cy + ny * depth * 0.16, cz + nz * depth * 0.16),
                         radius * 0.34, depth * 0.55, (nx, ny, nz), bronze, segments=24, edge=.002))
    objs.append(cylinder(f"{name} | core", (cx + nx * depth * 0.36, cy + ny * depth * 0.36, cz + nz * depth * 0.36),
                         radius * 0.19, depth * 0.75, (nx, ny, nz), mat_core, segments=20, edge=.002))
    petal_pts = [
        (radius * 0.30, 0.0),
        (radius * 0.46, radius * 0.105),
        (radius * 0.72, radius * 0.085),
        (radius * 0.94, 0.0),
        (radius * 0.72, -radius * 0.085),
        (radius * 0.46, -radius * 0.105),
    ]
    z0, z1 = depth * 0.12, depth * 0.60
    for i in range(8):
        ang = i * math.pi / 4
        ca, sa = math.cos(ang), math.sin(ang)
        verts_local = []
        for z_val in (z0, z1):
            for pr, pw in petal_pts:
                lx = pr * ca - pw * sa
                ly = pr * sa + pw * ca
                v = Vector((lx, ly, z_val))
                v.rotate(q)
                verts_local.append((sx + v.x, sy + v.y, sz + v.z))
        verts_runtime = [(vx, vz, -vy) for (vx, vy, vz) in verts_local]
        n = len(petal_pts)
        faces = [tuple(range(n)), tuple(range(n, n * 2))]
        faces.extend((k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n))
        objs.append(mesh(f"{name} | petal {i}", verts_runtime, faces, mat_petals, .0016))
    return objs


def add_chong_lom_panel(name, center_xyz, normal_axis, width, height, frame_mat, slat_mat, back_mat, step=0.115):
    """Recessed Thai woven architectural ventilation grille (Chong Lom) with deep shadow plenum."""
    cx, cy, cz = center_xyz
    nx, ny, nz = normal_axis
    rot_axis = Vector(space((nx, ny, nz))).normalized()
    q = rot_axis.to_track_quat("Z", "Y")
    sx, sy, sz = space((cx, cy, cz))

    def place_local(obj_name, lx, ly, lz, w, h, d, mat, rz=0.0, edge=.004):
        offset = Vector((lx, ly, lz))
        offset.rotate(q)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(sx + offset.x, sy + offset.y, sz + offset.z))
        obj = bpy.context.object
        obj.name = obj_name
        obj.dimensions = (w, h, d)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        local_q = Vector((math.cos(rz), math.sin(rz), 0)).to_track_quat("X", "Z")
        obj.rotation_euler = (q @ local_q).to_euler()
        obj.data.materials.append(mat)
        apply_box_uvs(obj)
        bevel(obj, edge)
        return obj

    objs = []
    # Deep shadow cavity + restrained warm top diffuser strip
    objs.append(place_local(f"{name} | plenum back", 0, 0, -0.042, width, height, 0.016, back_mat, edge=.003))
    rail = 0.044
    inner_w = width - rail * 2.0
    inner_h = height - rail * 2.0
    objs.append(place_local(f"{name} | inner cove", 0, inner_h / 2 - 0.014, -0.026, inner_w * 0.94, 0.014, 0.012, cove_warm, edge=.002))

    # Crossed woven diagonal lamellae on two clean levels
    hw = inner_w / 2 - 0.008
    hh = inner_h / 2 - 0.008
    max_k = int((hw + hh) / step) + 1
    for direction in (-1, 1):
        z_off = 0.005 * direction
        for k in range(-max_k, max_k + 1):
            c = k * step
            x_a, x_b = -hw, hw
            y_lo, y_hi = -hh - c, hh - c
            if direction < 0:
                x_a = max(x_a, -y_hi)
                x_b = min(x_b, -y_lo)
            else:
                x_a = max(x_a, y_lo)
                x_b = min(x_b, y_hi)
            if x_b - x_a < 0.045:
                continue
            xm = (x_a + x_b) / 2
            ym = direction * xm + c
            length = (x_b - x_a) * math.sqrt(2)
            objs.append(place_local(
                f"{name} | slat", xm, ym, z_off,
                length, 0.013, 0.009, slat_mat, rz=direction * math.pi / 4, edge=.0015,
            ))

    # Perimeter machined frame + corner fasteners
    objs.append(place_local(f"{name} | top rail", 0, height / 2 - rail / 2, 0.008, width, rail, 0.056, frame_mat, edge=.007))
    objs.append(place_local(f"{name} | bot rail", 0, -height / 2 + rail / 2, 0.008, width, rail, 0.056, frame_mat, edge=.007))
    objs.append(place_local(f"{name} | left rail", -width / 2 + rail / 2, 0, 0.008, rail, height - rail * 1.8, 0.056, frame_mat, edge=.007))
    objs.append(place_local(f"{name} | right rail", width / 2 - rail / 2, 0, 0.008, rail, height - rail * 1.8, 0.056, frame_mat, edge=.007))
    for fx in (-width / 2 + rail * 0.5, width / 2 - rail * 0.5):
        for fy in (-height / 2 + rail * 0.5, height / 2 - rail * 0.5):
            objs.append(place_local(f"{name} | fastener", fx, fy, 0.036, 0.012, 0.012, 0.006, steel, edge=.0015))
    return objs


def wall_span(name, x0, z0, x1, z1, y_bot, y_top, thickness, mat, edge=.010):
    dx, dz = x1 - x0, z1 - z0
    length = math.hypot(dx, dz)
    nx, nz = -dz / length * (thickness / 2), dx / length * (thickness / 2)
    verts = [
        (x0 - nx, y_bot, z0 - nz), (x1 - nx, y_bot, z1 - nz),
        (x1 + nx, y_bot, z1 + nz), (x0 + nx, y_bot, z0 + nz),
        (x0 - nx, y_top, z0 - nz), (x1 - nx, y_top, z1 - nz),
        (x1 + nx, y_top, z1 + nz), (x0 + nx, y_top, z0 + nz),
    ]
    faces = [
        (0, 3, 2, 1), (4, 5, 6, 7),
        (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
    ]
    return mesh(name, verts, faces, mat, edge)


# ==============================================================================
# 01 • OPTICAL CHAMBER — 360° Sealed Thai Futurism Embodied Perception Room
# ==============================================================================

# 1. Optical Aperture Frame (screen 2.64 m x 1.485 m at (0, 0.06, -1.80))
# Use deep black lacquer & matte graphite (never bright grey triangles in corners!)
surround("Outer baffle", [
    (1.33, .75, .10, -1.84),
    (1.42, .84, .14, -1.67),
    (1.56, .96, .18, -1.58),
    (1.62, 1.02, .20, -1.90),
    (1.33, .75, .10, -1.94),
], lacquer, .016)

surround("Optical isolation gasket", [
    (1.315, .742, .04, -1.86),
    (1.338, .765, .06, -1.78),
    (1.385, .812, .11, -1.70),
    (1.40, .825, .12, -1.76),
    (1.34, .765, .07, -1.89),
], black_rubber, .005)

surround("Aperture register trim", [
    (1.355, .780, .10, -1.695),
    (1.368, .792, .11, -1.685),
    (1.380, .803, .12, -1.685),
    (1.380, .803, .12, -1.705),
], bronze, .0025)

# Full-width front optical bulkhead & flanking matte graphite Kanok columns
box("Front optical bulkhead", (0, .06, -1.94), (3.40, 2.62, .12), wall_lacquer, .010)
box("Front lower dado apron", (0, -1.04, -1.78), (3.10, .28, .22), graphite, .016)
box("Front upper frieze", (0, 1.14, -1.78), (3.10, .26, .20), satin_black, .016)
box("Front upper cove", (0, 1.00, -1.72), (2.56, .024, .03), cove_warm, .004)

# 4-fold Prajam Yam axial index lugs around the optical frame
box("Aperture axial index top", (0, .875, -1.685), (.26, .034, .042), gold, .005)
box("Aperture axial index bot", (0, -.755, -1.685), (.26, .034, .042), gold, .005)
box("Aperture axial index port", (-1.40, .06, -1.685), (.034, .22, .042), gold, .005)
box("Aperture axial index stbd", (1.40, .06, -1.685), (.034, .22, .042), gold, .005)

# Dark satin-black & graphite diagonal corner bays (zero light-gray corner cutoff!)
for side in (-1, 1):
    wall_span(
        f"Front diagonal wall {'L' if side < 0 else 'R'}",
        side * 1.44, -1.92, side * 2.26, -1.02,
        -1.22, 1.38, .16, wall_lacquer, edge=.012,
    )
    wall_span(
        f"Front diagonal rib {'L' if side < 0 else 'R'}",
        side * 1.68, -1.66, side * 1.98, -1.30,
        -1.02, 1.18, .12, satin_black, edge=.012,
    )
    wall_span(
        f"Front diagonal acoustic panel {'L' if side < 0 else 'R'}",
        side * 1.56, -1.76, side * 2.12, -1.14,
        -.76, .94, .05, burgundy_acoustic, edge=.006,
    )
    wall_span(
        f"Front diagonal bronze inlay {'L' if side < 0 else 'R'}",
        side * 1.78, -1.52, side * 1.88, -1.40,
        -.62, .80, .03, bronze, edge=.003,
    )

# 2. Left & Right Full-Span Architectural Acoustic Bays (x = +-2.24, z = -1.12 .. +1.12)
for side in (-1, 1):
    tag = "Port" if side < 0 else "Starboard"
    box(f"{tag} outer structural wall", (side * 2.26, .06, 0), (.18, 2.62, 2.52), wall_lacquer, .014)
    # Continuous full-bay recessed burgundy acoustic backing + dado + frieze
    box(f"{tag} recessed wall field", (side * 2.16, .04, 0), (.04, 1.84, 2.26), burgundy_acoustic, .010)
    box(f"{tag} upper frieze", (side * 2.10, 1.08, 0), (.20, .26, 2.34), satin_black, .018)
    box(f"{tag} lower plinth", (side * 2.10, -1.04, 0), (.22, .28, 2.34), graphite, .018)
    box(f"{tag} warm cove strip", (side * 2.08, .93, 0), (.035, .026, 2.08), cove_warm, .004)
    box(f"{tag} bronze datum rail", (side * 2.09, -.89, 0), (.024, .020, 2.08), bronze, .003)

    # Four Kanok-chamfered full-height columns dividing the 3 lateral bays cleanly
    for pz in (-1.04, -.36, .36, 1.04):
        box(f"{tag} pilaster", (side * 2.10, .02, pz), (.16, 2.18, .15), titanium, .018)
        box(f"{tag} pilaster reveal", (side * 2.025, .02, pz), (.016, 1.82, .055), lacquer, .003)
        box(f"{tag} pilaster inlay", (side * 2.016, .02, pz), (.008, 1.66, .014), bronze, .002)

    # Fore & Aft bays: wide Chong Lom woven ventilation grilles filling the bay cleanly
    for bz in (-.70, .70):
        add_chong_lom_panel(
            f"{tag} Chong Lom {bz:+.2f}",
            (side * 2.12, .04, bz),
            (-side, 0, 0),
            .56, 1.38,
            titanium, satin_black, bronze,
        )

    # Center bay: layered Prajam Yam instrument coffer + Dok Phikun structural rosette
    box(f"{tag} center recess frame", (side * 2.12, .04, 0), (.06, 1.42, .56), satin_black, .012)
    box(f"{tag} center inner louver", (side * 2.09, .04, 0), (.03, 1.24, .44), wine_lacquer, .008)
    box(f"{tag} center meridian top", (side * 2.07, .48, 0), (.012, .34, .018), bronze, .002)
    box(f"{tag} center meridian bot", (side * 2.07, -.40, 0), (.012, .34, .018), bronze, .002)
    add_dok_phikun_medallion(
        f"{tag} Dok Phikun",
        (side * 2.07, .06, 0),
        (-side, 0, 0),
        .16, .034, gold, ivory,
    )

# 3. Rear Chamfer Bays & Aft Sanctuary Monument Wall (z = +1.88)
for side in (-1, 1):
    wall_span(
        f"Rear diagonal wall {'L' if side < 0 else 'R'}",
        side * 2.26, 1.02, side * 1.44, 1.92,
        -1.22, 1.38, .16, wall_lacquer, edge=.012,
    )
    wall_span(
        f"Rear diagonal rib {'L' if side < 0 else 'R'}",
        side * 1.98, 1.30, side * 1.68, 1.66,
        -1.02, 1.18, .12, satin_black, edge=.012,
    )
    wall_span(
        f"Rear diagonal acoustic panel {'L' if side < 0 else 'R'}",
        side * 2.12, 1.14, side * 1.56, 1.76,
        -.76, .94, .05, burgundy_acoustic, edge=.006,
    )
    wall_span(
        f"Rear diagonal bronze inlay {'L' if side < 0 else 'R'}",
        side * 1.88, 1.40, side * 1.78, 1.52,
        -.62, .80, .03, bronze, edge=.003,
    )

# Aft Wall sealed bulkhead + full-span architectural composition
box("Aft outer bulkhead", (0, .06, 1.94), (3.40, 2.62, .16), wall_lacquer, .016)
box("Aft recessed wall field", (0, .04, 1.84), (2.96, 1.84, .04), burgundy_acoustic, .010)
box("Aft upper frieze", (0, 1.08, 1.78), (3.00, .26, .20), satin_black, .018)
box("Aft warm cove strip", (0, .93, 1.75), (2.56, .026, .035), cove_warm, .004)
box("Aft lower plinth", (0, -1.04, 1.78), (3.00, .28, .22), graphite, .018)
box("Aft bronze datum rail", (0, -.89, 1.75), (2.56, .020, .024), bronze, .003)

# Aft central Prajam Yam sanctuary spine + flanking structural pilasters
for sx in (-1.22, -.44, .44, 1.22):
    box("Aft pilaster", (sx, .02, 1.78), (.14, 2.18, .16), titanium, .016)
    box("Aft pilaster inlay", (sx, .02, 1.695), (.014, 1.66, .012), bronze, .002)

box("Aft spine outer frame", (0, .04, 1.79), (.74, 1.44, .08), satin_black, .016)
box("Aft spine inner coffer", (0, .04, 1.748), (.56, 1.24, .03), wine_lacquer, .008)
box("Aft spine meridian", (0, .04, 1.730), (.020, 1.12, .012), bronze, .002)
add_dok_phikun_medallion("Aft Prajam Phikun", (0, .08, 1.720), (0, 0, -1), .19, .036, gold, ivory)

# Rear floor umbilical junction box connecting into floor cable raceway
box("Aft power junction housing", (0, -.92, 1.66), (.48, .22, .12), satin_black, .012)
box("Aft power junction latch", (0, -.92, 1.595), (.12, .04, .015), bronze, .003)

for side in (-1, 1):
    add_chong_lom_panel(
        f"Aft Chong Lom {'L' if side < 0 else 'R'}",
        (side * .83, .04, 1.78),
        (0, 0, -1),
        .62, 1.38,
        titanium, satin_black, bronze,
    )

# 4. Complete Floor Deck & Non-Overlapping Somatic Embodiment Plinth (y = -1.14)
box("Chamber floor deck", (0, -1.21, 0), (4.70, .14, 4.10), wall_lacquer, .04)
# Flush matte graphite calibrated deck + radial cable trenches
cylinder("Operator floor datum disc", (0, -1.132, -.08), 1.48, .014, (0, 1, 0), graphite, segments=48, edge=.004)
cylinder("Operator floor bronze ring", (0, -1.125, -.08), 1.18, .007, (0, 1, 0), bronze, segments=48, edge=.002)
cylinder("Operator floor inner lacquer", (0, -1.122, -.08), 1.155, .008, (0, 1, 0), wall_lacquer, segments=48, edge=.002)
for i in range(12):
    ang = i * math.pi / 6
    box("Operator floor tick", (math.sin(ang) * 1.29, -1.122, -.08 - math.cos(ang) * 1.29),
        (.016, .006, .10), bronze, .001, rot=(0, -ang, 0))
box("Floor center cable raceway", (0, -1.134, .82), (.16, .016, 1.56), satin_black, .004)
box("Floor forward cable raceway", (0, -1.134, -.64), (.16, .016, .76), satin_black, .004)
cylinder("Operator seat ring", (0, -1.122, .08), .36, .012, (0, 1, 0), titanium, segments=32, edge=.003)
cylinder("Operator seat bronze trim", (0, -1.114, .08), .30, .008, (0, 1, 0), bronze, segments=32, edge=.001)
cylinder("Operator seat center", (0, -1.108, .08), .275, .008, (0, 1, 0), lacquer, segments=32, edge=.001)

# Grounded Somatic Embodiment Plinth (widened cleanly so RoverC & Status Panel NEVER overlap!)
box("Somatic plinth base", (0, -.975, -1.16), (2.28, .33, .68), graphite, .028)
box("Somatic plinth chamfer riser", (0, -.80, -1.15), (2.18, .05, .60), satin_black, .014)
box("Somatic plinth upper deck", (0, -.762, -1.14), (2.10, .048, .56), lacquer, .014)
box("Somatic plinth front rail", (0, -.736, -.875), (1.96, .008, .014), bronze, .002)
# Recessed data bus conduit linking RoverC cradle (x=-0.60) to Status Lectern (x=+0.42)
box("Somatic plinth bus trench", (-.09, -.736, -1.12), (.54, .010, .052), satin_black, .003)
box("Somatic plinth bus copper line", (-.09, -.731, -1.12), (.50, .004, .014), bronze, .001)

# Left Zone: RoverC Calibration Cradle at x = -0.60, z = -1.12, top surface y = -0.730
cylinder("Rover calibration turntable", (-.60, -.744, -1.12), .29, .024, (0, 1, 0), titanium, segments=36, edge=.004)
cylinder("Rover turntable bronze ring", (-.60, -.732, -1.12), .265, .006, (0, 1, 0), bronze, segments=36, edge=.002)
cylinder("Rover turntable center pad", (-.60, -.730, -1.12), .248, .006, (0, 1, 0), lacquer, segments=36, edge=.002)

# Right Zone: Tilted Somatic Telemetry Lectern cleanly separated at x = +0.42, z = -1.10
# Support neck connecting lectern cleanly down into the plinth deck
box("Somatic telemetry pedestal neck", (.42, -.685, -1.18), (.46, .12, .12), satin_black, .010)
box("Somatic telemetry housing", (.42, -.578, -1.12), (1.00, .355, .062), titanium, .012, rot=(-.36, 0, 0))
box("Somatic telemetry bezel", (.42, -.578, -1.095), (.965, .330, .024), lacquer, .007, rot=(-.36, 0, 0))

# 5. Layered Ruean Thai Vaulted Acoustic Ceiling (y = +1.14 .. +1.48)
box("Ceiling outer deck", (0, 1.48, 0), (4.70, .14, 4.10), lacquer, .04)
for y_step, inset, mat_step in [(1.19, 0.0, graphite), (1.28, 0.22, satin_black), (1.37, 0.44, lacquer)]:
    w_span = 4.30 - inset * 2
    z_span = 3.66 - inset * 2
    box(f"Ceiling eave port {y_step:.2f}", (-w_span / 2 + .12, y_step, 0), (.28, .09, z_span), mat_step, .012)
    box(f"Ceiling eave stbd {y_step:.2f}", (w_span / 2 - .12, y_step, 0), (.28, .09, z_span), mat_step, .012)
    box(f"Ceiling eave fore {y_step:.2f}", (0, y_step, -z_span / 2 + .12), (w_span, .09, .28), mat_step, .012)
    box(f"Ceiling eave aft {y_step:.2f}", (0, y_step, z_span / 2 - .12), (w_span, .09, .28), mat_step, .012)

for z_rafter in (-1.26, -.86, .86, 1.26):
    profile = [
        (-2.00, 1.09), (-1.28, 1.25), (1.28, 1.25), (2.00, 1.09),
        (2.00, 1.16), (1.30, 1.33), (-1.30, 1.33), (-2.00, 1.16),
    ]
    section_plate("Ceiling | Ruean Thai rafter", profile,
                  lambda x, y, z=z_rafter: (x, y, z - .042),
                  lambda x, y, z=z_rafter: (x, y, z + .042), titanium, .010)
    box("Ceiling rafter bronze fillet", (0, 1.246, z_rafter), (2.40, .010, .014), bronze, .003)

for sx in (-1, 1):
    box("Ceiling coffer rim X", (sx * .74, 1.35, 0), (.10, .07, 1.56), titanium, .012)
    box("Ceiling coffer cove X", (sx * .66, 1.375, 0), (.028, .022, 1.30), cove_warm, .004)
for sz in (-1, 1):
    box("Ceiling coffer rim Z", (0, 1.35, sz * .74), (1.56, .07, .10), titanium, .012)
    box("Ceiling coffer cove Z", (0, 1.375, sz * .66), (1.30, .022, .028), cove_warm, .004)
cylinder("Ceiling coffer bronze ring", (0, 1.388, 0), .48, .012, (0, 1, 0), bronze, segments=40, edge=.003)
cylinder("Ceiling coffer center lacquer", (0, 1.385, 0), .44, .014, (0, 1, 0), wine_lacquer, segments=40, edge=.003)
add_dok_phikun_medallion("Ceiling Dok Phikun", (0, 1.368, 0), (0, -1, 0), .30, .036, gold, ivory)

shell = list(bpy.context.scene.objects)


# ==============================================================================
# 02 • ROVERC BODY & 03 • TILT CARRIAGE — Production Robotics Hardware
# ==============================================================================

def optics_land(index, count=4):
    outline = []
    for outer in (True, False):
        steps = range(11) if outer else reversed(range(11))
        for i in steps:
            t = i / 10
            a = (index + (t - .5) * .84) * 2 * math.pi / count
            r = .0445 + .0042 * math.sin(math.pi * t) if outer else .0342
            outline.append((r * math.sin(a), .268 + r * math.cos(a)))
    return section_plate("Optic | Prajam Yam register land", outline,
                         lambda x, y: (x, y, -.1705),
                         lambda x, y: (x, y, -.1755), lacquer, .0007)


# 1. RoverC Lower Chassis Deck & Structural Sub-Frame (exact bounds preserved)
base = box("RoverC base plate", (0, .030, 0), (.32, .070, .41), graphite, .009)
for vertex in base.data.vertices:
    if vertex.co.y > 0:
        vertex.co.y -= .0015

# Lower protective elastomer chin & tail bumper lips
box("Chassis | front chin lip", (0, -.002, -.198), (.27, .012, .020), black_rubber, .003)
box("Chassis | rear chin lip", (0, -.002, .198), (.27, .012, .020), black_rubber, .003)
# Top deck anodized mounting tray & recessed central channel
box("Chassis | top deck plate", (0, .066, -.01), (.28, .006, .35), satin_black, .002)
for fx in (-.125, .125):
    for fz in (-.165, .165):
        cylinder("Chassis | deck bolt", (fx, .0695, fz), .0045, .003, (0, 1, 0), steel, 12, edge=.0006)

# Swept Kanok front service armor plates + stainless socket fasteners + selective gold ticks
for side in (-1, 1):
    profile = [(side * x, y) for x, y in [
        (.004, .013), (.126, .013), (.143, .022),
        (.143, .044), (.136, .051), (.072, .051), (.043, .045), (.025, .032),
    ]]
    section_plate("Nose | Kanok tapered armor", profile,
                  lambda x, y: (x, y, -.203), lambda x, y: (x, y, -.2052), lacquer, .0008)
    for x in (.106, .122):
        cylinder("Nose | captive socket screw", (side * x, .024, -.2054), .0030, .0016, (0, 0, -1), steel, 12, edge=.0005)
    box("Nose | Kanok gold index", (side * .026, .026, -.2050), (.014, .0025, .0012), gold, .0003)

# 2. M5StickC Plus Controller Module (detailed OLED screen glass, bezel, M5 button, USB port)
box("M5StickC body", (0, .094, .065), (.22, .056, .19), lacquer, .007)
box("M5StickC anodized collar", (0, .068, .065), (.226, .008, .196), satin_black, .002)
box("M5StickC display bezel", (0, .1225, .056), (.146, .003, .112), satin_black, .0015)
box("M5StickC screen glass", (0, .1245, .056), (.128, .0025, .094), optic, .0008)
box("M5StickC primary M5 button", (0, .124, .126), (.036, .0035, .024), bronze, .001)
box("M5StickC side B button", (.111, .098, .048), (.004, .014, .022), steel, .001)
box("M5StickC USB-C shroud", (.065, .088, .161), (.026, .014, .006), steel, .001)
box("Module | inlaid register", (.084, .1235, .118), (.026, .0015, .004), gold, .0003)

# 3. Raspberry Pi 4 + Carrier PCB + Finned Anodized Heatsink + GPIO + Cable Routing
for sx in (-.106, .106):
    for sz in (-.138, -.022):
        cylinder("Pi | brass standoff", (sx, .079, sz), .0045, .024, (0, 1, 0), bronze, 10, edge=.0005)
box("Raspberry Pi carrier PCB", (0, .095, -.080), (.242, .010, .142), pcb, .002)
box("Raspberry Pi mainboard PCB", (0, .112, -.080), (.228, .008, .126), pcb, .002)
# Finned anodized aluminum heatsink block on Pi SoC
box("Pi | heatsink base", (-.022, .124, -.084), (.082, .010, .078), satin_black, .002)
for f_idx in range(-3, 4):
    box("Pi | heatsink fin", (-.022 + f_idx * .011, .135, -.084), (.0045, .014, .076), titanium, .001)
# GPIO 40-pin header block + rear USB/Ethernet IO cages
box("Pi | GPIO header shroud", (0, .124, -.028), (.138, .014, .016), black_rubber, .0015)
box("Pi | GPIO gold pin strip", (0, .132, -.028), (.130, .005, .009), gold, .0006)
box("Pi | Ethernet IO shield", (.088, .127, -.112), (.042, .026, .036), steel, .002)
box("Pi | USB stack shield", (.088, .127, -.062), (.038, .026, .038), steel, .002)

# Sleeved USB data cable routing from Pi to M5StickC
for c_idx, (cx, cy, cz, rx, ry, rz) in enumerate([
    (.088, .120, -.018, 0.25, 0.12, 0),
    (.084, .112, .012, -0.35, -0.18, 0),
    (.072, .098, .042, -0.55, -0.35, 0),
]):
    seg = cylinder(f"Cable | USB link {c_idx}", (cx, cy, cz), .0055, .038, (0, 0, 1), black_rubber, 12, edge=.001)
    seg.rotation_euler = runtime_rot_to_blender_euler(rx, ry, rz)

# Smooth continuous extruded CSI FFC ribbon cable from Pi CSI connector up to tilt camera PCB
ribbon_pts = [
    (-.056, .118, -.058),
    (-.056, .142, -.041),
    (-.056, .172, -.039),
    (-.056, .204, -.049),
    (-.056, .232, -.072),
    (-.056, .258, -.104),
]
ribbon_verts = []
ribbon_faces = []
hw_rib = 0.013
for px, py, pz in ribbon_pts:
    ribbon_verts.append((px - hw_rib, py, pz))
    ribbon_verts.append((px + hw_rib, py, pz))
for i in range(len(ribbon_pts) - 1):
    a = 2 * i
    b = 2 * i + 1
    c = 2 * (i + 1) + 1
    d = 2 * (i + 1)
    ribbon_faces.append((a, b, c, d))
rib_obj = mesh("Cable | CSI FFC continuous", ribbon_verts, ribbon_faces, copper_ribbon, 0)
solid = rib_obj.modifiers.new("Ribbon thickness", "SOLIDIFY")
solid.thickness = 0.0022
solid.offset = 0.0

# 4. 4 Detailed Mecanum Wheels (exact track +-0.165, +-0.125, radius 0.071)
for x in (-.165, .165):
    for z in (-.125, .125):
        sign = math.copysign(1, x)
        # Inner drive axle shaft & motor gearbox collar
        cylinder("Wheel | axle shaft", (x - sign * .038, .015, z), .011, .036, (1, 0, 0), steel, 14, edge=.0015)
        cylinder("Wheel | inner flange", (x - sign * .028, .015, z), .058, .008, (1, 0, 0), satin_black, 24, edge=.002)
        cylinder("Wheel | outer hub", (x, .015, z), .060, .062, (1, 0, 0), titanium, 24, edge=.004)
        cylinder("Wheel | lacquer service cap", (x + sign * .033, .015, z), .044, .004, (1, 0, 0), lacquer, 24, edge=.001)
        cylinder("Wheel | bronze collar", (x + sign * .0355, .015, z), .024, .002, (1, 0, 0), bronze, 16, edge=.0005)
        cylinder("Wheel | Dok Phikun hub nut", (x + sign * .0368, .015, z), .011, .002, (1, 0, 0), gold, 8, edge=.0004)
        for angle in range(0, 360, 45):
            r = math.radians(angle)
            rx_pos, ry_pos, rz_pos = x, .015 + math.sin(r) * .0655, z + math.cos(r) * .0655
            ax = (.78, .63 * math.cos(r), -.63 * math.sin(r))
            # Smooth 14-segment elastomer roller + steel axle pin
            cylinder("Mecanum roller", (rx_pos, ry_pos, rz_pos), .0155, .063, ax, black_rubber, segments=14, edge=.0035)
            cylinder("Roller pin", (rx_pos, ry_pos, rz_pos), .004, .068, ax, steel, segments=8, edge=.0005)

# 5. SG90 Tilt Servo + Twin Gimbal Yoke Mount + Swept Kanok Side Cheeks
box("Tilt servo base", (0, .170, -.092), (.134, .054, .088), satin_black, .007)
box("Tilt servo upper case", (0, .212, -.094), (.112, .052, .078), black_rubber, .006)
for sx in (-.062, .062):
    box("Servo | mounting ear", (sx, .188, -.092), (.014, .010, .048), satin_black, .002)
    cylinder("Servo | M2 fastener", (sx, .194, -.092), .0032, .004, (0, 1, 0), steel, 10, edge=.0005)
# Twin hinge bearings at exact tilt pivot (0, 0.228, -0.096)
for side in (-1, 1):
    cylinder("Servo hinge shaft", (side * .066, .228, -.096), .028, .018, (1, 0, 0), titanium, 20, edge=.003)
    cylinder("Hinge | bearing cap", (side * .076, .228, -.096), .019, .004, (1, 0, 0), lacquer, 20, edge=.0008)
    cylinder("Hinge | bronze ring", (side * .078, .228, -.096), .011, .002, (1, 0, 0), bronze, 16, edge=.0004)
    contour = [
        (-.157, .063), (-.136, .089), (-.085, .092), (-.035, .089),
        (.015, .08), (.067, .077), (.146, .078), (.159, .066), (.13, .064),
    ]
    section_plate("Carrier | Kanok service cheek", contour,
                  lambda z, y: (side * .142, y, z), lambda z, y: (side * .15, y, z), lacquer, .0013)
    for fz in (-.085, .075):
        cylinder("Cheek | flush pin", (side * .1505, .076, fz), .0028, .0015, (side, 0, 0), steel, 10, edge=.0004)

# 6. Open Rear Thai Woven Cooling Grille (Chong Lom) over recessed dark plenum
box("Rear vent | shadow plenum", (0, .063, .179), (.154, .010, .028), black_rubber, .001)
for direction in (-1, 1):
    for i in range(-6, 7):
        c = i * .014
        a, b = max(-.076, c - .014), min(.076, c + .014)
        if a >= b:
            continue
        z = .179 + direction * ((a + b) / 2 - c)
        rib = box("Rear vent | woven lamella", ((a + b) / 2, .071 + .0018 * direction, z),
                  ((b - a) * math.sqrt(2), .003, .0035), titanium, .0005)
        rib.rotation_euler.z = -direction * math.pi / 4
for z in (.164, .194):
    box("Rear vent | rolled rim", (0, .071, z), (.164, .009, .005), lacquer, .001)
for x in (-.08, .08):
    box("Rear vent | standoff", (x, .068, .179), (.006, .014, .032), lacquer, .001)

body = [obj for obj in bpy.context.scene.objects if obj not in shell]

# Dedicated Pi ACT Light indicator (kept unbatched for live light toggle)
box("Pi | ACT LED collar", (-.098, .122, -.032), (.026, .006, .018), satin_black, .001)
pi_act_led = box("PiActLight", (-.098, .126, -.032), (.020, .006, .012), act_led, .0015)

# 03 • Tilt Carriage (pivots at (0, 0.228, -0.096))
# Dual CNC yoke brackets clamping CSI camera board cleanly to the hinge
for side in (-1, 1):
    box("Tilt | yoke arm", (side * .068, .248, -.106), (.010, .046, .032), titanium, .0025)
    box("Tilt | yoke clamp", (side * .063, .268, -.120), (.012, .028, .026), satin_black, .002)
    cylinder("Tilt | yoke screw", (side * .073, .268, -.120), .0035, .004, (side, 0, 0), steel, 10, edge=.0005)

box("CSI camera board", (0, .268, -.122), (.131, .093, .024), pcb, .004)
box("CSI rear shield plate", (0, .268, -.108), (.122, .084, .008), satin_black, .002)
cylinder("Camera outer barrel", (0, .268, -.144), .050, .034, (0, 0, -1), graphite, 32, edge=.004)
cylinder("Camera knurled ring", (0, .268, -.156), .051, .012, (0, 0, -1), titanium, 32, edge=.002)
cylinder("Camera bronze collar", (0, .268, -.166), .0475, .006, (0, 0, -1), bronze, 32, edge=.0015)
cylinder("Camera inner baffle", (0, .268, -.168), .036, .008, (0, 0, -1), black_rubber, 28, edge=.001)

# Multi-stepped convex sapphire optical element
rings = [(.032, -.170), (.032, -.173), (.027, -.1748), (.018, -.1760), (.008, -.1765)]
segments = 40
verts = [(r * math.sin(2 * math.pi * j / segments), .268 + r * math.cos(2 * math.pi * j / segments), z)
         for r, z in rings for j in range(segments)]
faces = [(layer * segments + j, layer * segments + (j + 1) % segments,
          (layer + 1) * segments + (j + 1) % segments, (layer + 1) * segments + j)
         for layer in range(len(rings) - 1) for j in range(segments)]
faces += [tuple(range(segments)), tuple(range(len(verts) - segments, len(verts)))]
lens = mesh("Front optical element", verts, faces, optic)
for face in lens.data.polygons:
    face.use_smooth = True

# 4 Prajam Yam retaining lands + 12-o'clock champagne gold witness mark
for quarter in range(4):
    optics_land(quarter)
box("Optic | axial witness", (0, .309, -.1756), (.0028, .007, .0014), gold, .0003)

for side in (-1, 1):
    box("CSI shield | return", (side * .061, .268, -.138), (.006, .076, .012), lacquer, .0012)
    box("CSI shield | ivory index", (side * .054, .300, -.140), (.006, .0024, .0032), ivory, .0005)
    for fy in (.234, .302):
        cylinder("CSI | corner screw", (side * .057, fy, -.135), .0025, .002, (0, 0, -1), steel, 10, edge=.0004)

head = [obj for obj in bpy.context.scene.objects if obj not in shell and obj not in body and obj is not pi_act_led]

for label, members in (
    ("01 • Optical chamber", shell),
    ("02 • RoverC body", body),
    ("03 • Tilt carriage", head),
    ("05 • Live indicators", [pi_act_led]),
):
    collection = bpy.data.collections.new(label)
    bpy.context.scene.collection.children.link(collection)
    for obj in members:
        for old in list(obj.users_collection):
            old.objects.unlink(obj)
        collection.objects.link(obj)

pivot = bpy.data.objects.new("Tilt hinge • editable", None)
bpy.data.collections["03 • Tilt carriage"].objects.link(pivot)
pivot.location = space((0, .228, -.096))
pivot.empty_display_size = .024
bpy.context.view_layer.update()
for obj in head:
    obj.parent = pivot
    obj.matrix_parent_inverse = pivot.matrix_world.inverted()
bpy.context.scene.unit_settings.system = "METRIC"

bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "thai-embodiment.blend"))
runpy.run_path(str(ROOT / "export_assets.py"))
