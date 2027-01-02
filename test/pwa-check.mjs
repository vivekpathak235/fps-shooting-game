// Installable web app check: manifest parsed by Chrome, installability errors,
// icon bytes, service worker scope, and a frame to prove nothing extra is on
// screen. Runs against the built dist served over http on localhost.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const URL = process.env.URL || 'http://127.0.0.1:8099/';
const OUT = process.env.OUT || '/workspace/fps/test/hold-out';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const b = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'],
});
const p = await b.newPage();
const pageErrors = [];
p.on('pageerror', (e) => pageErrors.push(String(e.message)));
await p.setViewport({ width: 412, height: 869, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(URL, { waitUntil: 'networkidle2', timeout: 120000 });
await p.waitForFunction('window.__fps && window.__fps.ready', { timeout: 120000 });

const client = await p.createCDPSession();
await client.send('Page.enable');
const manifest = await client.send('Page.getAppManifest');
let installability = null;
try {
  installability = await client.send('Page.getInstallabilityErrors');
} catch (e) {
  installability = { error: String(e.message) };
}

const sw = await p.evaluate(async () => {
  if (!('serviceWorker' in navigator)) return { supported: false };
  const reg = await navigator.serviceWorker.getRegistration();
  const ready = await Promise.race([
    navigator.serviceWorker.ready.then((r) => r),
    new Promise((res) => setTimeout(() => res(null), 8000)),
  ]);
  return {
    supported: true,
    registered: !!reg,
    scope: reg ? reg.scope : null,
    scriptURL: reg ? (reg.active || reg.installing || reg.waiting || {}).scriptURL : null,
    activeState: reg && reg.active ? reg.active.state : null,
    ready: !!ready,
  };
});

const icons = await p.evaluate(async () => {
  const link = document.querySelector('link[rel="manifest"]');
  const href = link ? link.href : null;
  const res = href ? await fetch(href) : null;
  const data = res ? await res.json() : null;
  const out = [];
  for (const ic of (data && data.icons) || []) {
    const u = new URL(ic.src, href).href;
    const r = await fetch(u);
    const blob = await r.blob();
    out.push({ src: ic.src, url: u, status: r.status, type: r.headers.get('content-type'), bytes: blob.size, sizes: ic.sizes, purpose: ic.purpose });
  }
  return { manifestHref: href, manifestStatus: res ? res.status : null, manifestType: res ? res.headers.get('content-type') : null, manifest: data, icons: out };
});

const headTags = await p.evaluate(() => ({
  manifest: !!document.querySelector('link[rel="manifest"]'),
  appleTouch: (document.querySelector('link[rel="apple-touch-icon"]') || {}).href || null,
  themeColor: (document.querySelector('meta[name="theme-color"]') || {}).content || null,
  mobileWebApp: (document.querySelector('meta[name="mobile-web-app-capable"]') || {}).content || null,
  appleWebApp: (document.querySelector('meta[name="apple-mobile-web-app-capable"]') || {}).content || null,
  // nothing may appear about installing: no banner, no prompt, no added text
  bodyText: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 400),
  overlays: [...document.querySelectorAll('body > *')].map((e) => e.id || e.tagName).filter(Boolean),
}));

await p.screenshot({ path: OUT + '/pwa-page-412x869.png' });

console.log(JSON.stringify({
  manifestUrl: manifest.url,
  manifestErrors: manifest.errors,
  parsed: manifest.parsed ? {
    name: manifest.parsed.name, shortName: manifest.parsed.shortName,
    startUrl: manifest.parsed.startUrl, scope: manifest.parsed.scope,
    display: manifest.parsed.display, displayOverride: manifest.parsed.displayOverride,
    orientation: manifest.parsed.orientation, themeColor: manifest.parsed.themeColor,
    backgroundColor: manifest.parsed.backgroundColor, icons: (manifest.parsed.icons || []).length,
  } : null,
  installability,
  sw,
  icons,
  headTags,
  pageErrors,
}, null, 2));

await b.close();
