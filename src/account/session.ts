// 当前登录的账户（存在浏览器里），以及「存档类数据」按账户分开存放的键名。
//
// 登录后，自定义装备 / 自定义招式 / 配装 / 站姿 存在 bf.u.<用户名>.* 下，并同步到服务器；
// 没登录（游客）时用原来的 bf.* 键，只存在这台设备上。

export interface Session {
  name: string;
  token: string;
  /** 服务器说这个账户是管理员（只决定显示不显示管理员功能，权限在服务器上检查） */
  admin?: boolean;
}

const SESSION_KEY = 'bf.session';

/** 跟着账户走、要同步到服务器的数据 */
export const DATA_KEYS = ['bf.customItems', 'bf.customMoves', 'bf.loadouts', 'bf.stances', 'bf.tower', 'bf.quick', 'bf.victory', 'bf.bodies', 'bf.colors', 'bf.skillprefs', 'bf.inventory'] as const;
export type DataKey = (typeof DATA_KEYS)[number];

export function getSession(): Session | null {
  try {
    const v = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
    return v && typeof v.name === 'string' && typeof v.token === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function setSession(s: Session | null): void {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

/** 服务器回报的管理员身份和本机记的不一样时更新（管理员名单改了不用重新登录） */
export function noteAdmin(user: string, admin: boolean | undefined): void {
  const s = getSession();
  if (!s || s.name !== user || !!s.admin === !!admin) return;
  setSession({ ...s, admin: !!admin });
}

/** 某个账户（null = 游客）的存档键 */
export function keyFor(user: string | null, base: DataKey | 'bf.sync'): string {
  return user ? `bf.u.${user.toLowerCase()}.${base.slice(3)}` : base;
}

/** 当前账户的存档键 */
export function dataKey(base: DataKey): string {
  return keyFor(getSession()?.name ?? null, base);
}

export const DATA_CHANGED = 'bf-data-changed';

/** 存档被本页改动了：通知同步模块上传 */
export function noteLocalChange(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DATA_CHANGED));
}
