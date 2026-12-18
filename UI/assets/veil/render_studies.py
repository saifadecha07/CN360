"""Render the actual Stage 2.4 production rover and DRIVE console in Blender Cycles."""
from pathlib import Path
import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[2]
out = root.parent / "_docs/screenshots/stage-2.4-studies"
out.mkdir(parents=True, exist_ok=True)


def setup_studio(bg=(.11, .12, .13, 1)):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = True
    scene.world = bpy.data.worlds.new("VEIL studio")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = bg
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = .55
    return scene


def aim(obj, subject):
    obj.rotation_euler = (Vector(subject) - obj.location).to_track_quat("-Z", "Y").to_euler()


# 1. RoverC Production Studies
scene = setup_studio()
bpy.ops.import_scene.gltf(filepath=str(root / "public/veil/rover-topology.glb"))

for pos, power, size, color in [
    ((.5, .6, .75), 32, .6, (1, .94, .83)),
    ((-.45, .35, .45), 22, .45, (.83, .90, 1)),
    ((0, -.6, .65), 36, .35, (1, .89, .74)),
]:
    bpy.ops.object.light_add(type="AREA", location=pos)
    lamp = bpy.context.object
    lamp.data.energy, lamp.data.shape, lamp.data.size, lamp.data.color = power * .27, "DISK", size, color
    aim(lamp, (0, 0, .13))

bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, -.068))
floor = bpy.data.materials.new("Studio slate")
floor.use_nodes = True
floor.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.020, .022, .025, 1)
bpy.context.object.data.materials.append(floor)

bpy.ops.object.camera_add()
cam = bpy.context.object
scene.camera = cam
cam.data.type = "ORTHO"
cam.data.clip_start = .005
scene.render.resolution_x, scene.render.resolution_y = 1000, 720

for name, pos, focus, width in [
    ("rover-front", (.65, .95, .56), (0, 0, .11), .69),
    ("lens-register", (.095, .52, .36), (0, .142, .264), .18),
    ("rover-aft", (-.64, -.85, .56), (0, 0, .11), .69),
]:
    cam.location = pos
    aim(cam, focus)
    cam.data.ortho_scale = width
    scene.render.filepath = str(out / f"{name}.jpg")
    scene.render.image_settings.file_format = "JPEG"
    bpy.ops.render.render(write_still=True)

# 2. DRIVE Cockpit Architecture & Console Ergonomics Study
scene = setup_studio((.05, .04, .04, 1))
bpy.ops.import_scene.gltf(filepath=str(root / "public/veil/drive-cockpit.glb"))
for pos, target_pt, power, size in [
    ((0, 0.3, 1.4), (0, 0.65, -0.55), 110, 1.4),
    ((-1.4, -0.6, 0.9), (0, 0.65, -0.55), 75, 1.1),
    ((1.4, -0.6, 0.9), (0, 0.65, -0.55), 75, 1.1),
    ((0, -1.8, 1.6), (0, 0.65, -0.55), 85, 1.2),
    ((0, -2.4, 1.1), (0, -4.4, 0.2), 140, 1.5),
]:
    bpy.ops.object.light_add(type="AREA", location=pos)
    lamp = bpy.context.object
    lamp.data.energy, lamp.data.shape, lamp.data.size, lamp.data.color = power, "DISK", size, (1, .90, .74)
    aim(lamp, target_pt)

bpy.ops.object.camera_add()
cam = bpy.context.object
scene.camera = cam
cam.data.type = "PERSP"
cam.data.lens = 22
cam.data.clip_start = .05
scene.render.resolution_x, scene.render.resolution_y = 1120, 720

for name, pos, focus in [
    ("drive-console-operator", (0, 0, 0), (0, 0.72, -0.56)),
    ("drive-console-oblique", (1.25, -0.35, 0.15), (0, 0.65, -0.56)),
    ("drive-rear-view", (0, 0, 0), (0, -3.5, 0.1)),
]:
    cam.location = pos
    aim(cam, focus)
    scene.render.filepath = str(out / f"{name}.jpg")
    scene.render.image_settings.file_format = "JPEG"
    bpy.ops.render.render(write_still=True)
