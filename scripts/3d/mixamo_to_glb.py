# 把 Mixamo 下载的 FBX（一个带模型的角色 + 一堆动作）合成一个 glb：一套骨架、一个网格、每个动作一段动画（名字 = 文件名）。
# 试验用（判断「真正的 3D 动作」放进游戏好不好看），产物放在 local-proto/，不进 git、不发布（Mixamo 的原始文件不能单独再分发）。
#
#   "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python scripts/3d/mixamo_to_glb.py -- <角色.fbx> <动作目录> <输出.glb>
import os
import sys

import bpy

args = sys.argv[sys.argv.index('--') + 1:]
CHAR, ANIM_DIR, OUT = args[0], args[1], args[2]

bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, use_anim=True)
    return [o for o in bpy.data.objects if o not in before]


base = import_fbx(CHAR)
arm = next(o for o in base if o.type == 'ARMATURE')
arm.name = 'rig'
if arm.animation_data and arm.animation_data.action:
    arm.animation_data.action = None

clips = []
for f in sorted(os.listdir(ANIM_DIR)):
    if not f.lower().endswith('.fbx') or os.path.abspath(os.path.join(ANIM_DIR, f)) == os.path.abspath(CHAR):
        continue
    objs = import_fbx(os.path.join(ANIM_DIR, f))
    a = next((o for o in objs if o.type == 'ARMATURE'), None)
    act = a.animation_data.action if a and a.animation_data else None
    if act:
        act.name = os.path.splitext(f)[0]
        act.use_fake_user = True
        clips.append((act, a.animation_data.action_slot if hasattr(a.animation_data, 'action_slot') else None))
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)

# 每个动作放进 NLA，导出器按轨道各导一段
arm.animation_data_create()
for act, slot in clips:
    tr = arm.animation_data.nla_tracks.new()
    tr.name = act.name
    st = tr.strips.new(act.name, int(act.frame_range[0]), act)
    if slot is not None and hasattr(st, 'action_slot'):
        st.action_slot = slot
    tr.mute = True

bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    o.select_set(True)
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_animations=True, export_animation_mode='NLA_TRACKS', export_skins=True,
    export_morph=False, export_cameras=False, export_lights=False,
)
print('clips', len(clips), [c[0].name for c in clips][:60])
