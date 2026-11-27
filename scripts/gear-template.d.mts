export interface TemplateSlot {
  name: string;
  canvas: [number, number];
  pivot: [number, number];
  rotation: number;
  note: string;
}

export function templateSvg(bone: string, slot: TemplateSlot, res?: number, size?: readonly [number, number], pivot?: readonly [number, number]): string;
