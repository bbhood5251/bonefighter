import { MOOD_NAMES, SLOT_NAMES } from '../../scripts/gear-pack-spec.mjs';
import { GEAR_SLOTS } from '../equipment/assets';
import { EQUIP_SLOTS, MOODS } from '../equipment/types';
import { isEn } from '../i18n/lang';

// 素材工作台里显示的插槽 / 部位 / 表情名：中文用原来的表（gearSlots.json、gear-pack-spec.mjs），英文另配。

const BONE_EN: Record<string, { name: string; note: string }> = {
  head: { name: 'Head', note: 'Draw upright, face to the right. The skull is a circle centered at (25, 26) with a radius of about 15; the pivot is the neck joint under the back of the head' },
  torso: { name: 'Torso', note: 'Draw upright, chest to the right. Shoulder line at y≈10, waist on the pivot row, the hem below that' },
  pelvis: { name: 'Hips', note: 'Draw sideways, front to the right. Covers the waistband of the body (34×18); hems / belts go here' },
  back: { name: 'Back', note: 'Pivot at the top right (against the back of the neck); capes / backpacks hang down to the lower left. Drawn behind the whole fighter' },
  upper_arm_R: { name: 'Upper arm', note: 'Draw sideways: shoulder on the left, elbow on the right' },
  forearm_R: { name: 'Forearm', note: 'Draw sideways: elbow on the left, wrist on the right' },
  hand_R: { name: 'Hand', note: 'Draw sideways: wrist on the left, knuckles on the right' },
  thigh_R: { name: 'Thigh', note: 'Draw sideways: hip on the left, knee on the right' },
  shin_R: { name: 'Shin', note: 'Draw sideways: knee on the left, ankle on the right' },
  foot_R: { name: 'Foot', note: 'Ankle at the top left, toe to the right, sole in the bottom 4 pixels' },
  weapon: { name: 'Weapon', note: 'A weapon held in the hand (the image a move brings out). Draw upright, grip at the pivot on top, blade pointing down. If the size is wrong, set size and pivot in asset.json' },
};

/** 骨骼插槽的名字（gearSlots.json 的 key） */
export function boneName(bone: string): string {
  return (isEn ? BONE_EN[bone]?.name : GEAR_SLOTS[bone]?.name) ?? GEAR_SLOTS[bone]?.name ?? bone;
}

/** 骨骼插槽怎么画的说明 */
export function boneNote(bone: string): string {
  return (isEn ? BONE_EN[bone]?.note : undefined) ?? GEAR_SLOTS[bone]?.note ?? '';
}

/** 装备部位名（方案包里的 slot） */
export function slotName(slot: string): string {
  const zh = (SLOT_NAMES as Record<string, string>)[slot];
  return isEn ? (EQUIP_SLOTS.find((s) => s.id === slot)?.name ?? zh ?? slot) : zh;
}

/** 表情名 */
export function moodName(mood: string): string {
  const zh = (MOOD_NAMES as Record<string, string>)[mood];
  return isEn ? (MOODS.find((m) => m.id === mood)?.name ?? zh ?? mood) : zh;
}
