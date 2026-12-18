"""Run in Blender background mode to build the VEIL Stage 2.4 DRIVE Aerospace Cockpit GLB."""
from pathlib import Path
import math
import random
import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT.parents[1] / "public" / "veil"

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.context.preferences.filepaths.save_version = 0

FLOOR_Y = -1.25
CEIL_Y = 2.35
ROOM_R = 4.65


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


def runtime_matrix(pos, rx=0.0, ry=0.0, rz=0.0):
    r_rt = Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X") @ Matrix.Rotation(rz, 4, "Z")
    t_rt = Matrix.Translation(Vector(pos))
    return S_MAT @ (t_rt @ r_rt) @ S_INV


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


graphite = material("Matte graphite", (.088, .085, .092), .36, .60)
satin_black = material("Satin black metal", (.046, .044, .049), .76, .35)
titanium = material("Brushed dark titanium", (.162, .156, .168), .86, .30)
lacquer = material("Deep black lacquer", (.020, .019, .022), .12, .18)
burgundy_acoustic = material("Deep burgundy acoustic", (.038, .007, .012), .18, .62)
wine_lacquer = material("Dark wine lacquer", (.022, .006, .010), .12, .22)
elastomer = material("Seat & bolster elastomer", (.011, .010, .011), .03, .62)
gold = material("Champagne gold inlay", (.584, .371, .107), .90, .22)
bronze = material("Architectural bronze", (.314, .171, .047), .82, .34)
steel = material("Brushed stainless steel", (.36, .37, .39), .90, .28)
cove_warm = material("Architectural warm cove", (.84, .68, .42), .0, .45, emission=(.88, .68, .42), emission_strength=0.90)


def generate_textures():
    rng = random.Random(2408)
    size = 128
    base = bpy.data.images.new("DRIVE machined graphite", width=size, height=size, alpha=False)
    pixels = []
    for y in range(size):
        grain = .008 * (math.sin(2 * math.pi * 17 * y / size) + math.sin(2 * math.pi * 39 * y / size))
        for _ in range(size):
            v = .100 + grain + rng.uniform(-.010, .010)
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
    mod.segments = 1 if width < .011 else 2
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
            uv.data[loop_index].uv = tuple(co[a] * 1.6 for a in axes)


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


def box(name, loc, size, mat, edge=.010, rot=(0, 0, 0)):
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


def cylinder(name, loc, radius, depth, axis, mat, segments=32, edge=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth, location=space(loc))
    obj = bpy.context.object
    obj.name = name
    obj.rotation_euler = Vector(space(axis)).to_track_quat("Z", "Y").to_euler()
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    apply_box_uvs(obj)
    bev = min(radius * .14, .008) if edge is None else edge
    if bev > 0:
        bevel(obj, bev)
    return obj


def add_local_box(name, parent_mat, local_pos, size, mat, edge=.008):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = (size[0], size[2], size[1])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    lx, ly, lz = local_pos
    local_t = Matrix.Translation(Vector((lx, -lz, ly)))
    obj.matrix_world = parent_mat @ local_t
    obj.data.materials.append(mat)
    apply_box_uvs(obj)
    if edge > 0:
        bevel(obj, edge)
    return obj


def add_local_cylinder(name, parent_mat, local_pos, radius, depth, mat, segments=28, edge=.003):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=radius, depth=depth)
    obj = bpy.context.object
    obj.name = name
    lx, ly, lz = local_pos
    local_t = Matrix.Translation(Vector((lx, -lz, ly)))
    obj.matrix_world = parent_mat @ local_t
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = len(face.vertices) == 4
    apply_box_uvs(obj)
    if edge > 0:
        bevel(obj, edge)
    return obj


def add_chong_lom_panel(name, center_xyz, normal_axis, width, height, frame_mat, slat_mat, back_mat, step=0.14):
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

    place_local(f"{name} | plenum back", 0, 0, -0.04, width, height, 0.018, back_mat, edge=.003)
    rail = 0.048
    inner_w = width - rail * 2.0
    inner_h = height - rail * 2.0
    place_local(f"{name} | inner cove", 0, inner_h / 2 - 0.015, -0.025, inner_w * 0.94, 0.014, 0.012, cove_warm, edge=.002)

    hw = inner_w / 2 - 0.010
    hh = inner_h / 2 - 0.010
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
            if x_b - x_a < 0.06:
                continue
            xm = (x_a + x_b) / 2
            ym = direction * xm + c
            length = (x_b - x_a) * math.sqrt(2)
            place_local(f"{name} | slat", xm, ym, z_off, length, 0.015, 0.010, slat_mat, rz=direction * math.pi / 4, edge=.0015)

    place_local(f"{name} | top rail", 0, height / 2 - rail / 2, 0.008, width, rail, 0.056, frame_mat, edge=.007)
    place_local(f"{name} | bot rail", 0, -height / 2 + rail / 2, 0.008, width, rail, 0.056, frame_mat, edge=.007)
    place_local(f"{name} | left rail", -width / 2 + rail / 2, 0, 0.008, rail, height - rail * 1.8, 0.056, frame_mat, edge=.007)
    place_local(f"{name} | right rail", width / 2 - rail / 2, 0, 0.008, rail, height - rail * 1.8, 0.056, frame_mat, edge=.007)


def add_dok_phikun_medallion(name, center_xyz, normal_axis, radius, depth, mat_petals, mat_core):
    cx, cy, cz = center_xyz
    nx, ny, nz = normal_axis
    axis = Vector(space((nx, ny, nz))).normalized()
    q = axis.to_track_quat("Z", "Y")
    sx, sy, sz = space(center_xyz)
    cylinder(f"{name} | bezel", center_xyz, radius * 1.16, depth * 0.52, (nx, ny, nz), titanium, segments=32, edge=.004)
    cylinder(f"{name} | inner", (cx + nx * depth * 0.08, cy + ny * depth * 0.08, cz + nz * depth * 0.08),
             radius * 1.02, depth * 0.48, (nx, ny, nz), lacquer, segments=32, edge=.002)
    cylinder(f"{name} | core", (cx + nx * depth * 0.34, cy + ny * depth * 0.34, cz + nz * depth * 0.34),
             radius * 0.20, depth * 0.72, (nx, ny, nz), mat_core, segments=20, edge=.002)
    petal_pts = [
        (radius * 0.28, 0.0), (radius * 0.46, radius * 0.10), (radius * 0.72, radius * 0.085),
        (radius * 0.94, 0.0), (radius * 0.72, -radius * 0.085), (radius * 0.46, -radius * 0.10),
    ]
    z0, z1 = depth * 0.12, depth * 0.58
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
        mesh(f"{name} | petal {i}", verts_runtime, faces, mat_petals, .0018)


# ---- Thai ornament kit (runtime space; u = right, v = up, w = toward viewer) ----
def _rt(center, right, up, normal, u, v, w):
    return tuple(center[k] + right[k] * u + up[k] * v + normal[k] * w for k in range(3))


def ornament_plate(name, pts, center, right, up, normal, depth, mat, edge=0):
    n = len(pts)
    verts = [_rt(center, right, up, normal, u, v, w) for w in (0.0, depth) for u, v in pts]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces += [(k, (k + 1) % n, (k + 1) % n + n, k + n) for k in range(n)]
    return mesh(name, verts, faces, mat, edge)


def ornament_frame(name, outer, inner, center, right, up, normal, depth, mat, edge=0):
    n = len(outer)
    rings = [outer, inner]
    verts = [_rt(center, right, up, normal, u, v, w) for w in (0.0, depth) for ring in rings for u, v in ring]
    o0, i0, o1, i1 = 0, n, 2 * n, 3 * n
    faces = []
    for k in range(n):
        j = (k + 1) % n
        faces += [(o1 + k, o1 + j, i1 + j, i1 + k), (o0 + j, o0 + k, i0 + k, i0 + j),
                  (o0 + k, o0 + j, o1 + j, o1 + k), (i0 + j, i0 + k, i1 + k, i1 + j)]
    return mesh(name, verts, faces, mat, edge)


def _diamond(s, cu=0.0, cv=0.0):
    return [(cu, cv + s), (cu - s, cv), (cu, cv - s), (cu + s, cv)]


def _lens(a, b, cu, cv, along_u, steps=12):
    pts = []
    for k in range(steps):
        t = 2 * math.pi * k / steps
        x, y = a * math.cos(t), b * math.sin(t)
        pts.append((cu + x, cv + y) if along_u else (cu + y, cv + x))
    return pts


def prajam_yam(name, center, right, up, normal, s, frame_mat, petal_mat, depth=.006):
    """Prajam Yam (ประจำยาม): rhombus frame, four lens petals, central bead."""
    ornament_frame(f"{name} | rhombus", _diamond(s), _diamond(s * .78), center, right, up, normal, depth, frame_mat)
    d = s * .36
    for du, dv in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ornament_plate(f"{name} | petal", _lens(s * .2, s * .11, du * d, dv * d, du != 0),
                       center, right, up, normal, depth * .8, petal_mat)
    ornament_plate(f"{name} | bead", _diamond(s * .1), center, right, up, normal, depth * 1.4, frame_mat)


def kanok_flame(height, width, lean=0.0, steps=18):
    """Kanok (กระหนก) flame leaf: swollen base, waisted body, curled tip."""
    left, right = [], []
    for i in range(steps + 1):
        t = i / steps
        half = width * (math.sin(math.pi * min(1, t * 1.08)) ** .75) * (1 - .55 * t) * .5
        cx = lean * width * (t ** 2) * 1.1 + .12 * width * math.sin(t * math.pi * 1.6) * t
        left.append((cx - half, t * height))
        right.append((cx + half, t * height))
    return left + list(reversed(right[:-1]))


# ==============================================================================
# 01 • FLOOR DECK & CALIBRATED RACEWAYS (FLOOR_Y = -1.25)
# ==============================================================================
cylinder("Floor | outer deck", (0, FLOOR_Y - 0.05, 0), ROOM_R + 0.35, 0.10, (0, 1, 0), lacquer, segments=64, edge=.01)
cylinder("Floor | central operations pad", (0, FLOOR_Y + 0.008, 0), 2.48, 0.016, (0, 1, 0), graphite, segments=64, edge=.005)
cylinder("Floor | mid bronze bezel", (0, FLOOR_Y + 0.014, 0), 1.62, 0.008, (0, 1, 0), bronze, segments=56, edge=.002)
cylinder("Floor | mid inner deck", (0, FLOOR_Y + 0.016, 0), 1.59, 0.008, (0, 1, 0), satin_black, segments=56, edge=.002)
# Subtle azimuth ticks on floor pad
for i in range(12):
    ang = i * math.pi / 6
    box("Floor | azimuth tick", (math.sin(ang) * 2.15, FLOOR_Y + 0.018, -math.cos(ang) * 2.15),
        (.022, .006, .16), bronze, .001, rot=(0, -ang, 0))

# Floor cable raceways radiating from console pedestal to front truss, side bays & rear racks
box("Floor | cable raceway fore", (0, FLOOR_Y + 0.012, -2.18), (.20, .018, 2.75), satin_black, .004)
box("Floor | cable raceway aft", (0, FLOOR_Y + 0.012, 2.40), (.20, .018, 3.55), satin_black, .004)
box("Floor | cable raceway port", (-2.65, FLOOR_Y + 0.012, 0), (3.10, .018, .18), satin_black, .004)
box("Floor | cable raceway stbd", (2.65, FLOOR_Y + 0.012, 0), (3.10, .018, .18), satin_black, .004)

# ==============================================================================
# 02 • 12-BAY ROTUNDA ARCHITECTURE, COLUMNS, CHONG LOM & SERVER RACKS
# ==============================================================================
# Outer structural perimeter enclosure (watertight 12-sided cylinder)
N = 12
for i in range(N):
    a = (i / N) * math.pi * 2
    col_x = math.sin(a) * (ROOM_R - 0.14)
    col_z = -math.cos(a) * (ROOM_R - 0.14)
    # Full-height Lai Kanok chamfered structural column
    box(f"Column {i} | spine", (col_x, (FLOOR_Y + CEIL_Y) / 2, col_z), (.24, CEIL_Y - FLOOR_Y, .30), titanium, .022, rot=(0, -a, 0))
    box(f"Column {i} | inner rib", (math.sin(a) * (ROOM_R - 0.30), (FLOOR_Y + CEIL_Y) / 2, -math.cos(a) * (ROOM_R - 0.30)),
        (.12, CEIL_Y - FLOOR_Y - 0.12, .08), satin_black, .010, rot=(0, -a, 0))
    box(f"Column {i} | bronze datum", (math.sin(a) * (ROOM_R - 0.34), 0.15, -math.cos(a) * (ROOM_R - 0.34)),
        (.018, 2.65, .016), bronze, .002, rot=(0, -a, 0))

    # Bay mid-angle between columns i and i+1
    ba = ((i + 0.5) / N) * math.pi * 2
    bx = math.sin(ba) * (ROOM_R - 0.04)
    bz = -math.cos(ba) * (ROOM_R - 0.04)
    rel = abs(math.atan2(math.sin(ba), math.cos(ba)))
    nx, nz = -math.sin(ba), math.cos(ba)

    # Outer bulkhead wall panel + lower structural dado + upper frieze + warm indirect cove
    box(f"Wall {i} | bulkhead", (bx, (FLOOR_Y + CEIL_Y) / 2, bz), (2.46, CEIL_Y - FLOOR_Y, .14), lacquer, .012, rot=(0, -ba, 0))
    box(f"Wall {i} | dado kick", (math.sin(ba) * (ROOM_R - 0.14), FLOOR_Y + 0.38, -math.cos(ba) * (ROOM_R - 0.14)),
        (2.26, 0.76, .16), graphite, .016, rot=(0, -ba, 0))
    box(f"Wall {i} | dado rail", (math.sin(ba) * (ROOM_R - 0.23), FLOOR_Y + 0.77, -math.cos(ba) * (ROOM_R - 0.23)),
        (2.22, 0.05, .06), titanium, .008, rot=(0, -ba, 0))
    box(f"Wall {i} | upper frieze", (math.sin(ba) * (ROOM_R - 0.16), CEIL_Y - 0.24, -math.cos(ba) * (ROOM_R - 0.16)),
        (2.26, 0.48, .22), satin_black, .016, rot=(0, -ba, 0))
    box(f"Wall {i} | upper cove", (math.sin(ba) * (ROOM_R - 0.28), CEIL_Y - 0.45, -math.cos(ba) * (ROOM_R - 0.28)),
        (1.96, 0.026, .035), cove_warm, .004, rot=(0, -ba, 0))

    if rel < 0.95:
        # Front display wall bays: deep burgundy acoustic baffling panels behind curved monitors
        box(f"Wall {i} | acoustic panel", (math.sin(ba) * (ROOM_R - 0.12), 0.56, -math.cos(ba) * (ROOM_R - 0.12)),
            (2.04, 2.08, .05), burgundy_acoustic, .010, rot=(0, -ba, 0))
    elif rel < 1.95:
        # Side bays (+-75° and +-105°): Chong Lom woven ventilation grilles + equipment lockers
        add_chong_lom_panel(
            f"Wall {i} | Chong Lom",
            (math.sin(ba) * (ROOM_R - 0.14), 0.74, -math.cos(ba) * (ROOM_R - 0.14)),
            (nx, 0, nz), 1.64, 1.18, titanium, satin_black, bronze, step=0.16,
        )
        box(f"Wall {i} | locker frame", (math.sin(ba) * (ROOM_R - 0.16), -0.14, -math.cos(ba) * (ROOM_R - 0.16)),
            (1.66, 0.48, .12), satin_black, .010, rot=(0, -ba, 0))
        box(f"Wall {i} | locker latch", (math.sin(ba) * (ROOM_R - 0.23), -0.14, -math.cos(ba) * (ROOM_R - 0.23)),
            (.22, .032, .02), bronze, .003, rot=(0, -ba, 0))
    else:
        # Rear engineering bays (+-135° and +-165°): full telemetry/power server racks + Chong Lom vents
        box(f"Wall {i} | rack bay", (math.sin(ba) * (ROOM_R - 0.20), 0.56, -math.cos(ba) * (ROOM_R - 0.20)),
            (1.96, 2.10, .18), titanium, .014, rot=(0, -ba, 0))
        for rx_off in (-0.48, 0.48):
            rx = math.sin(ba) * (ROOM_R - 0.30) + math.cos(ba) * rx_off
            rz = -math.cos(ba) * (ROOM_R - 0.30) + math.sin(ba) * rx_off
            box(f"Wall {i} | rack door", (rx, 0.48, rz), (.84, 1.78, .04), graphite, .010, rot=(0, -ba, 0))
            box(f"Wall {i} | rack handle", (rx - math.cos(ba) * 0.30, 0.36, rz - math.sin(ba) * 0.30),
                (.025, .28, .032), titanium, .004, rot=(0, -ba, 0))
            box(f"Wall {i} | rack status strip", (rx, 1.32, rz - math.sin(ba) * 0.025),
                (.68, .016, .012), bronze, .002, rot=(0, -ba, 0))
        add_chong_lom_panel(
            f"Wall {i} | rack vent",
            (math.sin(ba) * (ROOM_R - 0.33), 0.96, -math.cos(ba) * (ROOM_R - 0.33)),
            (nx, 0, nz), 1.56, 0.62, titanium, satin_black, wine_lacquer, step=0.14,
        )

# Thai ornament layer: gilded Prajam Yam frieze, kanok column flames, floor inlays.
for i in range(N):
    ba = ((i + 0.5) / N) * math.pi * 2
    right_v = (math.cos(ba), 0.0, math.sin(ba))
    up_v = (0.0, 1.0, 0.0)
    in_v = (-math.sin(ba), 0.0, math.cos(ba))
    fr = ROOM_R - 0.272
    for k in range(-3, 4):
        c = (math.sin(ba) * fr + right_v[0] * k * .30, CEIL_Y - 0.22, -math.cos(ba) * fr + right_v[2] * k * .30)
        prajam_yam(f"Frieze {i} | Prajam Yam {k}", c, right_v, up_v, in_v, .105, gold, bronze)
    for k in (-3.5, -2.5, -1.5, -0.5, 0.5, 1.5, 2.5, 3.5):
        c = (math.sin(ba) * fr + right_v[0] * k * .30, CEIL_Y - 0.22, -math.cos(ba) * fr + right_v[2] * k * .30)
        ornament_plate(f"Frieze {i} | lattice bead", _diamond(.022), c, right_v, up_v, in_v, .005, bronze)
    for edge_v in (CEIL_Y - 0.075, CEIL_Y - 0.365):
        c = (math.sin(ba) * fr, edge_v, -math.cos(ba) * fr)
        ornament_plate(f"Frieze {i} | gilt fillet", [(-1.08, -.006), (1.08, -.006), (1.08, .006), (-1.08, .006)],
                       c, right_v, up_v, in_v, .004, gold)

    a = (i / N) * math.pi * 2
    right_c = (math.cos(a), 0.0, math.sin(a))
    in_c = (-math.sin(a), 0.0, math.cos(a))
    cr = ROOM_R - 0.345
    base = (math.sin(a) * cr, 1.50, -math.cos(a) * cr)
    ornament_plate(f"Column {i} | kanok flame", kanok_flame(.50, .17), base, right_c, (0, 1, 0), in_c, .010, gold)
    for side in (-1, 1):
        ornament_plate(f"Column {i} | kanok flame side", kanok_flame(.26, .10, -.8 * side),
                       _rt(base, right_c, (0, 1, 0), in_c, side * .075, 0.0, 0.0), right_c, (0, 1, 0), in_c, .008, gold)
    box(f"Column {i} | lotus capital", (math.sin(a) * (ROOM_R - 0.22), 1.475, -math.cos(a) * (ROOM_R - 0.22)),
        (.32, .05, .30), bronze, .010, rot=(0, -a, 0))

    fa = ba
    fc = (math.sin(fa) * 1.95, FLOOR_Y + 0.0162, -math.cos(fa) * 1.95)
    prajam_yam(f"Floor | Prajam Yam inlay {i}", fc, (math.cos(fa), 0, math.sin(fa)), (math.sin(fa), 0, -math.cos(fa)),
               (0, 1, 0), .12, bronze, gold, depth=.003)

# Aft central Prajam Yam architectural spine & Dok Phikun engineering seal between bays 5 & 6 (+Z)
box("Aft | spine pillar", (0, 0.45, ROOM_R - 0.30), (.46, 2.52, .22), satin_black, .016)
box("Aft | spine bronze meridian", (0, 0.45, ROOM_R - 0.42), (.024, 2.02, .016), bronze, .003)
add_dok_phikun_medallion("Aft | Dok Phikun seal", (0, 0.55, ROOM_R - 0.42), (0, 0, -1), .24, .040, gold, titanium)

# ==============================================================================
# 03 • ARTICULATED MONITOR MOUNTING TRUSSES & BACK SHELLS (No floating displays!)
# ==============================================================================
# Main Panoramic Monitor Spine & Gantry (monitor sits at R=3.55, y=0.18)
for sx in (-1.45, 0.0, 1.45):
    # Vertical truss pylon behind main screen down to floor
    ang = sx / 3.55
    px = math.sin(ang) * 3.68
    pz = -math.cos(ang) * 3.68
    box(f"MainGantry | pylon {sx}", (px, -0.18, pz), (.12, 2.14, .14), titanium, .012, rot=(0, -ang, 0))
    # Rear structural strut tying gantry back to outer front wall
    box(f"MainGantry | tie arm {sx}", (math.sin(ang) * 4.06, 0.35, -math.cos(ang) * 4.06),
        (.10, .14, .78), satin_black, .010, rot=(0, -ang, 0))
    box(f"MainGantry | lower tie {sx}", (math.sin(ang) * 4.06, -0.58, -math.cos(ang) * 4.06),
        (.10, .12, .78), satin_black, .010, rot=(0, -ang, 0))

# Left & Right Wing Display Mount Arms (±45°, R=3.25) and Side Wall Display Housings (±89°, R=4.05)
for ang, r_scr, w_arm in ((-0.78, 3.25, 1.15), (0.78, 3.25, 1.15), (-1.55, 4.05, 0.42), (1.55, 4.05, 0.42)):
    mx = math.sin(ang) * (r_scr + 0.08)
    mz = -math.cos(ang) * (r_scr + 0.08)
    box(f"DisplayArm | vesa pod {ang:.2f}", (mx, 0.12, mz), (.48, .54, .09), titanium, .012, rot=(0, -ang, 0))
    arm_r = (r_scr + 0.08 + ROOM_R - 0.16) / 2
    box(f"DisplayArm | wall boom {ang:.2f}", (math.sin(ang) * arm_r, 0.12, -math.cos(ang) * arm_r),
        (.14, .16, w_arm), satin_black, .010, rot=(0, -ang, 0))

# ==============================================================================
# 04 • OVERHEAD RADIAL CANOPY TRUSS & RUEAN THAI OCULUS (CEIL_Y = 2.35)
# ==============================================================================
cylinder("Ceiling | outer vault deck", (0, CEIL_Y + 0.04, 0), ROOM_R + 0.35, 0.10, (0, 1, 0), lacquer, segments=64, edge=.01)
for i in range(N):
    a = (i / N) * math.pi * 2
    # Radial tapered structural roof rib from R=4.35 down-slope to Oculus ring R=1.42
    rx = math.sin(a) * 2.88
    rz = -math.cos(a) * 2.88 - 0.12
    box(f"Ceiling | radial rib {i}", (rx, CEIL_Y - 0.18, rz), (.13, .16, 2.92), titanium, .014, rot=(0.06, -a, 0))
    box(f"Ceiling | rib bronze fillet {i}", (rx, CEIL_Y - 0.265, rz), (.02, .016, 2.72), bronze, .002, rot=(0.06, -a, 0))

# Stepped Oculus Rings & Recessed Warm Lighting Cove above console
cylinder("Ceiling | oculus outer ring", (0, CEIL_Y - 0.14, -0.24), 1.54, 0.14, (0, 1, 0), satin_black, segments=48, edge=.012)
cylinder("Ceiling | oculus inner recess", (0, CEIL_Y - 0.06, -0.24), 1.38, 0.08, (0, 1, 0), graphite, segments=48, edge=.008)
cylinder("Ceiling | oculus cove ring", (0, CEIL_Y - 0.11, -0.24), 1.32, 0.025, (0, 1, 0), cove_warm, segments=48, edge=.004)
cylinder("Ceiling | oculus dark core", (0, CEIL_Y - 0.02, -0.24), 1.24, 0.06, (0, 1, 0), wine_lacquer, segments=48, edge=.006)
add_dok_phikun_medallion("Ceiling | Dok Phikun crown", (0, CEIL_Y - 0.05, -0.24), (0, -1, 0), .42, .045, gold, titanium)

# ==============================================================================
# 05 • ERGONOMIC HORSESHOE OPERATOR CONSOLE CHASSIS (1:1 aligned with Three.js!)
# ==============================================================================
# Twin-strut forward cantilevered pedestal leaving clear knee space under z > -0.68
box("Pedestal | floor anchor plate", (0, FLOOR_Y + 0.025, -0.82), (.82, .05, .44), titanium, .010)
box("Pedestal | anchor bronze trim", (0, FLOOR_Y + 0.052, -0.62), (.76, .012, .018), bronze, .002)
for sx in (-0.25, 0.25):
    box(f"Pedestal | main strut {sx}", (sx, -0.92, -0.82), (.13, .66, .20), graphite, .014, rot=(0.14, 0, 0))
    box(f"Pedestal | strut spine {sx}", (sx, -0.92, -0.72), (.04, .62, .04), titanium, .005, rot=(0.14, 0, 0))
box("Pedestal | central umbilical", (0, -0.92, -0.84), (.22, .64, .18), satin_black, .012)
box("Pedestal | crossbeam", (0, -0.64, -0.77), (1.18, .08, .18), satin_black, .012)

# Exact runtime matrix coordinates matching cockpitRoom.ts!
# Center deck: (0, -0.54, -0.77), rot=(+0.42, 0, 0) (tilts +Y toward operator +Z!)
m_center = runtime_matrix((0, -0.54, -0.77), rx=0.42, ry=0.0)
add_local_box("ConsoleCenter | chassis", m_center, (0, -0.022, 0), (.74, .060, .48), satin_black, edge=.012)
add_local_box("ConsoleCenter | well surround", m_center, (0, 0.004, -0.01), (.66, .014, .41), wine_lacquer, edge=.005)
add_local_box("ConsoleCenter | wrist bolster", m_center, (0, 0.010, 0.222), (.72, .022, .044), elastomer, edge=.007)
add_local_box("ConsoleCenter | gold palm index", m_center, (0, 0.014, 0.194), (.30, .005, .007), gold, edge=.001)

# Near VR Direct-Touch Test Pod Apron: (0, -0.625, -0.46), rot=(+0.48, 0, 0)
m_pod = runtime_matrix((0, -0.625, -0.46), rx=0.48, ry=0.0)
add_local_box("TestPod | chassis", m_pod, (0, -0.016, 0), (.37, .038, .148), satin_black, edge=.009)
add_local_box("TestPod | front lip", m_pod, (0, -0.002, 0.068), (.35, .012, .016), titanium, edge=.004)
# Structural cantilever spine underneath TestPod connecting cleanly to pedestal crossbeam (zero deck overlap)
for sx in (-0.11, 0.11):
    box(f"TestPod | under strut {sx}", (sx, -0.655, -0.60), (.042, .036, .28), titanium, .005, rot=(0.10, 0, 0))

# Left Wing (Drive & E-STOP): (-0.62, -0.545, -0.61), rot=(+0.40, +0.58, 0)
m_left = runtime_matrix((-0.62, -0.545, -0.61), rx=0.40, ry=0.58)
add_local_box("ConsoleLeft | chassis", m_left, (0, -0.022, 0), (.64, .060, .46), satin_black, edge=.012)
add_local_box("ConsoleLeft | well deck", m_left, (0, 0.004, 0), (.56, .014, .39), wine_lacquer, edge=.005)
add_local_box("ConsoleLeft | wrist bolster", m_left, (0, 0.010, 0.212), (.62, .022, .042), elastomer, edge=.007)
add_local_cylinder("ConsoleLeft | estop collar", m_left, (0.15, 0.016, -0.01), .098, .016, titanium, segments=28, edge=.003)
# Under-deck structural elbow beam connecting Left Wing cleanly below top surface
box("ConsoleBridge | port under-beam", (-0.34, -0.615, -0.71), (.24, .042, .24), titanium, .008, rot=(0.40, 0.28, 0))

# Right Wing (Camera, Zoom & Light): (+0.62, -0.545, -0.61), rot=(+0.40, -0.58, 0)
m_right = runtime_matrix((0.62, -0.545, -0.61), rx=0.40, ry=-0.58)
add_local_box("ConsoleRight | chassis", m_right, (0, -0.022, 0), (.64, .060, .46), satin_black, edge=.012)
add_local_box("ConsoleRight | well deck", m_right, (0, 0.004, 0), (.56, .014, .39), wine_lacquer, edge=.005)
add_local_box("ConsoleRight | wrist bolster", m_right, (0, 0.010, 0.212), (.62, .022, .042), elastomer, edge=.007)
box("ConsoleBridge | stbd under-beam", (0.34, -0.615, -0.71), (.24, .042, .24), titanium, .008, rot=(0.40, -0.28, 0))

# ==============================================================================
# 06 • CONTOURED AEROSPACE OPERATOR SEAT (Top <= -0.29 so rear view is clear!)
# ==============================================================================
cylinder("Seat | floor swivel base", (0, FLOOR_Y + 0.025, 0.16), .34, .032, (0, 1, 0), titanium, segments=32, edge=.006)
cylinder("Seat | hydraulic column", (0, FLOOR_Y + 0.24, 0.16), .068, .42, (0, 1, 0), satin_black, segments=20, edge=.005)
box("Seat | under-pan bracket", (0, FLOOR_Y + 0.44, 0.14), (.40, .05, .42), titanium, .008)
box("Seat | cushion core", (0, FLOOR_Y + 0.49, 0.12), (.50, .08, .46), elastomer, .018)
for sx in (-0.25, 0.25):
    box(f"Seat | thigh bolster {sx}", (sx, FLOOR_Y + 0.52, 0.12), (.07, .09, .44), lacquer, .012)
    box(f"Seat | armrest post {sx}", (sx * 1.24, FLOOR_Y + 0.58, 0.14), (.045, .18, .06), titanium, .008)
    box(f"Seat | armrest pad {sx}", (sx * 1.24, FLOOR_Y + 0.68, 0.06), (.075, .042, .32), elastomer, .010)

# Tapered open-spine backrest peaking at y = -0.30 (FLOOR_Y + 0.95), completely below eye level y = 0!
box("Seat | lumbar bolster", (0, FLOOR_Y + 0.65, 0.36), (.48, .28, .09), elastomer, .018, rot=(-0.12, 0, 0))
for sx in (-0.17, 0.17):
    box(f"Seat | shoulder wing {sx}", (sx, FLOOR_Y + 0.82, 0.38), (.16, .26, .075), lacquer, .014, rot=(-0.14, 0, 0))
box("Seat | upper titanium yoke", (0, FLOOR_Y + 0.93, 0.40), (.42, .055, .065), titanium, .012, rot=(-0.14, 0, 0))
box("Seat | bronze headrest index", (0, FLOOR_Y + 0.955, 0.39), (.14, .012, .014), bronze, .002, rot=(-0.14, 0, 0))

# ==============================================================================
# BATCH & EXPORT DRIVE COCKPIT GLB
# ==============================================================================
bpy.context.scene.unit_settings.system = "METRIC"
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "drive-cockpit.blend"))

objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    o.select_set(False)
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join()
objs[0].name = "drive-cockpit"

PUBLIC.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(PUBLIC / "drive-cockpit.glb"),
    export_format="GLB",
    use_selection=True,
)
