import { boot } from '../account/boot';

boot(async () => {
  await import('../editor/moveEditor');
  (await import('../editor/scriptPanel')).mountScriptPanel();
});
