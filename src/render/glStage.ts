// 3D 舞台：用一小段着色器（WebGL2）实时算出来的立体场景，画到一张离屏的图上，再贴进对战画面当背景。
// 镜头和对战的镜头对得上：对战平面（Z = 0）上的每个点，3D 里投出来的位置和 2D 镜头算的一模一样，
// 所以角色脚下的地面线不会飘，镜头左右移、拉近的时候，远处的柱子 / 山 / 栏杆按真实的透视错开。
// 纯表现；没有 WebGL2 的设备返回 null，由调用的一方退回手绘的舞台。

export type GlKind = 'grid' | 'hall' | 'orbit';

export interface GlView {
  /** 镜头中心在舞台上的 x、缩放、往上抬了多少（和 Renderer 的镜头一样） */
  x: number;
  z: number;
  lift: number;
  /** 地面线在画面上的 y */
  ground: number;
}

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

/** 公共部分：从像素还原出一条视线，交给各个场景的 scene() 上色 */
const HEAD = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uView;
uniform float uMargin;
uniform float uTime;
uniform vec3 uCam;
uniform float uGround;
out vec4 outColor;
const float EYE = 170.0;
const float DIST = 900.0;

float hash1(float n) { return fract(sin(n) * 43758.5453123); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}
/** 星空：按视线方向分格子，每格里最多一颗，会眨 */
float stars(vec3 rd, float scale) {
  vec2 sp = rd.xy / (abs(rd.z) + 0.35) * scale;
  vec2 id = floor(sp);
  vec2 f = fract(sp) - 0.5;
  float h = hash2(id);
  vec2 off = (vec2(hash2(id + 3.1), hash2(id + 7.7)) - 0.5) * 0.7;
  float d = length(f - off);
  float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
  return step(0.86, h) * smoothstep(0.09, 0.0, d) * tw;
}

vec3 scene(vec3 ro, vec3 rd);

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = vec2(mix(-uMargin, uView.x + uMargin, uv.x), mix(uView.y + uMargin, -uMargin, uv.y));
  float wx = uCam.x + (p.x - uView.x * 0.5) / uCam.y;
  float wy = uCam.z - (p.y - uGround) / uCam.y;
  vec3 ro = vec3(uCam.x, EYE, -DIST / uCam.y);
  vec3 rd = normalize(vec3(wx, wy, 0.0) - ro);
  vec3 col = scene(ro, rd);
  // 一点颗粒，免得大片渐变出色带
  col += (hash2(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.012;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

/** 合成波：条纹落日、线框远山、一直铺到地平线的发光网格 */
const GRID = `
float ridge(float x) {
  return (noise(vec2(x * 0.0016, 3.0)) * 0.65 + noise(vec2(x * 0.0052, 9.0)) * 0.3 + noise(vec2(x * 0.017, 1.0)) * 0.08);
}
vec3 scene(vec3 ro, vec3 rd) {
  float h = rd.y;
  vec3 col = mix(vec3(0.99, 0.36, 0.52), vec3(0.36, 0.08, 0.46), smoothstep(-0.02, 0.22, h));
  col = mix(col, vec3(0.05, 0.02, 0.16), smoothstep(0.16, 0.62, h));
  col += vec3(0.9, 0.95, 1.0) * stars(rd, 26.0) * smoothstep(0.12, 0.4, h);
  // 落日：挂在无穷远，下半截被横条切开，横条慢慢往下滑
  vec2 sd = vec2(0.10, 0.215);
  vec2 q = rd.xy / rd.z - sd;
  float d = length(q);
  float R = 0.21;
  float band = step(0.5 + 0.38 * smoothstep(0.1, -1.0, q.y / R), fract(q.y / R * 5.5 + uTime * 0.12));
  float cut = q.y < 0.12 * R ? band : 1.0;
  vec3 sunCol = mix(vec3(1.0, 0.22, 0.55), vec3(1.0, 0.92, 0.35), smoothstep(-R, R, q.y));
  col = mix(col, sunCol, smoothstep(R, R - 0.004, d) * cut);
  col += vec3(1.0, 0.35, 0.5) * 0.28 * exp(-d * 4.5);
  // 远山：两排线框山，近的一排更暗；真的在远处，镜头移动时错开得慢
  for (int i = 0; i < 2; i++) {
    float Z = i == 0 ? 9000.0 : 5200.0;
    float t = (Z - ro.z) / rd.z;
    vec3 m = ro + rd * t;
    float x = m.x + float(i) * 2400.0;
    float top = ridge(x) * (i == 0 ? 2100.0 : 1250.0) - (i == 0 ? 80.0 : 180.0);
    if (m.y < top && m.y > -50.0) {
      vec3 base = i == 0 ? vec3(0.30, 0.07, 0.38) : vec3(0.10, 0.03, 0.20);
      float wire = smoothstep(0.92, 1.0, 1.0 - abs(fract(x / 260.0) - 0.5) * 2.0) + smoothstep(0.9, 1.0, 1.0 - abs(fract((top - m.y) / 150.0) - 0.5) * 2.0);
      float edge = smoothstep(26.0, 0.0, top - m.y);
      col = base + vec3(1.0, 0.25, 0.75) * (wire * 0.22 + edge * 0.9) * (i == 0 ? 0.6 : 1.0);
    }
  }
  // 地面：发光的网格，越远越淡，沿着纵深有一道光波往前滚
  if (rd.y < 0.0) {
    float t = -ro.y / rd.y;
    vec3 g = ro + rd * t;
    vec2 c = g.xz / 130.0;
    vec2 w = fwidth(c);
    vec2 a = abs(fract(c - 0.5) - 0.5);
    vec2 line = smoothstep(w * 1.6, vec2(0.0), a) / (1.0 + w * 4.0);
    vec2 soft = smoothstep(vec2(0.13), vec2(0.0), a) * 0.22 / (1.0 + w * 14.0);
    float l = max(line.x, line.y) + max(soft.x, soft.y);
    float fog = exp(-t * 0.00021);
    float wave = 0.72 + 0.28 * sin(g.z * 0.0042 - uTime * 2.2);
    vec3 fl = mix(vec3(0.07, 0.02, 0.14), vec3(0.02, 0.01, 0.07), smoothstep(-900.0, 900.0, g.z));
    // 落日在地上的一条反光
    float refl = exp(-abs(rd.x / rd.z - sd.x) * 9.0) * smoothstep(1400.0, 9000.0, t) * 0.55;
    fl += vec3(1.0, 0.4, 0.45) * refl;
    fl += mix(vec3(0.15, 0.95, 1.0), vec3(1.0, 0.2, 0.85), smoothstep(200.0, 5200.0, g.z)) * l * wave * 1.2;
    vec3 hz = vec3(0.99, 0.36, 0.6);
    col = mix(hz, fl, fog);
  }
  return col;
}`;

/** 立柱大殿：两排石柱、火盆、月光透窗、能照出倒影的石砖地（光线步进） */
const HALL = `
const float SPAN = 560.0;
float sdBox(vec3 p, vec3 b) { vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float pillar(vec3 p, float r) {
  float d = length(p.xz) - r - 2.5 * cos(atan(p.z, p.x) * 12.0);
  d = min(d, sdBox(p - vec3(0.0, 22.0, 0.0), vec3(r + 22.0, 22.0, r + 22.0)));
  d = min(d, sdBox(p - vec3(0.0, 660.0, 0.0), vec3(r + 26.0, 30.0, r + 26.0)));
  return d;
}
float map(vec3 p) {
  vec3 a = p; a.x = mod(a.x + SPAN * 0.5, SPAN) - SPAN * 0.5; a.z -= 330.0;
  vec3 b = p; b.x = mod(b.x, SPAN) - SPAN * 0.5; b.z -= 980.0;
  float d = min(pillar(a, 56.0), pillar(b, 56.0));
  // 火盆：前排每根柱子前面一个
  vec3 t = a; t.z += 120.0;
  d = min(d, max(length(t - vec3(0.0, 150.0, 0.0)) - 34.0, t.y - 152.0));
  d = min(d, length(t.xz) - 6.0 + step(128.0, t.y) * 99.0);
  d = min(d, 720.0 - p.y);
  // 后墙，上面开着高窗
  vec3 wq = p; wq.x = mod(wq.x + SPAN * 0.5, SPAN) - SPAN * 0.5;
  float wall = 1650.0 - p.z;
  float win = max(abs(wq.x) - 95.0, abs(wq.y - 330.0) - 230.0);
  win = min(win, length(vec2(wq.x, wq.y - 560.0)) - 95.0);
  d = min(d, max(wall, -win));
  return d;
}
vec3 normal(vec3 p) {
  vec2 e = vec2(1.5, 0.0);
  return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
}
float flick(float id) { return 0.78 + 0.14 * sin(uTime * 9.0 + id * 5.0) + 0.08 * sin(uTime * 23.0 + id * 11.0); }
/** 火盆照到这个点的光（只算最近的那个） */
vec3 torch(vec3 p, vec3 n) {
  float id = floor((p.x + SPAN * 0.5) / SPAN);
  vec3 lp = vec3(id * SPAN, 190.0, 210.0);
  vec3 l = lp - p;
  float d2 = dot(l, l);
  return vec3(1.0, 0.52, 0.2) * max(dot(n, normalize(l)), 0.0) * flick(id) * 95000.0 / (d2 + 9000.0);
}
vec3 moon(vec3 rd) {
  vec3 c = mix(vec3(0.10, 0.16, 0.34), vec3(0.03, 0.04, 0.12), smoothstep(-0.1, 0.5, rd.y));
  c += vec3(0.9, 0.95, 1.0) * stars(rd, 30.0) * 0.8;
  vec2 q = rd.xy / rd.z - vec2(-0.05, 0.26);
  c += vec3(0.85, 0.92, 1.0) * (smoothstep(0.075, 0.07, length(q)) + 0.35 * exp(-length(q) * 7.0));
  return c * 1.7;
}
vec3 shade(vec3 p, vec3 rd, float t) {
  if (p.z > 1640.0 && map(p) > 2.0) return moon(rd);
  vec3 n = normal(p);
  vec3 base = vec3(0.34, 0.31, 0.36) * (0.8 + 0.4 * fbm(p.xy * 0.02 + p.z * 0.013));
  vec3 ml = normalize(vec3(-0.25, 0.55, -0.8));
  vec3 c = base * (vec3(0.10, 0.14, 0.26) + vec3(0.30, 0.40, 0.70) * max(dot(n, ml), 0.0) * 0.35 + torch(p, n));
  return mix(vec3(0.05, 0.07, 0.15), c, exp(-t * 0.00035));
}
float march(vec3 ro, vec3 rd, float tmax, int steps) {
  float t = 0.0;
  for (int i = 0; i < 72; i++) {
    if (i >= steps) break;
    float d = map(ro + rd * t);
    if (d < 0.6) return t;
    t += d * 0.9;
    if (t > tmax) break;
  }
  return -1.0;
}
/** 追一条光线。hit：打到柱子 / 墙的距离（没打到是 -1）；floorT：落在地砖上的距离（没落在地上是 -1） */
vec3 trace(vec3 ro, vec3 rd, int steps, out float hit, out float floorT) {
  float tf = rd.y < 0.0 ? -ro.y / rd.y : 1e9;
  float t = march(ro, rd, min(tf, 5200.0), steps);
  hit = t;
  floorT = -1.0;
  if (t > 0.0) return shade(ro + rd * t, rd, t);
  if (tf < 1e8) {
    floorT = tf;
    vec3 p = ro + rd * tf;
    vec2 c = p.xz / 140.0;
    vec2 id = floor(c);
    vec2 f = abs(fract(c) - 0.5);
    float seam = smoothstep(0.5, 0.5 - fwidth(c.x) * 1.5 - 0.012, max(f.x, f.y));
    vec3 base = mix(vec3(0.20, 0.18, 0.22), vec3(0.11, 0.10, 0.14), mod(id.x + id.y, 2.0));
    base *= 0.82 + 0.3 * fbm(p.xz * 0.03) + 0.06 * hash2(id);
    vec3 n = vec3(0.0, 1.0, 0.0);
    // 月光从窗子斜着打在地上：一格一格的亮斑
    float wx = mod(p.x + (1650.0 - p.z) * 0.18 + SPAN * 0.5, SPAN) - SPAN * 0.5;
    float pool = smoothstep(130.0, 60.0, abs(wx)) * smoothstep(250.0, 700.0, p.z) * smoothstep(1650.0, 1100.0, p.z);
    vec3 fc = base * (vec3(0.10, 0.14, 0.26) + vec3(0.35, 0.5, 0.95) * pool * 0.9 + torch(p, n)) * (0.25 + 0.75 * seam);
    return mix(vec3(0.05, 0.07, 0.15), fc, exp(-tf * 0.00035));
  }
  return moon(rd);
}
vec3 scene(vec3 ro, vec3 rd) {
  float hit, tf, h2, f2;
  vec3 col = trace(ro, rd, 72, hit, tf);
  // 地砖磨得发亮：再追一条反射的光线
  if (tf > 0.0) {
    vec3 p = ro + rd * tf;
    vec3 r = reflect(rd, normalize(vec3((noise(p.xz * 0.05) - 0.5) * 0.05, 1.0, (noise(p.zx * 0.05 + 9.0) - 0.5) * 0.05)));
    float fres = 0.10 + 0.55 * pow(1.0 - max(-rd.y, 0.0), 4.0);
    col += trace(p + vec3(0.0, 1.0, 0.0), r, 30, h2, f2) * fres * exp(-tf * 0.0003);
  }
  // 火盆的火苗和光晕（被前面的柱子挡住的不画）
  float seen = hit > 0.0 ? hit : (tf > 0.0 ? tf : 1e9);
  float id = floor((ro.x + rd.x * (210.0 - ro.z) / rd.z + SPAN * 0.5) / SPAN);
  for (int i = -1; i <= 1; i++) {
    float k = id + float(i);
    vec3 fp = vec3(k * SPAN, 172.0, 210.0);
    float tt = dot(fp - ro, rd);
    vec3 dv = ro + rd * tt - fp;
    dv.y *= 0.55;
    float dist = length(dv);
    float occ = seen < tt - 60.0 ? 0.0 : 1.0;
    col += vec3(1.0, 0.5, 0.16) * flick(k) * occ * (900.0 / (dist * dist + 500.0) + 0.5 * exp(-dist * 0.012));
  }
  return col * 1.08;
}`;

/** 轨道平台：金属甲板、跑马灯、栏杆外面是一颗转着云的行星和星云 */
const ORBIT = `
const float EDGE = 620.0;
vec3 space(vec3 ro, vec3 rd) {
  vec3 col = vec3(0.012, 0.014, 0.035);
  vec2 sp = rd.xy / (rd.z + 0.4);
  float neb = fbm(sp * 2.2 + vec2(uTime * 0.004, 0.0));
  float neb2 = fbm(sp * 4.5 + 31.0);
  col += vec3(0.32, 0.10, 0.50) * pow(neb, 2.6) * 1.5;
  col += vec3(0.05, 0.32, 0.50) * pow(neb2, 3.0) * 1.1;
  col += vec3(1.0) * (stars(rd, 34.0) + stars(rd.yxz + 0.3, 61.0) * 0.6);
  // 远处的恒星
  vec2 sq = rd.xy / rd.z - vec2(-0.42, 0.36);
  col += vec3(1.0, 0.9, 0.75) * (smoothstep(0.022, 0.016, length(sq)) + 0.03 / (length(sq) + 0.02) * 0.35 + 0.02 / (abs(sq.y) * 40.0 + 0.1) * exp(-abs(sq.x) * 5.0));
  // 行星：很远很大，只露出上面一段弧
  vec3 pc = vec3(ro.x * 0.985 + 500.0, -20500.0, 15000.0);
  float pr = 21500.0;
  vec3 oc = ro - pc;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - pr * pr;
  float disc = b * b - c;
  if (disc > 0.0) {
    float t = -b - sqrt(disc);
    if (t > 0.0) {
      vec3 n = normalize(ro + rd * t - pc);
      vec3 l = normalize(vec3(-0.55, 0.5, -0.45));
      // 看到的是球顶上的一小块，直接拿 xz 当贴图坐标（慢慢转）
      float lon = n.x * 34.0 + uTime * 0.01;
      float lat = n.z * 34.0;
      float land = fbm(vec2(lon, lat) * 1.3);
      float cloud = fbm(vec2(lon * 2.1 - uTime * 0.016, lat * 2.6) + 5.0);
      vec3 surf = mix(vec3(0.03, 0.14, 0.34), vec3(0.14, 0.34, 0.26), smoothstep(0.48, 0.62, land));
      surf = mix(surf, vec3(0.5, 0.42, 0.3), smoothstep(0.66, 0.8, land));
      surf = mix(surf, vec3(0.95), smoothstep(0.5, 0.78, cloud) * 0.85);
      float dif = max(dot(n, l), 0.0);
      vec3 night = vec3(1.0, 0.75, 0.4) * step(0.82, hash2(floor(vec2(lon, lat) * 26.0))) * smoothstep(0.52, 0.6, land) * smoothstep(0.12, 0.0, dif) * 0.9;
      float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
      col = surf * (0.03 + dif * 1.05) + night + vec3(0.25, 0.6, 1.0) * rim * (0.25 + dif);
    }
  }
  // 大气层的一圈光
  float near = length(cross(oc, rd)) - pr;
  if (b < 0.0) col += vec3(0.2, 0.55, 1.0) * exp(-max(near, 0.0) / 240.0) * 0.55 * step(0.0, near + 1.0);
  return col;
}
vec3 scene(vec3 ro, vec3 rd) {
  vec3 col = space(ro, rd);
  vec3 l = normalize(vec3(-0.55, 0.5, -0.45));
  // 栏杆（在甲板的边上）：立柱、两道横杆、一层有点反光的玻璃
  float tr = (EDGE - ro.z) / rd.z;
  vec3 r = ro + rd * tr;
  if (r.y > 0.0 && r.y < 128.0) {
    float px = abs(mod(r.x, 280.0) - 140.0);
    col = mix(col, vec3(0.35, 0.55, 0.75), 0.07);
    float bar = max(smoothstep(7.0, 5.0, abs(r.y - 122.0)), smoothstep(4.0, 2.5, abs(r.y - 62.0)));
    float post = smoothstep(9.0, 7.0, px);
    vec3 metal = vec3(0.16, 0.18, 0.23) + vec3(0.25, 0.3, 0.4) * smoothstep(3.0, 0.0, abs(px - 3.0)) * post;
    col = mix(col, metal + vec3(0.2, 0.25, 0.32) * smoothstep(2.0, 0.0, abs(r.y - 124.0)), max(bar, post));
    // 柱顶的小灯
    col += vec3(0.2, 0.9, 1.0) * exp(-length(vec2(px, r.y - 128.0)) * 0.12) * (0.6 + 0.4 * sin(uTime * 2.0 + floor(r.x / 280.0)));
  }
  if (rd.y < 0.0) {
    float t = -ro.y / rd.y;
    vec3 p = ro + rd * t;
    if (p.z < EDGE) {
      vec2 c = p.xz / vec2(260.0, 130.0);
      vec2 id = floor(c);
      vec2 f = abs(fract(c) - 0.5);
      vec2 w = fwidth(c);
      float seam = 1.0 - smoothstep(0.5 - w.x * 1.5 - 0.012, 0.5, f.x) * 0.75;
      seam *= 1.0 - smoothstep(0.5 - w.y * 1.5 - 0.02, 0.5, f.y) * 0.75;
      vec3 plate = vec3(0.13, 0.15, 0.19) * (0.8 + 0.25 * hash2(id) + 0.22 * fbm(p.xz * vec2(0.01, 0.12)));
      // 警示条纹：甲板边上一条
      float lane = smoothstep(26.0, 22.0, abs(p.z - (EDGE - 60.0)));
      plate = mix(plate, mix(vec3(0.75, 0.6, 0.1), vec3(0.06), step(0.5, fract((p.x + p.z) / 60.0))), lane * 0.75);
      vec3 col2 = plate * seam * (0.35 + 0.9 * max(l.y, 0.0));
      // 反光：把天映在甲板上
      vec3 rr = reflect(rd, normalize(vec3((noise(p.xz * 0.03) - 0.5) * 0.06, 1.0, 0.0)));
      float fres = 0.06 + 0.6 * pow(1.0 - max(-rd.y, 0.0), 5.0);
      col2 += space(p, rr) * fres;
      // 跑马灯：沿着甲板边缘一串灯，一颗一颗追着亮
      float ex = p.x / 70.0;
      float chase = smoothstep(0.75, 1.0, fract(ex * 0.125 - uTime * 0.6));
      float dot_ = smoothstep(0.3, 0.1, length(vec2(fract(ex) - 0.5, (p.z - (EDGE - 14.0)) / 70.0)));
      col2 += vec3(0.2, 0.9, 1.0) * dot_ * (0.25 + 1.6 * chase);
      col2 += vec3(0.1, 0.5, 0.7) * chase * exp(-abs(p.z - (EDGE - 14.0)) * 0.02) * 0.12;
      // 地上嵌的两条灯带
      float strip = smoothstep(5.0, 2.0, abs(abs(p.z - 150.0) - 230.0));
      col2 += vec3(1.0, 0.45, 0.15) * strip * (0.5 + 0.3 * sin(p.x * 0.02 - uTime * 3.0)) / (1.0 + w.y * 30.0);
      col = mix(vec3(0.03, 0.05, 0.1), col2, exp(-t * 0.00012));
    }
  }
  return col;
}`;

const SOURCES: Record<GlKind, string> = { grid: GRID, hall: HALL, orbit: ORBIT };
/** 每个场景按画面的几成分辨率算（光线步进的那个贵，算小一点再放大） */
const QUALITY: Record<GlKind, number> = { grid: 1, hall: 0.62, orbit: 1 };

interface Prog {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  u: Record<string, WebGLUniformLocation | null>;
}

const progs = new Map<GlKind, Prog | null>();

function build(kind: GlKind, w: number, h: number): Prog | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * QUALITY[kind]);
  canvas.height = Math.round(h * QUALITY[kind]);
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const compile = (type: number, src: string): WebGLShader | null => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn(`[stage] ${kind}:`, gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, HEAD + SOURCES[kind]);
  const p = gl.createProgram();
  if (!vs || !fs || !p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.bindAttribLocation(p, 0, 'a');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.warn(`[stage] ${kind}:`, gl.getProgramInfoLog(p));
    return null;
  }
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u: Prog['u'] = {};
  for (const n of ['uRes', 'uView', 'uMargin', 'uTime', 'uCam', 'uGround']) u[n] = gl.getUniformLocation(p, n);
  return { canvas, gl, u };
}

/**
 * 画一帧 3D 舞台，返回画好的那张图（盖住整个画面，四周各多出 margin）。
 * 画不了（没有 WebGL2、着色器编不过、显卡上下文丢了）返回 null
 */
export function renderGlStage(kind: GlKind, viewW: number, viewH: number, margin: number, view: GlView, now: number): HTMLCanvasElement | null {
  let p = progs.get(kind);
  if (p === undefined) {
    try {
      p = build(kind, viewW + margin * 2, viewH + margin * 2);
    } catch {
      p = null;
    }
    progs.set(kind, p);
  }
  if (!p || p.gl.isContextLost()) return null;
  const { gl, u, canvas } = p;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform2f(u.uRes, canvas.width, canvas.height);
  gl.uniform2f(u.uView, viewW, viewH);
  gl.uniform1f(u.uMargin, margin);
  gl.uniform1f(u.uTime, (now / 1000) % 3600);
  gl.uniform3f(u.uCam, view.x, view.z, view.lift);
  gl.uniform1f(u.uGround, view.ground);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas;
}
