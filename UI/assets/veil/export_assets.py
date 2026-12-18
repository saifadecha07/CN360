"""Export a saved Stage 2.3 Blender scene, including manual mesh edits."""
from pathlib import Path
import bpy

PUBLIC = Path(__file__).resolve().parents[2] / "public" / "veil"


def batch(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target="MESH")
        obj.select_set(False)
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = name


if not bpy.app.background:
    raise RuntimeError("Run the exporter in a background Blender session.")


def members(label, anchor):
    objects = [obj for obj in bpy.data.collections[label].objects if obj.type == "MESH"]
    return sorted(objects, key=lambda obj: obj.name != anchor)


shell = members("01 • Optical chamber", "Outer baffle")
body = members("02 • RoverC body", "RoverC base plate")
head = members("03 • Tilt carriage", "CSI camera board")
indicators = [obj for obj in bpy.data.collections.get("05 • Live indicators", []).objects if obj.type == "MESH"] if "05 • Live indicators" in bpy.data.collections else []
pivot = bpy.data.objects["Tilt hinge • editable"]
for obj in head:
    world = obj.matrix_world.copy()
    obj.parent = None
    obj.matrix_world = world

PUBLIC.mkdir(parents=True, exist_ok=True)
for name, objects in [("optical-chamber", shell), ("rover-topology", body)]:
    batch(name, objects)
    if name == "rover-topology":
        batch("TiltArticulation", head)
        camera = head[0]
        bpy.context.scene.cursor.location = pivot.matrix_world.translation
        bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
        camera.parent = objects[0]
        camera.matrix_parent_inverse = objects[0].matrix_world.inverted()
        for ind in indicators:
            bpy.ops.object.select_all(action="DESELECT")
            ind.select_set(True)
            bpy.context.view_layer.objects.active = ind
            bpy.ops.object.convert(target="MESH")
            ind.parent = objects[0]
            ind.matrix_parent_inverse = objects[0].matrix_world.inverted()
        bpy.ops.object.select_all(action="DESELECT")
        objects[0].select_set(True)
        camera.select_set(True)
        for ind in indicators:
            ind.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(PUBLIC / f"{name}.glb"),
        export_format="GLB",
        use_selection=True,
    )
