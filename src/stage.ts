// The one switch for the staging site (docs/STAGE.md). True on stage.wedgie.dev and on the staging project's own
// vercel.app name, and on this computer with ?stage or `VITE_STAGE=1 npm run dev`. False on wedgie.dev, always:
// the answer comes from the site's name (and a flag only the staging project's build sets), never from storage.
// Something new that isn't ready for wedgie.dev goes behind isStage(). The server's side: STAGE in api/_shop.ts.
export const LIVE = "https://wedgie.dev";
export const STAGE_NAME = "stage.wedgie.dev";

const LOCAL = /^(localhost|127\.0\.0\.1)$/;
export function stageHost(host: string, search = ""): boolean {
  if (host === "wedgie.dev" || host === "www.wedgie.dev" || host === "emu.wedgie.dev") return false;
  if (host === STAGE_NAME || /^wedgie-stage[.-].*vercel\.app$/.test(host) || host === "stage.localhost") return true;
  return LOCAL.test(host) && /[?&]stage\b/.test(search);
}
export function isStage(): boolean {
  if (typeof location === "undefined") return false;
  const flag = (import.meta as any).env?.VITE_STAGE === "1" && !/^((www|emu)\.)?wedgie\.dev$/.test(location.hostname);
  return flag || stageHost(location.hostname, location.search);
}
