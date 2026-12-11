# Security / 安全

The game server (`server/`) handles accounts, shared content, uploaded art and an LLM request proxy. If you find a security problem in it, or in how the client handles imported data (share codes, gear packs, script skills), please **report it privately** through GitHub: [Report a vulnerability](https://github.com/bbhood5251/bonefighter/security/advisories/new). Do not open a public issue.

Please include what is affected, how to reproduce it, and what an attacker could do. You will get a reply as soon as possible, and a fix will be credited to you unless you prefer otherwise.

游戏服务器（`server/`）负责账户、分享、上传的素材和大模型接口转发。发现它或者客户端处理导入数据（分享码、装备方案包、脚本技能）的安全问题，请通过 GitHub [私下报告](https://github.com/bbhood5251/bonefighter/security/advisories/new)，不要公开发 issue。写清楚影响什么、怎么复现、攻击者能做到什么。

## Supported versions / 支持的版本

Only the latest `main` is supported. 只维护最新的 `main`。

## Running your own server / 自己部署服务器

- Admins are set only through the `ADMINS` environment variable (or `admins` in `deploy.config.json`); there is no built-in admin account.
  管理员只能用环境变量 `ADMINS`（或 `deploy.config.json` 的 `admins`）指定，没有内置管理员。
- Keep `deploy.config.json` and the data file (`server/data/db.json` or `shared/db.json`) out of version control; both are already in `.gitignore`.
  `deploy.config.json` 和数据文件不要提交，已在 `.gitignore` 里。
- The LLM proxy only forwards to hosts in its allowlist (`LLM_HOSTS`). Keep that list short.
  大模型转发只转到名单里的主机（`LLM_HOSTS`），名单尽量短。
