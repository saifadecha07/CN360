"""Build the VEIL companion and its product studio with Blender's Python API."""
from pathlib import Path
from math import sin, cos, pi, radians
import bpy
from mathutils import Vector, Matrix

HERE = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 32

def material(name, color, metallic, roughness, emission=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    shader = m.node_tree.nodes.get('Principled BSDF')
    for key, value in [('Base Color', (*color, 1)), ('Metallic', metallic),
                       ('Roughness', roughness), ('Emission Color', (*color, 1)),
                       ('Emission Strength', emission)]:
        shader.inputs[key].default_value = value
    return m

ivory = material('Warm porcelain enamel', (.88,.80,.68), .26,.25)
gold = material('Brushed champagne alloy', (.64,.43,.21), .76,.28)
carbon = material('Graphite elastomer', (.028,.035,.039), .28,.31)
glass = material('Smoked display glass', (.008,.016,.019), .38,.21)
led = material('Gilded amber phosphor', (.98,.62,.20), .02,.42,.62)
# Thai lacquerware: lak daeng (เลือดหมู maroon) ground with gold-leaf ornament (ลงรักปิดทอง).
maroon = material('Maroon lak-daeng lacquer', (.215,.018,.040), .08,.19)
leaf = material('Gold leaf ornament', (.80,.56,.22), .92,.20)
dim = material('Dormant display pixels', (.006,.011,.012), .05,.42)

for phosphor in (dim, led):
    phosphor.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = .08

def finish(o, name, mat):
    o.name = name
    o.data.materials.append(mat)
    for f in o.data.polygons:
        f.use_smooth = True
    return o

def mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    o = bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(o)
    return finish(o,name,mat)

def panel(name, xyz, w,h,d,r, mat):
    # Rounded rectangular cross sections with rolled front and rear edges.
    verts, faces = [], []
    lip = min(d*.31, r*.56)
    rings = [(d/2-lip+lip*cos(i*pi/8), lip*(1-sin(i*pi/8))) for i in range(5)]
    rings += [(-y,inset) for y,inset in reversed(rings)]
    for y,inset in rings:
        for j,(sx,sz) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
            for k in range(11):
                a = (j+k/10)*pi/2
                verts.append((sx*(w/2-r)+(r-inset)*cos(a),y,sz*(h/2-r)+(r-inset)*sin(a)))
    n = 44
    for j in range(len(rings)-1):
        for k in range(n):
            i=j*n+k
            nxt=j*n+(k+1)%n
            faces.append((i,nxt,nxt+n,i+n))
    faces.extend([tuple(reversed(range(n))),tuple(range(len(verts)-n,len(verts)))])
    o = mesh(name,verts,faces,mat)
    o.location=xyz
    return o

def ball(name,xyz,scale,mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,location=xyz)
    o=finish(bpy.context.object,name,mat)
    o.scale=scale
    return o

def link(name,a,b,r1,r2,mat):
    a,b=Vector(a),Vector(b)
    bpy.ops.mesh.primitive_cone_add(vertices=48,radius1=r1,radius2=r2,depth=(b-a).length,location=(a+b)/2)
    o=finish(bpy.context.object,name,mat)
    o.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler()
    bevel=o.modifiers.new('Rolled edges','BEVEL')
    bevel.width=min(r1,r2,(b-a).length)*.22
    bevel.segments=3
    o.modifiers.new('Machined normals','WEIGHTED_NORMAL')
    return o

def joint(name, pivot, children):
    node = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(node)
    node.location = pivot
    for child in children:
        child.parent = node
        child.location -= Vector(pivot)
    return node

def keyframes(node, prop, component, samples):
    for frame, value in samples:
        getattr(node, prop)[component] = value
        node.keyframe_insert(data_path=prop, index=component, frame=frame)


def outline_plate(name, outline, depth, matrix, mat):
    """Extrude a closed 2D outline (x, y) into a thin plate placed by matrix."""
    n=len(outline)
    verts=[matrix @ Vector((x,y,z)) for z in (-depth/2,depth/2) for x,y in outline]
    faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]
    faces+=[(k,(k+1)%n,(k+1)%n+n,k+n) for k in range(n)]
    o=mesh(name,[tuple(v) for v in verts],faces,mat)
    for f in o.data.polygons: f.use_smooth=False
    b=o.modifiers.new('Gilded edge','BEVEL'); b.width=depth*.35; b.segments=2
    o.modifiers.new('Machined normals','WEIGHTED_NORMAL')
    return o

def kanok_flame(height, width, lean=0.0, steps=18):
    """Kanok (กระหนก) flame leaf: swollen base, waisted body, curled tip."""
    left,right=[],[]
    for i in range(steps+1):
        t=i/steps
        half=width*(sin(pi*min(1,t*1.08))**.75)*(1-.55*t)*.5
        cx=lean*width*(t**2)*1.1 + .12*width*sin(t*pi*1.6)*t
        left.append((cx-half,t*height)); right.append((cx+half,t*height))
    return left+list(reversed(right[:-1]))

def tube(name, points, radius, mat):
    """Round gold-leaf tendril following a polyline (converted to mesh)."""
    data=bpy.data.curves.new(name,'CURVE'); data.dimensions='3D'
    data.bevel_depth=radius; data.bevel_resolution=3; data.use_fill_caps=True
    spline=data.splines.new('POLY'); spline.points.add(len(points)-1)
    for p,co in zip(spline.points,points): p.co=(*co,1)
    o=bpy.data.objects.new(name,data); bpy.context.collection.objects.link(o)
    data.materials.append(mat)
    bpy.context.view_layer.objects.active=o
    for other in bpy.context.selected_objects: other.select_set(False)
    o.select_set(True)
    bpy.ops.object.convert(target='MESH')
    o=bpy.context.object; o.name=name
    for f in o.data.polygons: f.use_smooth=True
    return o

def kanok_curl(origin, side, scale=1.0, turns=1.35):
    """Tail sweeping forward into an inward spiral, drawn in the YZ plane."""
    oy,oz=origin; pts=[]
    for i in range(14):
        t=i/13
        pts.append((oy+.34*scale*(1-t), oz-.035*scale*sin(t*pi)))
    cy,cz=oy-.055*scale,oz+.06*scale
    for i in range(1,40):
        t=i/39; a=-pi/2-t*turns*2*pi; r=.06*scale*(1-.72*t)
        pts.append((cy+r*cos(a)*-1, cz+r*sin(a)))
    return pts

def prajam(name, center, facing, size, frame_mat, petal_mat):
    """Prajam Yam (ประจำยาม): gold rhombus around a four-petal quatrefoil."""
    cx,cy,cz=center; y=cy+facing*.004
    tips=[(cx,y,cz+size),(cx+size,y,cz),(cx,y,cz-size),(cx-size,y,cz)]
    parts=[link(name+' / rhombus',tips[i],tips[(i+1)%4],size*.055,size*.055,frame_mat) for i in range(4)]
    parts+=[ball(name+' / rhombus knot',t,(size*.075,)*3,frame_mat) for t in tips]
    d=size*.36
    for dx,dz in [(0,1),(1,0),(0,-1),(-1,0)]:
        sc=(size*.21 if dx else size*.15, size*.07, size*.15 if dx else size*.21)
        parts.append(ball(name+' / petal',(cx+dx*d,y+facing*size*.03,cz+dz*d),sc,petal_mat))
    parts.append(ball(name+' / bead',(cx,y+facing*size*.06,cz),(size*.11,size*.08,size*.11),frame_mat))
    return parts

panel('Cranium / enamel clamshell',(0,0,2.48),2.01,1.84,1.22,.43,ivory)
panel('Rear access cover',(0,.597,2.48),1.54,1.29,.066,.30,gold)
panel('Rear access cover / enamel',(0,.63,2.48),1.51,1.26,.058,.29,ivory)
panel('Display perimeter / champagne',(0,-.548,2.48),1.92,1.65,.23,.36,gold)
panel('Display isolation gasket',(0,-.64,2.48),1.87,1.60,.18,.34,carbon)
panel('Optical window',(0,-.71,2.47),1.77,1.49,.12,.32,glass)
panel('Status light socket',(0,-.596,3.315),.36,.086,.068,.04,carbon)
panel('Status light',(0,-.635,3.315),.16,.025,.013,.012,led)
# Both active and dormant sites share one low-cost gridded display mesh.
verts,faces,active=[],[],[]
for col in range(-20,21):
    for row in range(-15,16):
        if abs(col)>17 and abs(row)>12: continue
        x,z=col*.039,row*.039
        i=len(verts)
        verts += [(x+dx,-.773,2.47+z+dz) for dx,dz in [(-.0165,-.0165),(.0165,-.0165),(.0165,.0165),(-.0165,.0165)]]
        faces.append((i,i+1,i+2,i+3))
        eye=abs(abs(col)-11)
        active.append((eye<=5 and abs(row-(6-round(eye**2*.18)))<=1) or
                      (abs(col)<=5 and abs(row-(-5+round(col**2*.12)))<=1))
pixels=mesh('Display / addressable pixel matrix',verts,faces,dim)
pixels.data.materials.append(led)
for f,on in zip(pixels.data.polygons,active): f.material_index=int(on)

pixels.shape_key_add(name='Basis')
blink = pixels.shape_key_add(name='Eyes closed')
for face, lit in zip(pixels.data.polygons, active):
    if lit and face.center.z > 2.47:
        for index in face.vertices:
            point = blink.data[index].co
            point.z = 2.56 + (point.z - 2.56) * .12
for frame, value in [(1,0),(52,0),(55,1),(58,0),(139,0),(142,1),(145,0),(193,0)]:
    blink.value = value
    blink.keyframe_insert(data_path='value', frame=frame)

for s in (-1,1):
    for name,x1,x2,r,m in [('Pod seat',.94,1.025,.40,maroon),('Acoustic bezel',1.015,1.094,.38,gold),
                            ('Driver',1.085,1.12,.32,carbon),('Status ring',1.115,1.133,.242,led),
                            ('Driver cap',1.128,1.152,.216,glass)]:
        link(name,(s*x1,0,2.48),(s*x2,0,2.48),r,r,m)
    for j in range(3):
        for k in range(4-j%2):
            y=(k-1.5+j%2*.5)*.064
            ball('Side grille perforation',(s*1.005,y,1.91+j*.058),(.009,.018,.018),carbon)
    # Gold-leaf kanok tendril below the driver.
    tube('Kanok cheek tendril',[(s*1.012,y,z) for y,z in kanok_curl((-.33,2.04),s,.6)],.012,leaf)


# Crown: three-flame kanok finial (กระหนกสามตัว) on a lacquered plinth.
panel('Crest plinth',(0,.02,3.385),.40,.09,.22,.04,maroon)
link('Crest collar',(0,.02,3.42),(0,.02,3.45),.085,.07,leaf)
for lean,h,w,x,tilt in [(0,.46,.2,0,0),(-.9,.28,.15,-.13,.32),(.9,.28,.15,.13,-.32)]:
    m=Matrix.Translation((x,.02,3.43))@Matrix.Rotation(radians(90),4,'X')@Matrix.Rotation(tilt,4,'Z')
    outline_plate('Kanok crest flame',kanok_flame(h,w,lean),.032,m,leaf)
# Rear Prajam Yam seal on the access cover.
prajam('Rear Prajam Yam seal',(0,.66,2.48),1,.34,leaf,maroon)
head = joint('Neck gimbal', (0,0,1.58), list(scene.objects))
link('Neck bearing',(0,0,1.43),(0,0,1.67),.24,.22,carbon)
link('Neck slip ring',(0,0,1.52),(0,0,1.56),.247,.247,gold)
panel('Torso shell',(0,0,1.16),.99,.69,.64,.24,ivory)
panel('Chest inset surround',(0,-.298,1.19),.66,.48,.092,.13,gold)
panel('Chest inset',(0,-.35,1.19),.61,.43,.055,.115,maroon)
prajam('Chest Prajam Yam',(0,-.378,1.19),-1,.15,leaf,gold)
for sx in (-1,1):
    link('Chest hairline',(sx*.19,-.381,1.19),(sx*.27,-.381,1.19),.006,.006,leaf)
ball('Hip carriage',(0,0,.80),(.39,.25,.16),carbon)
for s in (-1,1):
    x=s*.286
    ball('Hip swivel',(x,0,.73),(.145,.16,.15),carbon)
    link('Shin actuator',(x,0,.36),(x,0,.72),.13,.13,gold)
    ball('Knee bearing',(x,-.027,.58),(.15,.17,.155),carbon)
    link('Shin guard',(x,0,.27),(x,0,.53),.185,.161,ivory)
    link('Shin lacquer band',(x,0,.43),(x,0,.47),.177,.174,maroon)
    link('Shin gold hem',(x,0,.47),(x,0,.478),.175,.175,leaf)
    panel('Foot / outsole',(x,-.08,.096),.47,.18,.64,.088,carbon)
    panel('Foot / toe shell',(x,-.092,.23),.45,.26,.62,.12,ivory)
    panel('Toe marker',(x,-.402,.20),.14,.031,.012,.013,led)
    shoulder=Vector((s*.49,0,1.35))
    if s==-1:
        elbow=Vector((-.76,-.09,1.21))
        wrist=Vector((-.98,-.32,1.53))
        hand=Vector((-1.04,-.36,1.64))
    else:
        elbow=Vector((.63,-.03,1.10))
        wrist=Vector((.71,-.14,.86))
        hand=Vector((.72,-.15,.77))
    ball('Shoulder swivel',shoulder,(.17,.18,.18),carbon)
    link('Upper arm',shoulder,elbow,.13,.112,ivory)
    ball('Elbow hinge',elbow,(.114,.12,.116),carbon)
    before_forearm = set(scene.objects)
    link('Forearm gauntlet',elbow.lerp(wrist,.12),wrist,.119,.151,ivory)
    link('Cuff',elbow.lerp(wrist,.87),wrist,.152,.152,gold)
    ball('Palm',hand,(.126,.081,.143),carbon)
    for k in range(3):
        direction=1 if s==-1 else -1
        a=hand+Vector(((k-1)*.076,-.006,direction*.076))
        b=a+Vector(((k-1)*.024,-.024,direction*(.124-.018*abs(k-1))))
        link('Finger phalanx',a,b,.038,.034,carbon)
        ball('Fingertip',b,(.034,.036,.042),carbon)
    ball('Thumb',hand+Vector((.109 if s==-1 else -.106,-.03,.027)),(.055,.056,.085),carbon)

    if s == -1:
        waving_arm = joint('Greeting elbow', elbow, set(scene.objects) - before_forearm)

body = joint('Hover carriage', (0,0,0), [o for o in scene.objects if o.parent is None])
scene.render.fps = 24
scene.frame_end = 193
keyframes(body, 'location', 2, [(1,.44),(25,.61),(49,.44),(73,.27),(97,.44),
                                (121,.61),(145,.44),(169,.27),(193,.44)])
keyframes(head, 'rotation_euler', 1, [(1,0),(32,radians(-6)),(68,0),(120,radians(4)),(161,0),(193,0)])
keyframes(waving_arm, 'rotation_euler', 1, [(f,radians(angle)) for f,angle in
          [(1,0),(12,-18),(22,13),(32,-18),(42,12),(55,0),(193,0)]])
for obj in list(scene.objects):
    if obj.modifiers:
        bpy.context.view_layer.objects.active = obj
        for modifier in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
scene.frame_set(1)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=str(HERE.parent.parent/'public/veil/companion.glb'),use_selection=True,export_format='GLB',export_apply=False,export_animation_mode="SCENE")
# The editable studio stays in the blend only.
floor_mat=material('Studio sweep',(.32,.29,.26),0,.85)
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,.003))
finish(bpy.context.object,'Studio floor',floor_mat)
def aim(o,p): o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
for name,loc,power,size in [('Softbox key',(-4,-5,7),620,5),('Softbox fill',(4,-3,5),450,4),('Rim',(2,4,6),750,3)]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    o=bpy.context.object
    o.name=name
    o.data.energy=power
    o.data.size=size
    aim(o,(0,0,1.7))
bpy.ops.object.camera_add(location=(2.5,-9,3.25))
cam=bpy.context.object
aim(cam,(0,0,2.0))
cam.data.type='ORTHO'
cam.data.ortho_scale=4.7
scene.camera=cam
scene.world=bpy.data.worlds.new('Studio ambience')
scene.world.color=(.3,.3,.3)
scene.render.resolution_x=900
scene.render.resolution_y=900
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D': area.spaces.active.region_3d.view_perspective='CAMERA'
bpy.ops.wm.save_as_mainfile(filepath=str(HERE/'companion.blend'))
