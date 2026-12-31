// CrazyGames SDK v3 wiring.
//
// The staging build for the CrazyGames portal is the same game with this module
// switched on. It does three things the portal requires and nothing else:
// loads and initialises their SDK, reports the loading and gameplay events they
// ask for, and obeys their muteAudio setting over the in-game toggle.
//
// Event names follow the v3 docs (loadingStart / loadingStop / gameplayStart /
// gameplayStop). The v2 names sdkGameLoadingStart / sdkGameLoadingStop are gone
// in v3, so anything still calling them would silently do nothing.

export const CG = (() => {
  try {
    if (new URLSearchParams(location.search).has('cg')) return true;
    return import.meta.env.VITE_CG === '1';
  } catch (_) {
    return false;
  }
})();

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('failed to load ' + src));
    document.head.appendChild(s);
  });
}

// Returns a controller with the calls the game makes, plus the event log so a
// run can be inspected instead of guessed at.
export async function initCrazyGames({ onMute } = {}) {
  const log = [];
  const push = (m) => {
    log.push(m);
    console.log('[crazygames]', m);
  };
  try {
    if (!window.CrazyGames) {
      await loadScript(SDK_URL);
      push('sdkScript:loaded');
    }
    const SDK = window.CrazyGames && window.CrazyGames.SDK;
    if (!SDK) throw new Error('SDK missing after script load');
    push('sdkInit:start');
    await SDK.init();
    push('sdkInit:done');
    const apply = (s) => {
      const m = !!(s && s.muteAudio);
      push('settings:muteAudio=' + m);
      if (onMute) onMute(m);
    };
    apply(SDK.game.settings);
    if (SDK.game.addSettingsChangeListener) SDK.game.addSettingsChangeListener(apply);
    SDK.game.loadingStart();
    push('loadingStart');
    return {
      log,
      loadingStop() { try { SDK.game.loadingStop(); push('loadingStop'); } catch (e) { push('loadingStop:failed'); } },
      gameplayStart() { try { SDK.game.gameplayStart(); push('gameplayStart'); } catch (e) { push('gameplayStart:failed'); } },
      gameplayStop() { try { SDK.game.gameplayStop(); push('gameplayStop'); } catch (e) { push('gameplayStop:failed'); } },
    };
  } catch (e) {
    push('error:' + (e && e.message ? e.message : String(e)));
    return {
      log,
      loadingStop() {}, gameplayStart() {}, gameplayStop() {},
    };
  }
}
