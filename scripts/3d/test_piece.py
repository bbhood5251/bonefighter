# 朝向测试件：验证 docs/fighter-3d-handoff.md 第 4.1 节的摆法和导出设置。
#   blender --background --python scripts/3d/test_piece.py -- <输出.glb>
# 沿 Blender +X 长 25 的长方体（原点在起点），末端朝 +Z（上）一个红色凸起，朝 -Y（镜头）的面上一个蓝色凸起。
# 导出后在 glTF 里应该是：长方体沿 +X、红色凸起朝 +Y、蓝色凸起朝 +Z。
import sys
import bpy

out = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgb):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*rgb, 1)
    return m


def box(name, lo, hi, m):
    xs, ys, zs = zip(lo, hi)
    v = [(x, y, z) for x in xs for y in ys for z in zs]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


obs = [
    box('bar', (0, -3, -3), (25, 3, 3), mat('grey', (0.6, 0.6, 0.6))),
    box('up', (21, -1.5, 3), (25, 1.5, 7), mat('red', (1, 0, 0))),
    box('cam', (8, -7, -1.5), (12, -3, 1.5), mat('blue', (0, 0, 1))),
]
for o in obs:
    o.select_set(True)
bpy.context.view_layer.objects.active = obs[0]
bpy.ops.object.join()
obs[0].name = 'test_piece'
bpy.ops.export_scene.gltf(
    filepath=out, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
    export_animations=False, export_skins=False, export_morph=False, export_cameras=False, export_lights=False,
)
