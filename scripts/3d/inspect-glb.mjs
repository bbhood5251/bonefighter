// 查一个 .glb：每个节点的变换、每个图元（按材质）的包围盒、三角面数。验证朝向和比例用，不依赖任何库。
//   node scripts/3d/inspect-glb.mjs public/equipment3d/xxx.glb
import { readFileSync } from 'node:fs';

const buf = readFileSync(process.argv[2]);
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const bin = buf.subarray(20 + jsonLen + 8);
const r = (n) => Math.round(n * 100) / 100;
let total = 0;
for (const node of gltf.nodes ?? []) {
  const t = [node.translation, node.rotation, node.scale].map((v) => (v ? v.map(r).join(',') : '-')).join(' | ');
  console.log(`node ${node.name}  T|R|S: ${t}`);
  if (node.mesh === undefined) continue;
  for (const p of gltf.meshes[node.mesh].primitives) {
    const a = gltf.accessors[p.attributes.POSITION];
    const tris = (p.indices !== undefined ? gltf.accessors[p.indices].count : a.count) / 3;
    total += tris;
    console.log(`  ${gltf.materials?.[p.material]?.name ?? '(none)'}: min ${a.min.map(r)} max ${a.max.map(r)} tris ${tris}`);
  }
}
console.log('triangles', total, 'bytes', buf.length, 'bin', bin.length);
