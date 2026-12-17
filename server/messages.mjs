// 服务器错误信息的英文版。代码里照旧抛中文，回给客户端前按请求头 x-bf-lang 换成英文；
// 新加了错误信息就在这里加一条，没对上的原样回中文。

/** [匹配中文的正则, 英文（可以用 $1 $2 … 引用括号里的部分）] */
const EN = [
  [/^尝试次数太多，请过几分钟再试$/, 'Too many attempts. Please try again in a few minutes.'],
  [/^数据太大$/, 'Request too large.'],
  [/^请求格式不对$/, 'Malformed request.'],
  [/^请先登录$/, 'Please log in first.'],
  [/^用户名为 2–16 个字（字母、数字、汉字或下划线）$/, 'Usernames are 2–16 characters (letters, digits, CJK characters or underscores).'],
  [/^密码至少 6 位$/, 'Password must be at least 6 characters.'],
  [/^这个用户名已经有人用了$/, 'That username is already taken.'],
  [/^用户名或密码不对$/, 'Wrong username or password.'],
  [/^数据格式不对$/, 'Invalid data format.'],
  [/^存档太大（自定义装备的图片太多或太大）$/, 'Save data too large (too many or too large custom gear images).'],
  [/^存档在别的设备上更新过$/, 'Your save was updated on another device.'],
  [/^不支持的分享类型$/, 'Unsupported share type.'],
  [/^分享内容为空$/, 'Nothing to share.'],
  [/^分享内容太大$/, 'Shared content is too large.'],
  [/^最多保留 (\d+) 个分享，先删掉一些旧的$/, 'You can keep at most $1 shares. Delete some old ones first.'],
  [/^找不到这个分享码$/, 'Share code not found.'],
  [/^只能删除自己的分享$/, 'You can only delete your own shares.'],
  [/^没有这个接口$/, 'Unknown endpoint.'],
  [/^服务器出错了$/, 'Server error.'],
  [/^侧面图要是 PNG 或 WebP 图片$/, 'The side view must be a PNG or WebP image.'],
  [/^45 度图要是 PNG 或 WebP 图片$/, 'The 45° view must be a PNG or WebP image.'],
  [/^图片太大（(\d+) KB），每张最多 (\d+) KB：把倍数调低一点$/, 'Image too large ($1 KB); max $2 KB each. Lower the scale.'],
  [/^图片读不出尺寸，文件可能坏了$/, "Couldn't read the image size; the file may be corrupt."],
  [/^图片最长边不能超过 (\d+) 像素$/, "The image's longest side can't exceed $1 px."],
  [/^图片是 (\d+)×(\d+)，和画布 (\d+)×(\d+) 的比例不一样$/, "The image is $1×$2, which doesn't match the canvas aspect ratio $3×$4."],
  [/^素材名要是小写字母开头，只含小写字母、数字、下划线，2~40 个字符$/, 'Asset names must start with a lowercase letter and contain only lowercase letters, digits and underscores (2–40 characters).'],
  [/^「(.+)」是 (.+) 的素材，换一个名字$/, '"$1" belongs to $2. Pick another name.'],
  [/^「(.+)」是内置装备的图的名字，同名素材会替换掉原图，只有管理员能传。换一个名字就能传$/, '"$1" is the name of a built-in gear image; an asset with that name would replace it, so only admins can upload it. Pick another name.'],
  [/^每个账户最多 (\d+) 份素材$/, 'Each account can have at most $1 assets.'],
  [/^部位不对，只能是 (.+)$/, 'Invalid slot; must be one of $1.'],
  [/^画布大小要是 \[宽, 高\]，4~400 游戏像素$/, 'Canvas size must be [width, height], 4–400 game pixels.'],
  [/^挂点要是 \[x, y\]$/, 'Pivot must be [x, y].'],
  [/^喷口要是 \[\[x, y\], \.\.\.\]，最多 4 个$/, 'Thrusters must be [[x, y], ...], at most 4.'],
  [/^缺侧面图$/, 'Side view image is missing.'],
  [/^原来的图是 (\d+)×(\d+)，和新的画布 (\d+)×(\d+) 比例不一样：改了画布要重新传图$/, 'The existing image is $1×$2, which doesn\'t match the new canvas $3×$4. Re-upload the image after changing the canvas.'],
  [/^侧面图 (\d+)×(\d+) 和 45 度图 (\d+)×(\d+) 不一样大$/, 'The side view ($1×$2) and the 45° view ($3×$4) differ in size.'],
  [/^没有这个素材$/, 'Asset not found.'],
  [/^只能删除自己的素材$/, 'You can only delete your own assets.'],
  [/^只有管理员能改内置招式、技能和对手设置$/, 'Only admins can change built-in moves, skills and opponent settings.'],
  [/^招式 \/ 规则 \/ 套装 id 不对$/, 'Invalid move / rule / kit id.'],
  [/^修改内容格式不对$/, 'Invalid change format.'],
  [/^修改内容太大$/, 'Change is too large.'],
  [/^改过的条目太多了，先还原一些$/, 'Too many changed entries. Restore some first.'],
];

/** 按请求的语言给出错误信息 */
export function localizeError(req, message) {
  if (req?.headers?.['x-bf-lang'] !== 'en') return message;
  for (const [re, en] of EN) if (re.test(message)) return message.replace(re, en);
  return message;
}
