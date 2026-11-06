// 联机中继服务器：按房间号把两名玩家配对，原样转发消息。
// 用法：npm run relay  （默认端口 8787，可用环境变量 PORT 修改）
// 对战双方在游戏「联机」面板里填 ws://<这台机器的 IP>:8787 和同一个房间号。

import { WebSocketServer } from 'ws';

const port = Number(process.env.PORT || 8787);
const MAX_MESSAGE = 2 * 1024 * 1024; // 装备图片可能较大
const rooms = new Map(); // room -> WebSocket[]

const wss = new WebSocketServer({ port, maxPayload: MAX_MESSAGE });

const send = (ws, obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));

wss.on('connection', (ws, req) => {
  const room = new URL(req.url ?? '/', 'http://relay').searchParams.get('room')?.slice(0, 32);
  if (!room) {
    send(ws, { type: 'error', message: '缺少房间号' });
    return ws.close();
  }
  const members = rooms.get(room) ?? [];
  if (members.length >= 2) {
    send(ws, { type: 'error', message: '房间已满' });
    return ws.close();
  }
  members.push(ws);
  rooms.set(room, members);
  log(`join  room=${room} players=${members.length}`);

  if (members.length === 2) {
    send(members[0], { type: 'paired', role: 'host' });
    send(members[1], { type: 'paired', role: 'guest' });
  }

  ws.on('message', (data) => {
    const other = (rooms.get(room) ?? []).find((m) => m !== ws);
    if (other && other.readyState === other.OPEN) other.send(data.toString());
  });

  ws.on('close', () => {
    const left = (rooms.get(room) ?? []).filter((m) => m !== ws);
    for (const m of left) send(m, { type: 'peer-left' });
    if (left.length) rooms.set(room, left);
    else rooms.delete(room);
    log(`leave room=${room} players=${left.length}`);
  });
});

function log(msg) {
  console.log(`[relay ${new Date().toLocaleTimeString()}] ${msg}`);
}

console.log(`Bone Fighter 中继服务器已启动：ws://0.0.0.0:${port}`);
