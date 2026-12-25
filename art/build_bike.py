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
collection=bpy.data.collections.new('COL_NR01_Geo');scene.collection.children.link(collection)
def coord(p):return (p[0],-p[2],p[1])
def material(name,color,metal=0,rough=.4):
    m=bpy.data.materials.new(name);m.use_nodes=True;m.diffuse_color=(*color,1)
    bs=next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Metallic'].default_value=metal;bs.inputs['Roughness'].default_value=rough
    if name=='TeamPaint':bs.inputs['Coat Weight'].default_value=.65;bs.inputs['Coat Roughness'].default_value=.22
    return m
paint=material('TeamPaint',(.38,.003,.008),.35,.28)
carbon=material('CarbonWeave',(.026,.03,.034),.35,.38)
bodywork=material('SatinGraphite',(.019,.024,.03),.5,.31)
red=paint
rubber=material('SlickRubber',(.012,.014,.017),.02,.83)
rim=material('ForgedTitanium',(.13,.15,.17),.84,.28)
white=material('IvoryDecal',(.58,.62,.65),.25,.42)
gold=material('TyreCompound',(.52,.54,.48),.08,.7)
black=material('CockpitBlack',(.006,.009,.012),0,.67)
visor=material('HelmetVisor',(.035,.105,.13),.9,.15)
helmet_mat=material('HelmetPearl',(.06,.067,.08),.45,.24)
led=material('RainLight',(.8,.012,.004),.1,.3)
bs=next(n for n in led.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Emission Color'].default_value=(1,.01,0,1);bs.inputs['Emission Strength'].default_value=2

def empty(name,parent=None,location=(0,0,0)):
    obj=bpy.data.objects.new(name,None);collection.objects.link(obj);obj.location=coord(location);obj.parent=parent;return obj
root=empty('NR01');body=empty('Body',root)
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

# NR-01 / NIGHT RIDER. Original modern prototype race motorcycle.
# Metre scale: 1.46m wheelbase, 0.32m tyre radius, 2.13m overall length.
root.name='NR01';root['design']='Original NIGHT RIDER race prototype / carbon and crimson'
leather=material('RaceLeather',(.027,.032,.038),.02,.67)
panelgrey=material('LeatherPanels',(.075,.082,.09),.02,.57)
seam=material('Stitching',(.37,.39,.4),0,.8)
glove=material('GloveLeather',(.035,.04,.046),.03,.6)
chrome=material('ForkTitanium',(.51,.36,.13),.8,.24)
rotor=material('BrakeCarbon',(.15,.16,.17),.5,.58)
glass=material('ScreenGlass',(.22,.32,.37),.35,.17)
bs=next(n for n in glass.node_tree.nodes if n.type=='BSDF_PRINCIPLED');bs.inputs['Alpha'].default_value=.26
glass.diffuse_color=(.22,.32,.37,.26)
# Shared helper uses authored coordinates, pivots always local to parent.
def strut(name,a,b,r,mat,parent=body):tube(name,[a,b],r,mat,parent)
def plate(name,points,mat,parent=body):
    o=mesh(name,points,[tuple(range(len(points)))],mat,parent,smooth=False)
    m=o.modifiers.new('Laminate thickness','SOLIDIFY');m.thickness=.005
    m=o.modifiers.new('Edge radius','BEVEL');m.width=.004;m.segments=2
    return o

def limb(name,length,r1,r2,mat,parent):
    # Y-up longitudinal arm/leg segment, ready for analytic IK in runtime.
    n=16;verts=[]
    for y,r in [(0,r1*.8),(.025,r1),(length*.45,(r1+r2)*.55),(length-.02,r2),(length,r2*.85)]:
        for i in range(n):
            a=i/n*math.tau;verts.append((r*math.cos(a),y,r*math.sin(a)))
    faces=[tuple(reversed(range(n))),tuple(4*n+j for j in range(n))]+[(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(4) for j in range(n)]
    mesh(name,verts,faces,mat,parent)
    for a in [-.9,.9]:
        tube(name+'Seam',[(math.sin(a)*r1,.02,math.cos(a)*r1),(math.sin(a)*r2,length-.02,math.cos(a)*r2)],.0014,seam,parent)

# Motor and chassis, visible through deliberate fairing openings.
ellipsoid('Crankcase',(0,.44,-.1),(.19,.18,.23),rim)
for side in [-1,1]:
    ring('CrankCover',(side*.18,.44,-.08),.105,.013,rim)
    ellipsoid('ClutchCover',(side*.195,.44,-.08),(.017,.098,.098),bodywork)
    for j in range(8):
        a=j/8*math.tau;ellipsoid('CrankBolt',(side*.215,.44+math.cos(a)*.077,-.08+math.sin(a)*.077),(.006,.007,.007),rim)
    strut('TwinSpar',(side*.15,.53,-.40),(side*.14,.91,.39),.038,rim)
    strut('SubFrame',(side*.12,.57,-.34),(side*.11,.89,-.72),.018,bodywork)
    # Deliberately exposed radiator ribs and intake screens.
    for j in range(13):
        cube('RadiatorFin',(.28,.008,.025),(0,.48+j*.02,.39),rim,bevel=.002)
    strut('ExhaustHeader',(side*.085,.43,.17),(side*.11,.22,-.22),.022,chrome)
tube('ExhaustCollector',[(.13,.22,-.22),(.22,.24,-.43),(.25,.39,-.65)],.034,chrome)
tube('ExhaustCan',[(.25,.39,-.65),(.26,.48,-.85)],.057,bodywork)
ring('ExhaustLip',(.26,.48,-.85),.043,.006,rim,axis='y')
# Sculpted closed belly and aerodynamic shell; narrow waist reveals powertrain.
loft('BellyPan',[(-.5,0,.26,.11,.07),(-.32,0,.24,.23,.09),(.05,0,.27,.26,.12),(.35,0,.34,.22,.13),(.48,0,.45,.15,.11)],carbon,n=32)
# Fairing panels leave the center open rather than burying everything in a blob.
for side in [-1,1]:
    verts=[(side*x,y,z) for x,y,z in [(.11,.29,-.38),(.22,.32,-.1),(.285,.43,.30),(.29,.65,.48),(.26,.85,.64),(.19,1.00,.65),(.11,1.03,.43),(.21,.76,.30),(.20,.57,-.03),(.13,.49,-.32)]]
    plate('SculptedSideFairing',verts,bodywork)
    plate('CrimsonFairingBlade',[(side*.288,.48,.3),(side*.299,.68,.48),(side*.27,.81,.59),(side*.257,.76,.50),(side*.25,.49,.16)],paint)
    # layered contemporary winglets, with proper upper / lower planes
    for y in [.77,.87]:
        plate('DownforceWing',[(side*.22,y,.61),(side*.44,y-.035,.50),(side*.45,y-.045,.32),(side*.25,y-.02,.38)],carbon)
    plate('WingEndFence',[(side*.45,.72,.31),(side*.45,.85,.31),(side*.44,.88,.51),(side*.44,.75,.51)],paint)
    plate('SideIntake',[(side*.214,.63,.31),(side*.236,.75,.40),(side*.215,.80,.25),(side*.194,.67,.15)],black)
    for z in [.09,.14,.19]:strut('IntakeSlat',(side*.216,.64,z),(side*.232,.73,z+.05),.004,rim)
    tube('FairingSeam',[(side*.14,.34,-.3),(side*.24,.42,.12),(side*.27,.58,.4)],.002,seam)
    for z,y in [(.48,.72),(.28,.45),(-.24,.38)]:
        ellipsoid('QuarterTurnFastener',(side*.267,y,z),(.004,.007,.007),rim)
loft('FrontCowl',[(.82,0,.83,.09,.065),(.75,0,.87,.21,.10),(.61,0,.94,.24,.10),(.43,0,1.0,.16,.06)],bodywork,n=32)
loft('RamAirInlet',[(.829,0,.833,.062,.026),(.78,0,.84,.067,.026)],black,n=24)
# windscreen is a real curved open surface (not an opaque helmet-like bubble)
verts=[];n=24
for z,y,w,h in [(.73,.95,.145,.035),(.60,1.02,.18,.10),(.41,1.04,.165,.12),(.32,1.01,.14,.12)]:
    for j in range(n+1):
        a=j/n*math.pi;verts.append((math.cos(a)*w,y+math.sin(a)*h,z))
mesh('Windscreen',verts,[(i*(n+1)+j,i*(n+1)+j+1,(i+1)*(n+1)+j+1,(i+1)*(n+1)+j) for i in range(3) for j in range(n)],glass)
# Fuel tank knee recesses, saddle, compact single-seat tail.
loft('FuelTank',[(-.4,0,.85,.12,.08),(-.23,0,.95,.19,.13),(-.03,0,1.01,.21,.15),(.16,0,1.01,.18,.11),(.29,0,.96,.12,.07)],bodywork,n=32)
for side in [-1,1]:
    tube('TankPinstripe',[(side*.11,1.07,.20),(side*.17,1.14,.0),(side*.13,1.02,-.23)],.006,paint)
    ellipsoid('TankGrip',(side*.176,.92,-.18),(.009,.065,.13),rubber)
ring('FuelFiller',(0,1.16,-.01),.047,.006,rim,axis='y')
ellipsoid('FuelCap',(0,1.158,-.01),(.036,.004,.036),bodywork)
loft('Seat',[(-.72,0,.865,.11,.025),(-.53,0,.875,.14,.035),(-.34,0,.885,.105,.03)],rubber)
loft('TailCowl',[(-1.03,0,.91,.02,.025),(-.91,0,.95,.10,.055),(-.71,0,.96,.14,.085),(-.61,0,.91,.12,.06)],bodywork)
for side in [-1,1]:tube('TailSignature',[(side*.035,.96,-1.0),(side*.10,1.0,-.83),(side*.13,.99,-.71)],.006,paint)
# Rear swingarm, linkage and shock have their own animation partition.
swing=empty('SwingArm',body,(0,.45,-.3))
for side in [-1,1]:
    strut('SwingArmBeam',(side*.14,0,0),(side*.14,-.13,-.42),.036,rim,swing)
    strut('SwingArmBrace',(side*.13,.035,0),(side*.14,-.09,-.28),.022,bodywork,swing)
strut('RearShock',(0,.48,-.25),(0,.74,-.47),.022,chrome)
for i in range(10):ring('RearShockCoil',(0,.51+i*.018,-.28-i*.013),.034,.006,paint,axis='y',n=20)
# Front steering pivot and upside-down fork. Wheel center local z=.07.
fork=empty('Fork',body,(0,.32,.67));frontspin=empty('Spin_F',fork,(0,0,.07))
rearspin=empty('Spin_R',swing,(0,-.13,-.42))
for side in [-1,1]:
    strut('ForkStanchion',(side*.105,.03,.07),(side*.105,.51,-.12),.020,chrome,fork)
    strut('ForkOuter',(side*.105,.29,-.03),(side*.105,.61,-.16),.027,bodywork,fork)
    cube('TripleClamp',(.27,.025,.065),(0,.59,-.15),rim,fork,.008)
    cube('RadialCaliper',(.04,.10,.09),(side*.108,.0,-.045),rim,fork,.01)
    tube('BrakeLine',[(side*.13,.05,-.06),(side*.15,.33,-.02),(side*.12,.59,-.16)],.003,black,fork)
# Front fender hugs the tyre without filling the wheel well.
verts=[]
for x in [-.09,.09]:
    for j in range(25):
        a=-.7+j/24*1.4;verts.append((x,math.cos(a)*.345,.07+math.sin(a)*.345))
mesh('FrontMudguard',verts,[(j,j+1,26+j,25+j) for j in range(24)],carbon,fork)
for axle,spin,width in [('F',frontspin,.09),('R',rearspin,.12)]:
    profile=[(-width,.22),(-width,.26),(-width*.85,.30),(-width*.5,.32),(0,.324),(width*.5,.32),(width*.85,.30),(width,.26),(width,.22)]
    n=64;verts=[]
    for x,r in profile:
        for i in range(n):a=i/n*math.tau;verts.append((x,r*math.cos(a),r*math.sin(a)))
    mesh('RaceSlick_'+axle,verts,[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(profile)-1) for i in range(n)],rubber,spin)
    for side in [-1,1]:
        ring('RimLip',(side*width*.8,0,0),.227,.01,rim,spin)
        ring('TyreSidewall',(side*width,0,0),.272,.0016,gold,spin)
        for i in range(7):
            a=i/7*math.tau
            strut('ForgedSpoke',(side*.04,.04*math.cos(a),.04*math.sin(a)),(side*width*.75,.22*math.cos(a+.17),.22*math.sin(a+.17)),.011,rim,spin)
        ring('DiscOuter',(side*(width+.007),0,0),.152,.017,rotor,spin)
        ring('DiscCarrier',(side*(width+.006),0,0),.109,.006,rim,spin)
        for i in range(18):
            a=i/18*math.tau
            ellipsoid('RotorDrill',(side*(width+.025),.153*math.cos(a),.153*math.sin(a)),(.0018,.0035,.0035),black,spin)
        for i in range(6):
            a=i/6*math.tau;strut('RotorSpider',(side*(width+.008),.05*math.cos(a),.05*math.sin(a)),(side*(width+.008),.116*math.cos(a+.12),.116*math.sin(a+.12)),.008,rim,spin)
    strut('Axle',(-width-.02,0,0),(width+.02,0,0),.027,rim,spin)
    tube('TyreDatum',[(width,.285,0),(width,.31,0)],.003,white,spin)
# Chain loop and sprocket on left side; chain links are authored, not texture.
ring('RearSprocket',(.135,.32,-.72),.125,.012,rim)
for i in range(18):
    a=i/18*math.tau;ellipsoid('SprocketTooth',(.135,.32+.133*math.cos(a),-.72+.133*math.sin(a)),(.009,.009,.009),rim)
for y in [.20,.445]:
    strut('ChainRun',(.14,y,-.72),(.14,.4 if y>.3 else .32,-.19),.007,black)
    for i in range(20):
        t=i/19;ellipsoid('ChainLink',(.145,y*(1-t)+(.4 if y>.3 else .32)*t,-.72+.53*t),(.006,.006,.012),rim)
# Clip-on bars remain separate, hands parented to grips and arms solved to them.
bars=empty('Handlebar',body,(0,1.015,.49))
for side,suffix in [(1,'L'),(-1,'R')]:
    strut('ClipOn',(side*.10,-.03,-.015),(side*.34,.0,0),.013,rim,bars)
    strut('Grip',(side*.245,.0,0),(side*.35,.0,0),.019,rubber,bars)
    strut('BarEnd',(side*.35,.0,0),(side*.365,.0,0),.022,bodywork,bars)
    hand=empty('Hand_'+suffix,bars,(side*.29,.0,0))
    empty('Wrist_'+suffix,hand,(0,.018,-.052))
    ellipsoid('GlovePalm',(0,.012,-.026),(.052,.022,.043),glove,hand)
    ellipsoid('CarbonKnuckle',(0,.035,-.012),(.047,.009,.022),carbon,hand)
    cube('GloveCuff',(.085,.045,.055),(0,.014,-.068),glove,hand,.012)
    tube('CuffStitch',[(-.036,.035,-.078),(0,.04,-.08),(.036,.035,-.078)],.0015,seam,hand)
    for i in range(4):
        finger=empty('Finger_'+suffix+'_'+str(i),hand,((i-1.5)*.021,.0,.005))
        # curled around the transverse grip: three phalanges, knuckles, seams.
        points=[(0,.025,-.008),(0,.018,.023),(0,-.009,.029),(0,-.023,.009),(0,-.014,-.008)]
        tube('FingerPhalanges',points,.0085,glove,finger)
        for y,z in [(.019,.01),(.002,.028)]:ellipsoid('FingerGuard',(0,y,z),(.008,.005,.008),panelgrey,finger)
        tube('FingerSeam',[(.007,.019,-.005),(.007,.015,.02),(.007,-.007,.025)],.001,seam,finger)
    thumb=empty('Thumb_'+suffix,hand,(-side*.043,-.005,-.025))
    tube('Thumb',[(-side*.003,.008,0),(-side*.015,-.009,.019),(0,-.025,.032),(side*.014,-.019,.021)],.01,glove,thumb)
    lever=empty('Lever_'+suffix,bars,(side*.20,-.005,.061))
    tube('BrakeClutchLever',[(0,0,0),(side*.07,.0,.018),(side*.15,.0,.014)],.006,rim,lever)
    ellipsoid('LeverBall',(side*.15,0,.014),(.009,.009,.009),rim,lever)
    cube('Switchgear',(.028,.05,.043),(side*.229,0,-.004),black,bars,.006)
    cube('SwitchButton',(.008,.008,.008),(side*.234,.027,.004),paint,bars,.002)
cube('Dashboard',(.16,.09,.016),(0,1.03,.55),black,bevel=.008)
cube('DashboardScreen',(.139,.064,.003),(0,1.039,.539),visor,bevel=.003)
# Rider rig: head, torso and articulated limbs, pose controlled at runtime.
rider=empty('Rider',body)
loft('LeatherTorso',[(-.48,0,.99,.105,.075),(-.33,0,1.035,.13,.095),(-.12,0,1.11,.15,.10),(.08,0,1.205,.17,.10),(.19,0,1.21,.135,.07)],leather,rider,n=32)
ellipsoid('BackAeroHump',(0,1.17,-.16),(.105,.10,.16),panelgrey,rider)
for side in [-1,1]:
    tube('TorsoPanelSeam',[(side*.12,1.02,-.4),(side*.14,1.13,-.12),(side*.15,1.23,.08)],.002,seam,rider)
    tube('RaceSuitStripe',[(side*.1,1.05,-.4),(side*.12,1.17,-.12),(side*.14,1.26,.08)],.008,paint,rider)
strut('Neck',(0,1.24,.17),(0,1.29,.25),.056,black,rider)
helmet=empty('Helmet',rider,(0,1.365,.285))
ellipsoid('HelmetShell',(0,0,0),(.137,.158,.181),helmet_mat,helmet)
loft('ChinGuard',[(.17,0,-.07,.075,.038),(.14,0,-.04,.119,.052),(.06,0,-.045,.136,.05),(-.025,0,-.06,.105,.035)],bodywork,helmet)
# Visor follows front hemisphere with swept sides; dark reflective, not flat disk.
verts=[];cols=32;rows=6
for i in range(rows+1):
    pitch=-.05+i/rows*.45
    for j in range(cols+1):
        a=-1.45+j/cols*2.9;verts.append((.14*math.sin(a)*math.cos(pitch),.16*math.sin(pitch),.183*math.cos(a)*math.cos(pitch)))
mesh('Visor',verts,[(i*(cols+1)+j,i*(cols+1)+j+1,(i+1)*(cols+1)+j+1,(i+1)*(cols+1)+j) for i in range(rows) for j in range(cols)],visor,helmet)
for side in [-1,1]:
    ellipsoid('VisorPivot',(side*.137,.01,.025),(.005,.019,.019),rim,helmet)
    tube('HelmetCrimson',[(side*.08,.125,.09),(side*.10,.13,-.02),(side*.08,.08,-.14)],.009,paint,helmet)
    cube('HelmetVent',(.027,.011,.023),(side*.04,.144,.025),black,helmet,.003)
    cube('ChinVent',(.027,.013,.004),(side*.034,-.077,.169),black,helmet,.003)
tube('VisorSeal',[(-.13,-.01,.06),(-.095,-.012,.142),(0,-.013,.185),(.095,-.012,.142),(.13,-.01,.06)],.003,rubber,helmet)
# Arms and legs use uniform Y-up segments; joints overlap without exposed gaps.
for side,suffix in [(1,'L'),(-1,'R')]:
    upper=empty('UpperArm_'+suffix,rider);limb('UpperArm',.29,.063,.048,leather,upper)
    ellipsoid('ShoulderArmor',(0,.035,0),(.071,.065,.067),panelgrey,upper)
    fore=empty('Forearm_'+suffix,rider);limb('Forearm',.265,.049,.037,leather,fore)
    ellipsoid('ElbowArmor',(0,.015,0),(.055,.045,.055),carbon,fore)
    thigh=empty('Thigh_'+suffix,rider);limb('Thigh',.44,.085,.061,leather,thigh)
    shin=empty('Shin_'+suffix,rider);limb('Shin',.43,.059,.038,leather,shin)
    ellipsoid('KneeArmor',(side*.02,.02,.015),(.065,.065,.06),panelgrey,shin)
    ellipsoid('KneeSlider',(side*.066,.015,.02),(.018,.05,.043),white,shin)
    foot=empty('Foot_'+suffix,body,(side*.22,.355,-.40))
    ellipsoid('RaceBoot',(0,.04,.015),(.049,.074,.12),leather,foot)
    cube('BootSole',(.095,.019,.22),(0,-.015,.021),rubber,foot,.014)
    cube('ToeSlider',(.012,.035,.067),(side*.045,.008,.085),rim,foot,.006)
    for z in [-.06,-.025,.01]:cube('BootAccordion',(.085,.008,.012),(0,.09,z),panelgrey,foot,.003)
    strut('Rearset', (side*.14,.38,-.35),(side*.22,.35,-.38),.009,rim)
    strut('Footpeg',(side*.18,.34,-.4),(side*.27,.34,-.4),.009,rim)
    strut('FootControl',(side*.22,.34,-.38),(side*.22,.33,-.26),.005,rim)
root['animation_contract']='Body; Fork; Spin_F/R; SwingArm; Handlebar; Rider; Helmet; Hand/Wrist/UpperArm/Forearm/Thigh/Shin/Foot L/R; Finger L/R 0..3; Thumb L/R; Lever L/R'
# Initial IK pose in source for representative render and editable asset.
def pose_segment(obj,a,b,length):
    obj.location=coord(a);obj.rotation_mode='QUATERNION'
    obj.rotation_quaternion=Vector((0,0,1)).rotation_difference(Vector(coord(b))-Vector(coord(a)))
    obj.scale.z=(Vector(coord(b))-Vector(coord(a))).length/length
for side,suffix in [(1,'L'),(-1,'R')]:
    shoulder=(side*.15,1.22,.12);elbow=(side*.34,1.05,.18);wrist=(side*.29,1.033,.438)
    pose_segment(bpy.data.objects['UpperArm_'+suffix],shoulder,elbow,.29)
    pose_segment(bpy.data.objects['Forearm_'+suffix],elbow,wrist,.265)
    hip=(side*.095,.99,-.4);knee=(side*.25,.65,-.045);ankle=(side*.22,.40,-.43)
    pose_segment(bpy.data.objects['Thigh_'+suffix],hip,knee,.44)
    pose_segment(bpy.data.objects['Shin_'+suffix],knee,ankle,.43)
# normals, source save and GLB
import bmesh
for o in collection.objects:
    if o.type=='MESH':
        bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(o.data);bm.free()
        o.data.validate()
# Join static geometry by material within each animation partition. Retain pivots.
partitions=[o for o in collection.objects if o.type=='EMPTY']
for pivot in partitions:
    groups={}
    for o in list(pivot.children):
        if o.type not in ['MESH','CURVE','FONT']:continue
        if not o.data.materials:continue
        groups.setdefault(o.data.materials[0].name,[]).append(o)
    for matname,objects in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objects:o.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        bpy.ops.object.convert(target='MESH')
        bpy.ops.object.join()
        joined=bpy.context.object;joined.name='SM_'+pivot.name+'_'+matname
out=ROOT/'output';out.mkdir(exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in collection.objects:o.select_set(True)
bpy.context.view_layer.objects.active=root
scene.world=bpy.data.worlds.new('BikeStudio');scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.15,.18,.22,1)
scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.6
scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=True
scene.render.resolution_x=1400;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
studio=bpy.data.collections.new('Studio');scene.collection.children.link(studio)
for name,loc,power,size in [('Key',(3,-4,5),650,4),('Rim',(-3,1,4),850,3),('Soft',(1,4,3),500,3)]:
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='DISK';data.size=size
    o=bpy.data.objects.new(name,data);studio.objects.link(o);o.location=loc;o.rotation_euler=(Vector((0,0,.7))-o.location).to_track_quat('-Z','Y').to_euler()
data=bpy.data.cameras.new('Camera');camera=bpy.data.objects.new('Camera',data);studio.objects.link(camera);scene.camera=camera;data.lens=55
camera.location=(3.2,-4.0,2.25);camera.rotation_euler=(Vector((0,0,.73))-camera.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art/nr01.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(out/'nr01-source.glb'),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
for name,pos,target in [('quarter',(3.2,-4.0,2.25),(0,0,.73)),('side',(4.1,0,1.7),(0,0,.73)),('rear',(-3.1,3.8,2.2),(0,0,.73)),('hands',(.8,-1.6,1.7),(0,-.40,1.05))]:
    camera.location=pos;camera.rotation_euler=(Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(out/f'nr01-{name}.png');bpy.ops.render.render(write_still=True)
print('NR01_EXPORT', (out/'nr01-source.glb').stat().st_size)
