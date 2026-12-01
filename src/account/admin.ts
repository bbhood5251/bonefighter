import ADMINS from '../data/admins.json';
import { getSession } from './session';

// 管理员名单只有一处：src/data/admins.json（服务器启动时也读它，见 server/server.mjs）。
// 客户端只用它决定显示不显示管理员功能；真正的权限在服务器上检查（登录令牌对应的账户名）。

const SET = new Set((ADMINS as string[]).map((n) => n.toLowerCase()));

export function isAdminName(name: string | null | undefined): boolean {
  return !!name && SET.has(name.toLowerCase());
}

/** 当前登录的账户是不是管理员 */
export function isAdmin(): boolean {
  return isAdminName(getSession()?.name);
}
