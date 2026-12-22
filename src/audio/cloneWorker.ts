import { cloneShout, type CloneJob } from './clone';
import { SHOUT_IDS } from './voice';

// 在后台线程里把 12 声都变好，一声一声发回去：对局里换装备要重做，不能卡画面。

self.onmessage = (e: MessageEvent<CloneJob>) => {
  for (const id of SHOUT_IDS) {
    const pcm = cloneShout(e.data, id);
    (self as unknown as Worker).postMessage({ id, pcm }, [pcm.buffer]);
  }
  (self as unknown as Worker).postMessage({ done: true });
};
