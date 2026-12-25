"""Original AF-07 model. Run: blender -b --python art/build_car.py
Coordinates in helpers: X lateral, Y up, Z forward; Blender uses X,-Z,Y.
No external assets. Editable bevels retained in .blend, evaluated in GLB.
"""
import bpy, math, json
from pathlib import Path
from mathutils import Vector, Matrix

ROOT=Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.unit_settings.scale_length=1
collection=bpy.data.collections.new('COL_AF07_Geo');scene.collection.children.link(collection)
def coord(p):return (p[0],-p[2],p[1])
def material(name,color,metal=0,rough=.4):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*color,1)
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Metallic'].default_value=metal;bs.inputs['Roughness'].default_value=rough
    if name=='TeamPaint':bs.inputs['Coat Weight'].default_value=.65;bs.inputs['Coat Roughness'].default_value=.22
    return m
paint=material('TeamPaint',(.52,.012,.005),.48,.24)
carbon=material('CarbonWeave',(.021,.027,.031),.32,.37)
rubber=material('SlickRubber',(.012,.014,.017),.02,.83)
rim=material('ForgedTitanium',(.13,.15,.17),.84,.28)
white=material('IvoryDecal',(.91,.91,.83),.05,.37)
gold=material('TyreCompound',(.83,.62,.07),.05,.65)
black=material('CockpitBlack',(.006,.009,.012),0,.67)
visor=material('HelmetVisor',(.035,.105,.13),.9,.15)
helmet_mat=material('HelmetPearl',(.88,.9,.82),.38,.22)
led=material('RainLight',(.8,.012,.004),.1,.3)
bs=next(n for n in led.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Emission Color'].default_value=(1,.01,0,1);bs.inputs['Emission Strength'].default_value=2

def empty(name,parent=None,location=(0,0,0)):
    obj=bpy.data.objects.new(name,None);collection.objects.link(obj);obj.location=coord(location);obj.parent=parent;return obj
root=empty('AF07');body=empty('Body',root)
root['author']='Original APEX FORMULA asset';root['units']='metres';root['forward']='+Z in glTF'
def mesh(name,verts,faces,mat,parent=body,bevel=0,smooth=True):
    data=bpy.data.meshes.new('GEO_'+name);data.from_pydata([coord(p) for p in verts],[],faces);data.validate();data.update()
    obj=bpy.data.objects.new('SM_'+name,data);collection.objects.link(obj);obj.parent=parent
    data.materials.append(mat)
    for p in data.polygons:p.use_smooth=smooth
    if bevel:
        mod=obj.modifiers.new('Manufactured edge radius','BEVEL');mod.width=bevel;mod.segments=3
        mod=obj.modifiers.new('Surface normals','WEIGHTED_NORMAL');mod.keep_sharp=True
    return obj
def cube(name,size,location,mat,parent=body,bevel=.01):
    x,y,z=location;w,h,d=[v/2 for v in size]
    verts=[(x+sx*w,y+sy*h,z+sz*d) for sx,sy,sz in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]]
    return mesh(name,verts,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat,parent,bevel,False)
def loft(name,sections,mat,parent=body,n=24):
    # (longitudinal position, center x, center y, width, height)
    verts=[]
    for z,x,y,w,h in sections:
        for j in range(n):
            a=j/n*math.tau+(math.pi/2 if name=='Airbox' else 0)
            power=.72 if name.startswith('SidepodSculpt') else 1
            c=math.cos(a);s=math.sin(a)
            taper=1-.58*max(0,s) if name=='SculptedEngineCover' else 1
            verts.append((x+w*math.copysign(abs(c)**power,c)*taper,y+h*math.copysign(abs(s)**power,s),z))
    faces=[]
    for i in range(len(sections)-1):
        for j in range(n):
            a=i*n+j;b=i*n+(j+1)%n;faces.append((a,b,b+n,a+n))
    faces.extend([tuple(reversed(range(n))),tuple((len(sections)-1)*n+j for j in range(n))])
    return mesh(name,verts,faces,mat,parent)
def tube(name,points,radius,mat,parent=body):
    data=bpy.data.curves.new('PATH_'+name,'CURVE');data.dimensions='3D';data.resolution_u=10;data.bevel_depth=radius;data.bevel_resolution=2
    path=data.splines.new('BEZIER');path.bezier_points.add(len(points)-1)
    for p,v in zip(path.bezier_points,points):p.co=coord(v);p.handle_left_type='AUTO';p.handle_right_type='AUTO'
    obj=bpy.data.objects.new('SM_'+name,data);collection.objects.link(obj);obj.parent=parent;data.materials.append(mat);return obj
def ring(name,center,radius,width,mat,parent=body,axis='x',n=64):
    x,y,z=center;verts=[]
    for i in range(n):
        a=i/n*math.tau
        for j in range(6):
            b=j/6*math.tau;r=radius+math.cos(b)*width
            verts.append((x+math.sin(b)*width,y+math.cos(a)*r,z+math.sin(a)*r) if axis=='x' else (x+math.cos(a)*r,y+math.sin(b)*width,z+math.sin(a)*r))
    return mesh(name,verts,[(i*6+j,((i+1)%n)*6+j,((i+1)%n)*6+(j+1)%6,i*6+(j+1)%6) for i in range(n) for j in range(6)],mat,parent)
def ellipsoid(name,center,scale,mat,parent=body):
    x,y,z=center;sx,sy,sz=scale;n=10 if max(scale)<.04 else 24;rings=5 if max(scale)<.04 else 12
    verts=[(x+sx*math.sin(math.pi*(i+.02)/(rings+.04))*math.cos(j/n*math.tau),y+sy*math.cos(math.pi*(i+.02)/(rings+.04)),z+sz*math.sin(math.pi*(i+.02)/(rings+.04))*math.sin(j/n*math.tau)) for i in range(rings+1) for j in range(n)]
    faces=[(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(rings) for j in range(n)]
    return mesh(name,verts,faces,mat,parent)
def text(name,value,location,size,mat,parent=body,rotation=(0,0,0)):
    data=bpy.data.curves.new('TEXT_'+name,'FONT');data.body=value;data.size=size;data.align_x='CENTER';data.extrude=.0004;data.space_character=1.12;data.resolution_u=3
    obj=bpy.data.objects.new('SM_'+name,data);collection.objects.link(obj);obj.parent=parent;obj.location=coord(location);obj.rotation_euler=rotation;data.materials.append(mat);return obj
def wing(name,z,y,span,chord,mat,sweep=0,camber=.06):
    n=24;verts=[]
    for side in [-1,0,1]:
        x=side*span/2
        for j in range(n):
            a=j/n*math.tau;u=(1+math.cos(a))/2
            zz=z+(u-.5)*chord+abs(side)*sweep
            yy=y+math.sin(a)*chord*.055+math.sin(u*math.pi)*camber+abs(side)**2*.035
            verts.append((x,yy,zz))
    faces=[]
    for i in range(2):
        for j in range(n):a=i*n+j;b=i*n+(j+1)%n;faces.append((a,b,b+n,a+n))
    faces.extend([tuple(reversed(range(n))),tuple(2*n+j for j in range(n))])
    return mesh(name,verts,faces,mat)

# Broad flat floor, sculpted venturi edge and diffuser fences.
outline=[(-.68,-2.5),(.68,-2.5),(.82,-1.75),(.98,-.85),(.95,.45),(.64,1.18),(.29,1.58),(-.29,1.58),(-.64,1.18),(-.95,.45),(-.98,-.85),(-.82,-1.75)]
verts=[(x,y,z) for y in [.12,.17] for x,z in outline];n=len(outline)
mesh('GroundEffectFloor',verts,[tuple(reversed(range(n))),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],carbon,bevel=.012)
for side in [-1,1]:
    tube('FloorEdge',[(side*.76,.19,-2.2),(side*.96,.2,-.7),(side*.93,.2,.45),(side*.62,.24,1.12)],.018,carbon)
    for x in [.18,.4,.62]:cube('DiffuserFence',(.012,.23,.6),(side*x,.19,-2.16),carbon,bevel=.004)
# Engine cover and sharkfin flow into the gearbox.
loft('SculptedEngineCover',[(-2.28,0,.43,.13,.18),(-1.9,0,.55,.22,.29),(-1.45,0,.72,.3,.46),(-1.0,0,.83,.33,.5),(-.7,0,.79,.34,.42),(-.49,0,.68,.31,.28)],paint)
mesh('SharkFin',[(0,1.35,-.85),(0,.72,-2.1),(0,.55,-2.1),(0,.87,-.85)],[(0,1,2,3)],carbon)
loft('Airbox',[(-1.05,0,1.3,.13,.16),(-.8,0,1.37,.15,.2),(-.66,0,1.37,.15,.2)],paint,n=3)
mesh('AirboxInlet',[(0,1.547,-.649),(-.112,1.282,-.649),(.112,1.282,-.649)],[(0,1,2)],black)
tube('AirboxRim',[(0,1.57,-.66),(-.13,1.27,-.66),(.13,1.27,-.66),(0,1.57,-.66)],.012,carbon)
# Sidepod sculpting, inlet lips and undercut.
for side in [-1,1]:
    sections=[(-1.85,side*.41,.36,.13,.1),(-1.45,side*.54,.4,.18,.14),(-.9,side*.65,.48,.23,.18),(-.4,side*.7,.57,.25,.17),(.12,side*.69,.67,.26,.18),(.43,side*.64,.71,.27,.125),(.52,side*.6,.71,.25,.105)]
    loft('SidepodSculpt_'+str(side),sections,paint)
    ellipsoid('SidepodIntake',(side*.61,.71,.529),(.213,.079,.014),black)
    tube('InletLip',[(side*.39,.68,.55),(side*.46,.82,.54),(side*.74,.84,.48),(side*.87,.73,.46)],.018,paint)
    for i in range(7):
        tube('CoolingLouvre',[(side*.51,.805,-.42-i*.075),(side*.75,.77,-.49-i*.075)],.012,carbon)
    # Ivory accent follows the sidepod's shoulder, not a rectangular placeholder.
    tube('SidepodLivery',[(side*.83,.73,.35),(side*.95,.7,-.15),(side*.86,.61,-.85),(side*.62,.5,-1.35)],.012,white)
    # Black aerodynamic undercut blade, ivory shoulder and sculpted intake divider.
    mesh('SidepodCarbonBlade',[(side*.83,.32,-1.25),(side*.96,.37,-.65),(side*.98,.48,.1),(side*.8,.37,.45)],[(0,1,2,3)],carbon)
    tube('IntakeSplitter',[(side*.43,.71,.55),(side*.76,.71,.52)],.008,carbon)
    for i in range(3):
        z=.5-i*.13
        mesh('FloorTurningVane',[(side*.7,.18,z),(side*.96,.18,z-.12),(side*.93,.36,z-.16),(side*.75,.3,z-.04)],[(0,1,2,3)],carbon)
    text('SidepodWordmark','A P E X',(side*.964,.59,-.25),.13,white,rotation=(math.pi/2,0,side*math.pi/2))
    text('SidepodTechnical','S O L I S  /  0 7',(side*.96,.5,-.25),.032,white,rotation=(math.pi/2,0,side*math.pi/2))
    # Fasteners and the floor's cut-out edges read at close chase/showroom distances.
    for i in range(6):ellipsoid('FloorFastener',(side*.91,.185,-1.1+i*.24),(.009,.004,.009),rim)
    tube('MirrorStalk',[(side*.34,.88,.28),(side*.66,.94,.45)],.016,carbon)
    ellipsoid('AeroMirror',(side*.73,.96,.46),(.14,.052,.07),paint)
    ellipsoid('MirrorGlass',(side*.73,.96,.402),(.1,.033,.005),rim)
    # Monocoque cockpit sides: leave a real opening, no painted-on black oval.
    loft('CockpitSill_'+str(side),[(-.8,side*.27,.67,.075,.16),(-.48,side*.34,.71,.08,.21),(-.07,side*.35,.72,.08,.2),(.38,side*.31,.67,.1,.2),(.76,side*.24,.62,.12,.15)],paint,n=20)
loft('NoseCone',[(.35,0,.58,.32,.2),(.75,0,.61,.29,.18),(1.18,0,.61,.22,.13),(1.8,0,.47,.15,.11),(2.4,0,.36,.115,.08),(2.69,0,.33,.085,.055)],paint)
cube('SeatBase',(.49,.15,.92),(0,.44,-.08),black,bevel=.05)
loft('SeatBack',[(-.7,0,.65,.23,.21),(-.55,0,.66,.23,.21)],black)
for side in [-1,1]:tube('ShoulderHarness',[(side*.11,.9,-.55),(side*.12,.55,-.08)],.028,white)
# Front and rear aerofoils.
for i in range(4):wing('FrontWingElement_'+str(i),2.6-i*.16,.21+i*.065,2.02-i*.055,.35,carbon if i<2 else paint,sweep=-.11,camber=.045)
for side in [-1,1]:
    tube('WingPylon',[(side*.1,.35,2.3),(side*.18,.16,2.43)],.026,carbon)
    outline=[(side*.99,.13,2.8),(side*1.025,.15,2.36),(side*.98,.39,2.04),(side*.96,.45,2.56)]
    mesh('FrontWingEndplate',outline,[(0,1,2,3)],paint,bevel=0)
    for z in [2.21,2.37]:tube('OutwashFin',[(side*.67,.26,z),(side*.85,.32,z-.06),(side*.96,.32,z-.1)],.012,carbon)
for i in range(3):wing('RearWingElement_'+str(i),-2.33-i*.13,1.05+i*.16,1.65,.42,paint if i==2 else carbon,sweep=.04,camber=.075)
wing('BeamWing',-2.28,.52,1.36,.28,carbon,camber=.035)
for side in [-1,1]:
    cube('RearWingEndplate',(.032,.63,.67),(side*.84,1.13,-2.4),paint,bevel=.025)
    tube('SwanNeckPylon',[(side*.16,.52,-1.95),(side*.19,1.35,-2.04),(side*.29,1.34,-2.36)],.026,carbon)
    text('EndplateBrand','AF', (side*.86,1.14,-2.4),.19,white,rotation=(math.pi/2,0,side*math.pi/2))
cube('RearRainLight',(.12,.13,.07),(0,.4,-2.54),led)
loft('Exhaust',[(-2.56,0,.7,.055,.045),(-2.18,0,.72,.07,.06)],rim,n=16)
# Halo fairing, rear headrest and driver.
tube('Halo', [(-.31,.92,-.61),(-.39,1.18,-.3),(-.31,1.23,.27),(0,1.23,.63),(.31,1.23,.27),(.39,1.18,-.3),(.31,.92,-.61)],.035,carbon)
tube('HaloFrontSupport',[(0,.72,.88),(0,1.23,.63)],.025,carbon)
for side in [-1,1]:
    tube('NosePinstripe',[(side*.04,.408,2.4),(side*.065,.574,1.8),(side*.09,.735,1.15)],.007,white)
    tube('CockpitLip',[(side*.27,.86,-.7),(side*.36,.935,-.2),(side*.32,.88,.3),(side*.25,.78,.68)],.009,carbon)
    mesh('HaloWinglet',[(side*.36,1.17,-.3),(side*.4,1.175,-.1),(side*.41,1.2,.09),(side*.35,1.19,.15)],[(0,1,2,3)],paint)
    for i in range(3):
        mesh('RearBrakeFin',[(side*.68,.35,-1.62-i*.09),(side*.8,.33,-1.72-i*.09),(side*.74,.5,-1.79-i*.09)],[(0,1,2)],carbon)
    # Suited shoulders, arms and gloves connect the driver to the steering wheel.
    ellipsoid('DriverShoulder',(side*.17,.78,-.27),(.11,.12,.12),carbon)
    tube('DriverArm',[(side*.17,.8,-.25),(side*.23,.69,-.02),(side*.18,.8,.22)],.055,carbon)
    ellipsoid('DriverGlove',(side*.18,.81,.24),(.045,.055,.05),white)
helmet=empty('Helmet',body)
ellipsoid('HelmetShell',(0,1.015,-.27),(.205,.235,.235),helmet_mat,helmet)
ellipsoid('Visor',(0,1.04,-.06),(.178,.065,.05),visor,helmet)
tube('HelmetStripe',[(-.06,1.13,-.46),(-.06,1.246,-.27),(-.06,1.14,-.06)],.016,paint,helmet)
steering=empty('SteeringWheel',body,(0,.85,.25))
tube('CarbonSteeringRim',[(-.17,.07,0),(-.2,-.03,0),(-.13,-.1,0),(.13,-.1,0),(.2,-.03,0),(.17,.07,0),(-.17,.07,0)],.022,carbon,steering)
cube('SteeringDisplay',(.19,.09,.022),(0,.015,.012),black,steering,.008)
for i in range(6):ellipsoid('ShiftLED',(-.065+i*.026,.066,.026),(.007,.007,.004),gold if i<4 else led,steering)
for side in [-1,1]:
    for i in range(2):ellipsoid('SteeringButton',(side*.14,-.01-i*.045,.026),(.015,.015,.009),paint if i else gold,steering)

# Suspension, brake ducts, rotating tyres and detailed forged rims.
for label,z in [('F',1.63),('R',-1.75)]:
    for side,suffix in [(-1,'R'),(1,'L')]:
        name=label+suffix # physical driver's left is model +X
        steer=empty('Steer_'+name,root,(side*.87,.37,z))
        spin=empty('Spin_'+name,steer)
        profile=[(-.17,.255),(-.17,.31),(-.153,.35),(-.12,.367),(.12,.367),(.153,.35),(.17,.31),(.17,.255)]
        n=64;verts=[]
        for x,r in profile:
            for i in range(n):a=i/n*math.tau;verts.append((x,r*math.cos(a),r*math.sin(a)))
        faces=[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(profile)-1) for i in range(n)]
        mesh('SlickTyre_'+name,verts,faces,rubber,spin)
        for x in [-.171,.171]:
            ring('CompoundRing',(x,0,0),.304,.0045,gold,spin)
            ring('SidewallRidge',(x,0,0),.329,.002,rubber,spin)
            ring('RimLip',(x*.82,0,0),.246,.009,rim,spin)
        # 10 radial spokes, hub and center-lock hardware, visible while spinning.
        for i in range(10):
            a=i/10*math.tau
            tube('ForgedSpoke',[(side*.16,.055*math.cos(a),.055*math.sin(a)),(side*.14,.225*math.cos(a+.1),.225*math.sin(a+.1))],.014,rim,spin)
        ellipsoid('CenterLock',(side*.177,0,0),(.021,.058,.058),gold,spin)
        ring('BrakeRotor',(side*.1,0,0),.183,.025,rim,spin)
        for i in range(12):
            a=i/12*math.tau
            ellipsoid('RotorDrilling',(side*.129,.183*math.cos(a),.183*math.sin(a)),(.004,.008,.008),black,spin)
        # Embossed fictional tyre branding follows the sidewall arc and rotates.
        for word,base in [('APEX SPORT',0),('SLICK 01',math.pi)]:
            for j,char in enumerate(word):
                if char==' ':continue
                a=base+(j-(len(word)-1)/2)*.13
                up=Vector(coord((0,math.cos(a),math.sin(a))));normal=Vector((side,0,0));right=up.cross(normal)
                rotation=Matrix((right,up,normal)).transposed().to_euler()
                text('TyreSidewallLetter',char,(side*.174,.272*math.cos(a),.272*math.sin(a)),.038,gold,spin,rotation=rotation)
        # White tick makes rolling direction visually inspectable.
        tube('TyreIndex',[(side*.174,.33,0),(side*.174,.351,0)],.007,white,spin)
        for y in [.26,.5]:
            tube('SuspensionWishbone',[(side*.3,y,z-.3),(side*.82,.37,z),(side*.31,y,z+.3)],.015,carbon)
        tube('PushRod',[(side*.22,.75,z-.13),(side*.82,.35,z)],.014,rim)
        ellipsoid('BrakeDuct',(side*.63,.38,z+.02),(.065,.095,.13),carbon)

# Small original marks, not actual F1 sponsor logos.
text('NoseRaceNumber','07',(0,.724,1.15),.2,white,rotation=(0,0,math.pi))
text('NoseBrand','A P E X',(0,.75,.73),.08,white,rotation=(0,0,math.pi))
text('RearWingBrand','S O L I S',(0,1.44,-2.46),.105,white,rotation=(0,0,math.pi))

# Thin manufactured panels get thickness, so no vanishing back faces in close-ups.
for obj in collection.objects:
    if obj.type=='MESH' and any(tag in obj.name for tag in ['Endplate','SharkFin','CarbonBlade','TurningVane','HaloWinglet','RearBrakeFin']):
        mod=obj.modifiers.new('Carbon laminate thickness','SOLIDIFY');mod.thickness=.009

# Normalize normals for closed lofts, convert curves, preserve editable bevels.
for obj in list(collection.objects):
    if obj.type=='MESH':
        import bmesh
        bm=bmesh.new();bm.from_mesh(obj.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(obj.data);bm.free()

# Modelling reference: unexported metric envelope and named dimensions.
ref=bpy.data.collections.new('COL_Reference');scene.collection.children.link(ref)
root['dimensions_note']='5.6 m long, 2.14 m wide, 1.6 m high; tyres 0.734 m diameter'
root['animation_contract']='Body; Helmet; SteeringWheel; Steer_FL/FR/RL/RR; Spin_FL/FR/RL/RR'
scene.world=bpy.data.worlds.new('StudioWorld');scene.world.color=(.2,.2,.2)
scene.render.engine='CYCLES';scene.cycles.samples=24
scene.render.resolution_x=1200;scene.render.resolution_y=800;scene.render.resolution_percentage=100
# Camera/lights are in a dedicated unexported collection and available in .blend.
studio=bpy.data.collections.new('COL_Studio');scene.collection.children.link(studio)
for name,location,power,size in [('Key',(-4,1,7),900,5),('Strip',(4,-1,5),700,4),('Rim',(0,5,4),1000,3)]:
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='DISK';data.size=size
    obj=bpy.data.objects.new(name,data);studio.objects.link(obj);obj.location=location;obj.rotation_euler=(Vector((0,0,.5))-obj.location).to_track_quat('-Z','Y').to_euler()
data=bpy.data.cameras.new('Camera');camera=bpy.data.objects.new('Camera',data);studio.objects.link(camera)
camera.location=(7,-9,4.6);camera.rotation_euler=(Vector((0,0,.55))-camera.location).to_track_quat('-Z','Y').to_euler();camera.data.lens=55;scene.camera=camera
ROOT.joinpath('public/models').mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for obj in collection.objects:obj.select_set(True)
bpy.context.view_layer.objects.active=root
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art/af07.blend'),compress=True)
ROOT.joinpath('output').mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(ROOT/'output/af07-source.glb'),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
scene.render.filepath=str(ROOT/'output/model-preview.png')
ROOT.joinpath('output').mkdir(exist_ok=True)
bpy.ops.render.render(write_still=True)
print('AF07_EXPORT',json.dumps({'objects':len(collection.objects),'glb_bytes':(ROOT/'output/af07-source.glb').stat().st_size}))
