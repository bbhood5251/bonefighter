// 联机中继：按房间号把两名玩家配对，原样转发消息。
// 由 server/server.mjs 挂在同一个端口上（npm run server）；也可以单独运行：node server/relay.mjs
// 对战双方在游戏「联机」面板里填 ws://<这台机器的 IP>:8787 和同一个房间号。

import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';

export const MAX_MESSAGE = 2 * 1024 * 1024; // 装备图片可能较大

const send = (ws, obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));

/** 给一个 WebSocketServer 装上房间配对与转发 */
export function attachRelay(wss, log = defaultLog) {
  const rooms = new Map(); // room -> WebSocket[]

  wss.on('connection', (ws, req) => {
    const room = new URL(req.url ?? '/', 'http://relay').searchParams.get('room')?.slice(0, 32);
    if (!room) {
      send(ws, { type: 'error', code: 'no_room', message: '缺少房间号' });
      return ws.close();
    }
    const members = rooms.get(room) ?? [];
    if (members.length >= 2) {
      send(ws, { type: 'error', code: 'room_full', message: '房间已满' });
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
}

function defaultLog(msg) {
  console.log(`[relay ${new Date().toLocaleTimeString()}] ${msg}`);
}

// 单独运行
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8787);
  attachRelay(new WebSocketServer({ port, maxPayload: MAX_MESSAGE }));
  console.log(`Bone Fighter 中继服务器已启动：ws://0.0.0.0:${port}`);
}
