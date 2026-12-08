import { getSession } from './session';

// 管理员名单不在仓库里：服务器启动时从环境变量 ADMINS（发布时来自 deploy.config.json 的 admins）读。
// 登录和每次打开页面拉存档时，服务器告诉客户端这个账户是不是管理员（存在登录信息里），
// 客户端只用它决定显示不显示管理员功能；真正的权限在服务器上按登录令牌检查。

/** 当前登录的账户是不是管理员 */
export function isAdmin(): boolean {
  return getSession()?.admin === true;
}
