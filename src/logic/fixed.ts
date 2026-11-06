// 逻辑层只使用整数：位置/速度以「子像素」为单位，1 像素 = SUB。
// 禁止在逻辑层出现浮点运算结果，这是以后做回滚联机的前提。
export const SUB = 100;
export const FPS = 60;
