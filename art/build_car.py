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

# -- AF-07 NIGHTFALL: newly authored surfaces, based on SF-24 photo proportions --
# Slender monocoque and sidepods are shaped cross sections, not intersecting ovals.
def shell(name,sections,mat=bodywork,parent=body):
    # z, left/right center x, bottom y, shoulder y, top y, half width
    verts=[]
    for z,x,bottom,shoulder,top,width in sections:
        profile=[(-.72,bottom),(.72,bottom),(1,shoulder-.055),(.99,shoulder),(.8,top-.015),(.36,top),(0,top+.003),(-.36,top),(-.8,top-.015),(-.99,shoulder),(-1,shoulder-.055)]
        verts.extend((x+xx*width,y,z) for xx,y in profile)
    n=11;faces=[tuple(reversed(range(n))),tuple((len(sections)-1)*n+j for j in range(n))]
    faces += [(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(len(sections)-1) for j in range(n)]
    return mesh(name,verts,faces,mat,parent,bevel=.009)

def panel(name,points,mat=carbon,thickness=.006,parent=body):
    o=mesh(name,points,[tuple(range(len(points)))],mat,parent,smooth=False)
    m=o.modifiers.new('Laminate thickness','SOLIDIFY');m.thickness=thickness
    m=o.modifiers.new('Finished panel edges','BEVEL');m.width=.003;m.segments=2
    return o

def foil(name,stations,mat=carbon,parent=body):
    # x, z center, y, chord, incidence. Thin closed airfoil, spanwise shaped.
    n=28;verts=[]
    for x,z,y,chord,incidence in stations:
        for j in range(n):
            a=j/n*math.tau;u=(1+math.cos(a))/2
            dz=(u-.5)*chord;dy=math.sin(a)*chord*.026+math.sin(math.pi*u)*chord*.045
            verts.append((x,y+dy+dz*incidence,z+dz))
    faces=[tuple(reversed(range(n))),tuple((len(stations)-1)*n+j for j in range(n))]
    faces += [(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(len(stations)-1) for j in range(n)]
    return mesh(name,verts,faces,mat,parent)

# Underbody: narrow waist, venturi mouths, raised diffuser and layered floor edge.
outline=[(-.57,-2.57),(.57,-2.57),(.72,-1.94),(.87,-1.31),(.96,-.5),(.95,.31),(.79,.82),(.5,1.17),(.29,1.28),(-.29,1.28),(-.5,1.17),(-.79,.82),(-.95,.31),(-.96,-.5),(-.87,-1.31),(-.72,-1.94)]
n=len(outline);verts=[(x,y,z) for y in [.102,.135] for x,z in outline]
mesh('VenturiFloor',verts,[tuple(reversed(range(n))),tuple(range(n,n*2))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],carbon,bevel=.006)
for side in [-1,1]:
    # Actual venturi tunnel mouth rather than a broad flat plank.
    shell('VenturiInlet',[(.9,side*.58,.125,.19,.245,.22),(.63,side*.62,.11,.16,.195,.23),(.22,side*.63,.11,.13,.15,.22)],carbon)
    panel('FloorScroll',[(side*.82,.136,-1.4),(side*.94,.14,-.73),(side*.97,.165,-.2),(side*.94,.18,.38),(side*.9,.23,.22),(side*.91,.192,-.4),(side*.78,.155,-1.45)])
    for i in range(3):
        z=.86-i*.155
        panel('VenturiFence',[(side*.42,.14,z),(side*.76,.15,z-.19),(side*.75,.29,z-.24),(side*.45,.24,z-.06)])
    for x in [.13,.32,.49]:
        panel('DiffuserFence',[(side*x,.105,-1.87),(side*x,.105,-2.6),(side*x,.34,-2.6),(side*x,.19,-1.9)])
    panel('DiffuserRamp',[(side*.03,.13,-1.9),(side*.59,.13,-1.9),(side*.6,.34,-2.56),(side*.03,.34,-2.56)])

# Closed monocoque ahead of cockpit; upper shell blends into a very low nose.
shell('SurvivalCell',[(1.1,0,.24,.44,.49,.175),(.82,0,.21,.48,.56,.24),(.43,0,.23,.5,.59,.285),(.28,0,.25,.5,.595,.29)])
shell('TaperedNose',[(2.68,0,.16,.22,.235,.075),(2.49,0,.18,.245,.27,.09),(2.17,0,.22,.29,.31,.105),(1.86,0,.27,.34,.36,.125),(1.51,0,.31,.39,.405,.145),(1.08,0,.31,.44,.49,.175)],bodywork)
# Cockpit aperture, straight shoulder line and low padded headrest.
for side in [-1,1]:
    shell('CockpitShoulder',[(.37,side*.29,.26,.5,.595,.055),(.08,side*.315,.29,.56,.65,.055),(-.31,side*.315,.29,.58,.68,.06),(-.62,side*.28,.3,.58,.68,.065),(-.83,side*.24,.32,.56,.66,.075)],bodywork)
    tube('CockpitRim',[(side*.27,.6,.36),(side*.32,.666,.04),(side*.32,.695,-.35),(side*.26,.68,-.71)],.009,carbon)
shell('RearHeadrest',[(-.79,0,.4,.6,.72,.23),(-.64,0,.41,.59,.71,.23)],carbon)
cube('SeatBase',(.44,.085,.75),(0,.36,-.12),black,bevel=.03)
cube('SeatBack',(.39,.3,.08),(0,.5,-.61),black,bevel=.025)
for side in [-1,1]:tube('Harness',[(side*.09,.65,-.56),(side*.1,.41,-.18)],.019,black)

# Long SF-24-inspired downwash sidepods with real slit inlets and undercuts.
for side in [-1,1]:
    sections=[(.65,side*.56,.35,.55,.605,.265),(.5,side*.58,.325,.56,.61,.285),(.22,side*.63,.27,.55,.6,.29),(-.17,side*.65,.225,.49,.56,.28),(-.64,side*.61,.19,.38,.47,.25),(-1.05,side*.52,.18,.3,.385,.21),(-1.43,side*.4,.185,.255,.31,.14),(-1.65,side*.32,.21,.25,.285,.085)]
    shell('DownwashSidepod',sections,bodywork)
    # Open rectangular intake throat; an inner black duct continues aft.
    x0=side*.56;front=.671
    contour=[(-.215,.448),(.22,.448),(.247,.505),(.22,.561),(-.2,.562),(-.241,.512)]
    verts=[(x0+side*x,y,front+z) for z in [0,-.14] for x,y in contour]
    count=len(contour);faces=[(i,(i+1)%count,(i+1)%count+count,i+count) for i in range(count)]+[tuple(range(count,count*2))]
    mesh('RecessedSidepodDuct',verts,faces,black)
    # Top lip overhang is broad and thin, not an oval ring glued to the body.
    panel('SidepodUpperLip',[(side*.29,.566,.73),(side*.78,.57,.73),(side*.83,.591,.53),(side*.31,.605,.49)],carbon)
    panel('SidepodLowerLip',[(side*.31,.445,.682),(side*.77,.445,.682),(side*.8,.435,.61),(side*.3,.43,.61)],carbon)
    panel('RedIntakeSlash',[(side*.32,.573,.735),(side*.77,.576,.735),(side*.79,.583,.7),(side*.33,.58,.7)],red,.004)
    # Surface-following diagonal accent, mostly carbon body remains exposed.
    panel('RedSidepodSlash',[(side*.918,.535,.18),(side*.916,.485,-.11),(side*.807,.391,-.67),(side*.79,.389,-.75),(side*.9,.5,-.08),(side*.904,.54,.21)],red,.003)
    panel('UndercutShadow',[(side*.31,.22,.58),(side*.61,.24,.48),(side*.78,.23,.03),(side*.7,.19,-.65),(side*.46,.16,-1.02)],carbon)
    for i in range(6):
        z=-.23-i*.105
        panel('CoolingLouvre',[(side*.48,.535-i*.022,z),(side*.72,.535-i*.025,z-.04),(side*.7,.516-i*.025,z-.075),(side*.47,.516-i*.022,z-.035)],black,.004)
    # Slim mirrors with aerodynamic stalk and real mirrored back face.
    tube('MirrorStay',[(side*.3,.58,.34),(side*.59,.67,.42),(side*.73,.67,.42)],.011,carbon)
    shell('AeroMirror',[(.49,side*.75,.65,.68,.7,.105),(.36,side*.75,.65,.68,.7,.105)],bodywork)
    cube('MirrorGlass',(.17,.026,.003),(side*.75,.674,.357),visor,bevel=.001)
    # Small neutral lettering: no copied Ferrari sponsor livery.
    text('SidepodBrand','A P E X',(side*.936,.43,-.02),.085,white,rotation=(math.pi/2,0,side*math.pi/2))
    for i in range(7):
        ellipsoid('FloorFastener',(side*.91,.149,.21-i*.22),(.006,.003,.006),rim)

# Low spine, triangular intake and narrow coke-bottle engine cover.
shell('EngineSpine',[(-.75,0,.35,.69,.88,.23),(-.94,0,.31,.66,.88,.22),(-1.2,0,.28,.58,.76,.19),(-1.5,0,.25,.46,.6,.155),(-1.9,0,.22,.32,.4,.11),(-2.2,0,.22,.27,.315,.07)],bodywork)
panel('SharkFin',[(0,.86,-.9),(0,.68,-1.36),(0,.43,-2.11),(0,.51,-2.11),(0,.81,-1.24)],carbon,.008)
# Roll hoop 1.1 m maximum, matching low modern F1 silhouette.
shell('RollHoop',[(-.83,0,.72,.91,1.08,.13),(-.7,0,.72,.94,1.095,.125),(-.6,0,.74,.93,1.08,.115)],carbon)
panel('AirboxOpening',[(-.089,.9,-.583),(.089,.9,-.583),(0,1.069,-.583)],black,.004)
panel('AirboxRedEdge',[(-.1,.898,-.578),(-.087,.901,-.575),(.002,1.069,-.575),(0,1.088,-.578)],red,.003)
for side in [-1,1]:
    panel('SpineAccent',[(side*.08,.88,-.84),(side*.035,.76,-1.21),(side*.015,.516,-1.73),(side*.031,.51,-1.72),(side*.052,.756,-1.2),(side*.096,.88,-.84)],red,.003)

# Four aero elements, swept front tips and gaps visible from front and top.
for i in range(4):
    stations=[]
    for x in [-1,-.82,-.51,-.2,0,.2,.51,.82,1]:
        a=abs(x);z=2.49-i*.15-a*.2
        y=.155+i*.056+.022*math.sin(a*math.pi)-a*.01
        stations.append((x,z,y,.29-i*.012,.05+i*.13))
    foil('FrontWing_'+str(i),stations,carbon)
for side in [-1,1]:
    panel('FrontWingEndplate',[(side*.99,.12,2.6),(side*1.0,.11,2.2),(side*.96,.19,1.88),(side*.94,.37,1.96),(side*.97,.32,2.37)],carbon,.009)
    panel('FrontWingRedTip',[(side*.997,.14,2.56),(side*1.006,.135,2.31),(side*.997,.153,2.26),(side*.989,.16,2.52)],red,.003)
    for i in range(3):
        x=side*(.43+i*.17)
        panel('FlapAdjuster',[(x,.22+i*.008,2.32),(x,.255+i*.008,2.24),(x,.32+i*.008,2.13),(x,.28+i*.008,2.11)],rim,.004)
    # Long red shoulder stripe instead of a fully painted nose.
    panel('NoseStripe',[(side*.044,.246,2.6),(side*.061,.306,2.13),(side*.104,.404,1.53),(side*.092,.406,1.53),(side*.048,.308,2.13),(side*.032,.247,2.6)],red,.003)
    tube('FrontWingMount',[(side*.075,.22,2.38),(side*.1,.14,2.31)],.011,carbon)

# Curved spoon rear wing, swept endplates, beam wing and realistic pylon.
for index in range(2):
    stations=[]
    for x in [-.84,-.72,-.42,0,.42,.72,.84]:
        a=abs(x)/.84
        stations.append((x,-2.32-index*.16-.035*a,.745+index*.16+.14*a*a,.42-index*.09,.42+index*.3))
    foil('SpoonRearWing_'+str(index),stations,carbon)
foil('BeamWing',[(x,-2.33,.38+.035*abs(x),.22,.22) for x in [-.65,0,.65]],carbon)
for side in [-1,1]:
    panel('SweptRearEndplate',[(side*.84,.98,-2.12),(side*.85,1.005,-2.49),(side*.83,.87,-2.68),(side*.81,.61,-2.54),(side*.81,.52,-2.23),(side*.83,.72,-2.23)],carbon,.009)
    panel('RearEndplateAccent',[(side*.852,.99,-2.17),(side*.86,1.008,-2.49),(side*.847,.985,-2.56),(side*.84,.971,-2.19)],red,.003)
    tube('SwanNeckPylon',[(side*.11,.32,-2.03),(side*.13,.83,-2.09),(side*.2,.91,-2.26),(side*.26,.9,-2.4)],.018,carbon)
    cube('RearEndplateLight',(.013,.105,.017),(side*.858,.72,-2.54),led,bevel=.004)
    text('RearEndplateMark','07',(side*.862,.76,-2.39),.09,white,rotation=(math.pi/2,0,side*math.pi/2))
cube('RearRainLight',(.082,.1,.025),(0,.32,-2.56),led,bevel=.008)
loft('TitaniumExhaust',[(-2.53,0,.4,.033,.033),(-2.13,0,.4,.043,.043)],rim,n=16)
loft('ExhaustHollow',[(-2.536,0,.4,.026,.026),(-2.48,0,.4,.027,.027)],black,n=16)

# Halo height 0.93 m, genuinely low over the cockpit.
tube('Halo',[(-.285,.69,-.66),(-.34,.87,-.38),(-.31,.93,.1),(0,.935,.54),(.31,.93,.1),(.34,.87,-.38),(.285,.69,-.66)],.025,carbon)
tube('HaloPillar',[(0,.56,.76),(0,.935,.54)],.019,carbon)
for side in [-1,1]:
    tube('HaloRedPinstripe',[(side*.3,.94,.1),(side*.24,.95,.25),(side*.13,.95,.43)],.004,red)

# Articulated seated driver, real hand silhouette and five curled fingers.
suit=material('NomexSuit',(.035,.041,.05),.03,.83)
seam=material('SuitStitching',(.2,.22,.24),0,.78)
glove=material('NomexGlove',(.11,.12,.13),.01,.79)
gripmat=material('GloveGrip',(.027,.03,.035),0,.94)
helmet=empty('Helmet',body)
ellipsoid('HelmetShell',(0,.79,-.22),(.164,.19,.195),helmet_mat,helmet)
# Separate shell edge, thick visor, hinge hardware, vents and tear-off studs.
ellipsoid('Visor',(0,.806,-.044),(.151,.052,.029),visor,helmet)
tube('VisorGasket',[(-.147,.817,-.075),(-.105,.857,-.044),(0,.865,-.032),(.105,.857,-.044),(.147,.817,-.075)],.005,black,helmet)
tube('ChinGuard',[(-.12,.739,-.065),(0,.711,-.031),(.12,.739,-.065)],.007,carbon,helmet)
tube('HelmetAccent',[(0,.91,-.36),(0,.979,-.22),(0,.9,-.05)],.008,red,helmet)
for side in [-1,1]:
    ellipsoid('VisorHinge',(side*.151,.802,-.095),(.007,.015,.015),rim,helmet)
    ellipsoid('TearOffPin',(side*.107,.824,-.015),(.005,.005,.003),rim,helmet)
    for j in range(3):cube('HelmetVent',(.024,.006,.004),(side*(.029+j*.022),.902,-.072),black,helmet,.002)
    tube('HelmetLowerSeal',[(side*.13,.68,-.31),(side*.15,.684,-.17),(side*.1,.697,-.065)],.005,black,helmet)
# Seated torso and legs are appropriately concealed by the monocoque.
ellipsoid('DriverTorso',(0,.49,-.32),(.19,.19,.18),suit)
for side,suffix in [(1,'L'),(-1,'R')]:
    ellipsoid('DriverThigh',(side*.087,.27,.05),(.077,.075,.25),suit)
    tube('DriverCalf',[(side*.083,.25,.24),(side*.07,.22,.58)],.048,suit)
    ellipsoid('RaceBoot',(side*.07,.235,.7),(.049,.055,.13),black)
    tube('TrouserSeam',[(side*.13,.31,-.06),(side*.13,.305,.21),(side*.105,.26,.5)],.002,seam)
    # HANS shoulder yoke and tethers restrict helmet motion.
    tube('HANSYoke',[(side*.16,.645,-.5),(side*.18,.67,-.36),(side*.15,.64,-.18)],.022,carbon)
    tube('HANSTether',[(side*.14,.735,-.28),(side*.18,.66,-.43)],.004,black)
    tube('ShoulderBelt',[(side*.1,.67,-.51),(side*.12,.59,-.22),(side*.055,.435,-.08)],.021,red)
    tube('LapBelt',[(side*.16,.39,-.23),(side*.06,.425,-.08)],.018,red)
    cube('BeltAdjuster',(.042,.022,.034),(side*.11,.567,-.16),rim,bevel=.004)
    # Arm meshes authored along local +Y. Runtime analytic IK positions joints.
    shoulder=empty('Shoulder_'+suffix,body,(side*.145,.605,-.22))
    upper=empty('UpperArm_'+suffix,body,(side*.145,.605,-.22))
    fore=empty('Forearm_'+suffix,body,(side*.2,.49,-.03))
    ellipsoid('SuitUpperArm',(0,.09,0),(.052,.115,.05),suit,upper)
    ellipsoid('SuitForearm',(0,.1,0),(.043,.115,.039),suit,fore)
    for part,length,width in [(upper,.2,.043),(fore,.21,.035)]:
        tube('ArmSeam',[(-width*.6,.01,.028),(-width,.08,.032),(-width*.7,length,.027)],.002,seam,part)
        for j in range(3):tube('ElbowFabricFold',[(-width,.027+j*.012,0),(0,.03+j*.012,.039),(width,.027+j*.012,0)],.0025,seam,part)
    ellipsoid('ShoulderPatch',(0,.008,.037),(.031,.028,.003),red,upper)
steering=empty('SteeringWheel',body,(0,.625,.2))
tube('SteeringGrip',[(-.145,.044,0),(-.17,-.015,0),(-.11,-.071,0),(.11,-.071,0),(.17,-.015,0),(.145,.044,0),(-.145,.044,0)],.019,carbon,steering)
cube('SteeringFace',(.22,.1,.014),(0,-.005,.001),carbon,steering,.012)
cube('SteeringDisplay',(.115,.045,.002),(0,.015,.01),visor,steering,.002)
for i in range(8):ellipsoid('ShiftLED',(-.07+i*.02,.055,.014),(.005,.005,.003),gold if i<5 else red,steering)
for side,suffix in [(1,'L'),(-1,'R')]:
    for i in range(3):ellipsoid('SteeringButton',(side*(.09 if i<2 else .05),-.005-i*.02,.015),(.008,.008,.004),red if i==0 else white,steering)
    hand=empty('Hand_'+suffix,steering,(side*.153,-.005,-.022))
    wrist=empty('Wrist_'+suffix,hand,(side*.008,-.018,-.04))
    # Broad palm, defined thenar pad and long gauntlet cuff.
    ellipsoid('GlovePalm',(side*.009,-.002,-.012),(.028,.046,.021),glove,hand)
    ellipsoid('ThenarPad',(-side*.008,-.019,.001),(.018,.023,.015),gripmat,hand)
    loft('GloveCuff',[(-.076,side*.012,-.018,.026,.027),(-.048,side*.012,-.014,.028,.03),(-.027,side*.01,-.011,.024,.028)],glove,hand,n=16)
    tube('CuffPiping',[(-.015,-.041,-.05),(side*.012,-.045,-.05),(.029,-.04,-.05)],.002,red,hand)
    for j in range(4):
        y=.029-j*.019;radius=.0078 if j<2 else .0066
        finger=empty('Finger_'+suffix+'_'+str(j),hand,(0,y,0))
        # Three phalanges curl around the wheel's rubber grip.
        points=[(side*.021,0,-.013),(side*.033,-.001,.003),(side*.025,-.003,.025),(side*.004,-.005,.032),(-side*.009,-.006,.022)]
        tube('FingerPhalanges',points,radius,glove,finger)
        for k in [1,2]:ellipsoid('FingerKnuckle',points[k],(radius*1.12,radius*1.1,radius*1.12),glove,finger)
        tube('FingerSeam',[(side*.025,.004,-.01),(side*.037,.004,.008),(side*.023,.003,.029)],.0012,seam,finger)
        tube('PalmGripStrip',[(side*.006,-.006,.033),(-side*.008,-.006,.025)],.003,gripmat,finger)
    thumb=empty('Thumb_'+suffix,hand)
    tube('ThumbPhalanges',[(-side*.013,-.022,-.012),(-side*.026,-.025,.002),(-side*.023,-.017,.019),(-side*.009,-.012,.023)],.010,glove,thumb)
    ellipsoid('ThumbKnuckle',(-side*.024,-.024,.001),(.012,.012,.012),glove,thumb)
    tube('GloveBackSeam',[(side*.008,.035,-.032),(side*.015,0,-.035),(side*.014,-.035,-.038)],.0018,seam,hand)
    cube('GloveLogo',(.018,.018,.002),(side*.011,.01,-.034),red,hand,.002)
    panel('ShiftPaddle',[(side*.11,.027,-.04),(side*.13,-.028,-.045),(side*.085,-.043,-.04),(side*.08,.024,-.037)],carbon,.004,steering)
cube('HarnessBuckle',(.06,.04,.025),(0,.432,-.07),rim,bevel=.006)
# 18-inch aero wheel covers, broader rear tyres and nonrotating brake duct hardware.
for axle,z in [('F',1.62),('R',-1.91)]:
    for side,suffix in [(-1,'R'),(1,'L')]:
        name=axle+suffix;half=.15 if axle=='F' else .185
        center=side*(.84 if axle=='F' else .815)
        steer=empty('Steer_'+name,root,(center,.37,z));spin=empty('Spin_'+name,steer)
        profile=[(-half,.24),(-half,.29),(-half*.97,.329),(-half*.8,.357),(-half*.55,.367),(half*.55,.367),(half*.8,.357),(half*.97,.329),(half,.29),(half,.24)]
        verts=[];n=64
        for x,r in profile:
            for j in range(n):a=j/n*math.tau;verts.append((x,r*math.cos(a),r*math.sin(a)))
        mesh('SlickTyre_'+name,verts,[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(profile)-1) for i in range(n)],rubber,spin)
        outer=side*(half+.001)
        # Dark covered wheel face has a metallic lock and fine radial cooling slots.
        rings=[(.055,outer+.004),(.08,outer),(.175,outer-.008),(.235,outer-.006),(.245,outer-.015)]
        verts=[]
        for r,x in rings:
            for j in range(n):a=j/n*math.tau;verts.append((x,r*math.cos(a),r*math.sin(a)))
        mesh('AeroWheelCover',verts,[(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i) for j in range(len(rings)-1) for i in range(n)],bodywork,spin)
        for j in range(16):
            a=j/16*math.tau;da=.018
            panel('WheelCoolingSlot',[(outer+.003,r*math.cos(t),r*math.sin(t)) for r,t in [(.17,a-da),(.226,a-da),(.226,a+da),(.17,a+da)]],black,.002,spin)
        ring('RimEdge',(outer,0,0),.242,.004,rim,spin)
        ring('WheelRedKeyline',(outer+.002,0,0),.078,.003,red,spin)
        ellipsoid('CenterLock',(outer+side*.009,0,0),(.012,.039,.039),rim,spin)
        ring('TyreSidewallBand',(outer,0,0),.302,.0025,gold,spin)
        for word,base in [('APEX',0),('SLICK  /  07',math.pi)]:
            for j,char in enumerate(word):
                if char==' ':continue
                a=base+(j-(len(word)-1)/2)*.12
                up=Vector(coord((0,math.cos(a),math.sin(a))));normal=Vector((side,0,0));right=up.cross(normal)
                text('TyreLetter',char,(outer+side*.002,.276*math.cos(a),.276*math.sin(a)),.031,gold,spin,rotation=Matrix((right,up,normal)).transposed().to_euler())
        # Sidewall datum remains visible for validating forward rolling.
        tube('TyreDatum',[(outer,.32,0),(outer,.341,0)],.004,white,spin)
        # Carbon wishbones and diagonal pull/push rods, flattened cross-section.
        for y,reach in [(.28,.27),(.48,.35)]:
            for dz in [-.29,.29]:
                p1=(side*.21,y,z+dz);p2=(side*.79,.37,z)
                tube('SuspensionWishbone',[p1,p2],.011,carbon)
        tube('PushRod',[(side*.19,.57,z-.12),(side*.78,.34,z)],.01,rim)
        cube('Upright',(.04,.17,.075),(side*.76,.365,z),carbon,bevel=.007)
        shell('BrakeDuct',[(z+.14,side*.69,.32,.39,.43,.052),(z-.08,side*.69,.32,.38,.42,.047)],carbon)
        # Modern over-wheel wake deflector attached to upright, not spinning tyre.
        panel('WheelWakeDeflector',[(side*.69,.45,z+.18),(side*.71,.66,z-.04),(side*.79,.73,z-.17),(side*.8,.7,z-.22),(side*.75,.6,z-.05),(side*.73,.43,z+.13)],carbon,.005)

frontAero=empty('FrontAero',body)
for o in list(collection.objects):
    if o.parent==body and any(tag in o.name for tag in ['FrontWing','FlapAdjuster']):o.parent=frontAero
# A dedicated helmet/cockpit closeup for inspecting hand anatomy.
# Small original identification, minimal silver markings with red accents.
text('NoseNumber','07',(0,.46,1.25),.115,white,rotation=(0,0,math.pi))
text('RearWingWordmark','A P E X',(0,.933,-2.5),.075,white,rotation=(0,0,math.pi))
root['design']='NIGHTFALL / SF-24-inspired proportions, original geometry and livery'
root['dimensions_note']='5.5 m long, 2.0 m wide, 1.1 m high; 3.53 m wheelbase; tyre radius 0.367 m'
root['animation_contract']='Body; Helmet; SteeringWheel; Hand_L/R; Wrist_L/R; UpperArm_L/R; Forearm_L/R; Finger_L/R_0..3; Thumb_L/R; Steer_FL/FR/RL/RR; Spin_FL/FR/RL/RR'

# Topology clean-up, per-corner smooth normals on aerodynamic surfaces.
import bmesh
for o in list(collection.objects):
    if o.type=='MESH':
        bm=bmesh.new();bm.from_mesh(o.data);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(o.data);bm.free()
        o.data.validate()

# Studio is saved in the editable source but excluded from the game export.
studio=bpy.data.collections.new('COL_Studio');scene.collection.children.link(studio)
scene.world=bpy.data.worlds.new('StudioWorld');scene.world.use_nodes=True
background=next(n for n in scene.world.node_tree.nodes if n.type=='BACKGROUND');background.inputs['Color'].default_value=(.115,.13,.15,1);background.inputs['Strength'].default_value=.45
scene.render.engine='CYCLES';scene.cycles.samples=32;scene.cycles.use_denoising=True
scene.render.resolution_x=1400;scene.render.resolution_y=900;scene.render.resolution_percentage=100
for name,location,power,size in [('Key',(-3,-3,6),1100,5),('Strip',(3,1,5),1500,4),('Rim',(-1,5,3),1600,4)]:
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='RECTANGLE';data.size=size;data.size_y=2
    o=bpy.data.objects.new(name,data);studio.objects.link(o);o.location=location;o.rotation_euler=(Vector((0,0,.4))-o.location).to_track_quat('-Z','Y').to_euler()
data=bpy.data.cameras.new('Camera');camera=bpy.data.objects.new('Camera',data);studio.objects.link(camera);scene.camera=camera;data.lens=55
def camera_at(pos,target=(0,0,.4),ortho=None):
    camera.location=pos;camera.rotation_euler=(Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler();camera.data.type='ORTHO' if ortho else 'PERSP'
    if ortho:camera.data.ortho_scale=ortho
camera_at((6,-8,3.6))
out=ROOT/'output';out.mkdir(exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in collection.objects:o.select_set(True)
bpy.context.view_layer.objects.active=root
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art/af07.blend'),compress=True)
bpy.ops.export_scene.gltf(filepath=str(out/'af07-source.glb'),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)

# Representative gray-model pass before final materials. Retain all three views.
grey=material('ReviewClay',(.37,.4,.43),0,.62)
layer=scene.view_layers[0];layer.material_override=grey
for name,pos,ortho in [('clay-side',(9,0,1),6.2),('clay-front',(0,-9,1),3.2),('clay-quarter',(6,-8,3.6),None)]:
    camera_at(pos,ortho=ortho);scene.render.filepath=str(out/f'{name}.png');bpy.ops.render.render(write_still=True)
layer.material_override=None
camera_at((6,-8,3.6));scene.render.filepath=str(out/'model-preview.png');bpy.ops.render.render(write_still=True)
camera_at((.75,-1.4,1.2),target=(0,-.05,.61));camera.data.lens=62;scene.render.filepath=str(out/'driver-closeup.png');bpy.ops.render.render(write_still=True)
camera.data.lens=55
camera_at((-6,7,3));scene.render.filepath=str(out/'model-rear.png');bpy.ops.render.render(write_still=True)
print('NIGHTFALL_EXPORT',json.dumps({'objects':len(collection.objects),'glb_bytes':(out/'af07-source.glb').stat().st_size}))
