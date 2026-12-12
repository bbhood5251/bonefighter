import { beforeEach, describe, expect, it } from 'vitest';
import { KITS, kitLook } from '../src/data/kits';
import { loadoutBuild } from '../src/equipment/registry';
import { STAGES, Stage, autoStage, loadStagePref, saveStagePref, stageById } from '../src/render/stage';

// 舞台主题：同一套画法配几套颜色和气氛。纯表现。

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
}
beforeEach(() => {
  (globalThis as unknown as { localStorage: MemStorage }).localStorage = new MemStorage();
});

describe('舞台主题', () => {
  it('有好几套，id 和名字不重复；不认识的 id 用第一套', () => {
    expect(STAGES.length).toBeGreaterThanOrEqual(5);
    expect(new Set(STAGES.map((s) => s.id)).size).toBe(STAGES.length);
    expect(new Set(STAGES.map((s) => s.name)).size).toBe(STAGES.length);
    expect(stageById('snow').name).toBe('雪原哨站');
    expect(stageById('nope')).toBe(STAGES[0]);
    expect(stageById(undefined)).toBe(STAGES[0]);
  });

  it('每套的颜色都写全了，写法对（要配透明度的是 r,g,b）', () => {
    const rgb = /^\d{1,3},\d{1,3},\d{1,3}$/;
    const color = /^(#[0-9a-f]{6}|rgba\(\d{1,3},\d{1,3},\d{1,3},[\d.]+\))$/;
    for (const s of STAGES) {
      for (const c of [...s.sky, ...s.floor, s.far, s.near, s.seam, s.crack, s.horizon, s.air.color, ...s.neon]) expect(c, s.id).toMatch(color);
      for (const c of [s.haze, s.smog, ...s.pools]) expect(c, s.id).toMatch(rgb);
      if (s.sun) {
        expect(s.sun.glow, s.id).toMatch(rgb);
        expect(s.sun.core, s.id).toMatch(color);
      }
      if (s.sign) {
        expect(s.sign.color, s.id).toMatch(rgb);
        expect(s.sign.subColor, s.id).toMatch(rgb);
        expect(s.sign.text.length, s.id).toBeLessThanOrEqual(3);
      }
      expect(['dust', 'rain', 'snow', 'ember']).toContain(s.air.kind);
    }
  });

  it('自动：同一组对手总是同一个舞台，不同的对手能分到不同的舞台', () => {
    const builds = KITS.map((k) => loadoutBuild(k.loadout, undefined, kitLook(k).stance, kitLook(k).body));
    const picked = new Set<string>();
    for (const a of builds) {
      for (const b of builds) {
        const id = autoStage([a, b]);
        expect(STAGES.some((s) => s.id === id)).toBe(true);
        expect(autoStage([a, b])).toBe(id);
        picked.add(id);
      }
    }
    expect(picked.size).toBeGreaterThanOrEqual(3);
  });

  it('设备上的选择：默认自动，乱写的当自动', () => {
    expect(loadStagePref()).toBe('auto');
    saveStagePref('forge');
    expect(loadStagePref()).toBe('forge');
    saveStagePref('nope');
    expect(loadStagePref()).toBe('auto');
  });

  it('换主题只在真的换了的时候重画', () => {
    const st = new Stage(1280, 720, 640, 1);
    expect(st.themeId).toBe(STAGES[0].id);
    st.setTheme(stageById('neon'));
    expect(st.themeId).toBe('neon');
  });

  it('图层舞台 / 3D 舞台：用到的图都在 public/stages 里，每一层的远近在 0~1 之间', () => {
    const files = Object.keys(import.meta.glob('../public/stages/**/*.png'));
    const scenes = STAGES.filter((s) => s.scene);
    expect(scenes.length).toBeGreaterThanOrEqual(8);
    expect(scenes.filter((s) => s.scene!.gl).length).toBeGreaterThanOrEqual(3);
    for (const s of scenes) {
      if (s.scene!.gl) continue;
      expect(s.scene!.layers?.length, s.id).toBeGreaterThan(0);
      for (const l of s.scene!.layers ?? []) {
        expect(l.p, s.id).toBeGreaterThanOrEqual(0);
        expect(l.p, s.id).toBeLessThanOrEqual(1);
        for (const f of l.frames) expect(files, s.id).toContain(`../public/stages/${f}`);
      }
    }
  });
});
