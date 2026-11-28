// Frame-accurate capture of a 5-beat story clip for "How a model reads".
// Usage: OUT=/tmp/out/ node loop/record-story.mjs   (loads the page from disk; no server needed)
// Needs puppeteer-core (path below) and Google Chrome; no ffmpeg: frames are re-encoded to MP4 by Chrome's MediaRecorder.
// Each frame's state (text typed so far, merge step) is a pure function of t,
// so the clip is deterministic; frames are then re-encoded to MP4 in Chrome via MediaRecorder.
import { createRequire } from 'module';
import fs from 'fs';
const puppeteer = createRequire('/Users/joezgao/Developer/micrograd-3d/package.json')('puppeteer-core');
const DIR = process.env.OUT || new URL('.', import.meta.url).pathname; // where story.mp4 and beat frames are written
// Narrow column (box edge ~40 video px past the last tile) so the right-aligned hover readout lands above the ë, scaled up to fill 1920.
const COL = +(process.env.COL || 330), FPS = 30, DPR = 1920 / (COL + 20);
const CLIP = { x: 22, w: COL + 20, h: Math.round((COL + 20) * 9 / 16) }; // CSS px, 16:9; vertically centred on the "Your text" label → token box block
const TOKH = +(process.env.TOKH || 76), TOKP = +(process.env.TOKP || 5); // token box: exactly two rows of tiles
const G1 = 32 / DPR, G2 = 56 / DPR; // the two gap sizes, CSS px
const ONLY = process.argv[2]; // optional: comma list of seconds to dump as stills

// The box never empties (an empty #tokens box is taller, which would jump the layout at the loop seam).
const A = 'O', B = ' Romeo,', C = ' Romeo,', D = ' where art thou, Zoë?';
const ease = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
const typed = (s, t0, t1, t) => s.slice(0, Math.round(s.length * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)))));
const lerp = (a, b, t0, t1, t) => Math.round(a + (b - a) * ease((t - t0) / (t1 - t0)));
// Beats: letters (0-2.8) / second Romeo typed while 0->550: Rome|o (2.8-6.4) / 550->2000: Romeo whole (6.4-9.6) /
// "where art thou, Zoe?" all whole but Zoe (9.6-12.8) / pointer finds the e: "not in the training text" (12.8-18.2) / reset.
function state(t) {
  let text = A + typed(B, 1.0, 2.0, t), step = 0;
  if (t >= 2.8) { text += typed(C, 2.8, 3.6, t); step = lerp(0, 550, 2.8, 5.2, t); }
  if (t >= 6.4) step = lerp(550, 2000, 6.4, 8.6, t);
  if (t >= 9.6) text += typed(D, 9.6, 11.6, t);
  const ptr = t >= 12.8 && t < 18.2 ? ease((t - 12.8) / 0.8) : -1;
  if (t >= 18.2) { text = A; step = 0; } // snap: the reset frame already equals the loop's first frame
  return { text, step, hover: t >= 13.6 && t < 18.2, ptr };
}
const DUR = 20.0;

const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--use-angle=metal'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: DPR });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.evaluateOnNewDocument(() => {
  window.__vt = 0; window.__anims = [];
  const orig = Element.prototype.animate;
  Element.prototype.animate = function (k, o) { const a = orig.call(this, k, o); a.pause(); a.currentTime = 0; window.__anims.push({ a, s: window.__vt }); return a; };
  window.__tick = vt => { window.__anims = window.__anims.filter(x => { const t = (vt - x.s) * 1000, d = x.a.effect.getTiming().duration; if (t >= d) { x.a.cancel(); return false; } x.a.currentTime = t; return true; }); };
});
// Serve the repo from disk under an http origin (file:// blocks the crossorigin font preload, so Inter would not load).
const ROOT = new URL('..', import.meta.url).pathname, TYPES = { html: 'text/html', woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg' };
await p.setRequestInterception(true);
p.on('request', r => { const u = new URL(r.url()); if (u.host !== 'piece.local') return r.continue();
  try { r.respond({ status: 200, contentType: TYPES[u.pathname.split('.').pop()] || 'application/octet-stream', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(ROOT + decodeURIComponent(u.pathname.slice(1))) }); }
  catch { r.respond({ status: 404, body: '' }); } });
await p.goto('http://piece.local/how-a-model-reads.html', { waitUntil: 'networkidle0' });
if (!(await p.evaluate(() => document.fonts.check('16px Inter')))) throw new Error('Inter did not load');
await p.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}' +
  // capture-only framing: both boxes cut to the one line they ever hold (fixed heights, so the loop never jumps);
  // hidden: the scrubber (the tokens label already says "after N merges"), the preset chips, the stats row (its amber numeral out-pulled the ë),
  // and the hover hint until the payoff, so the readout appears in an empty slot.
  // v15 layout (video px at DPR ~5.49): two gap sizes only, G1 = 32 inside the token group, G2 = 56 between the text box and that group;
  // the page's own scrubber sits above the box (label -> track -> tiles), so the slot under the box holds only the ë readout.
  `#tokens,#tokens:empty{min-height:0!important;height:${TOKH}px!important;padding:${TOKP}px 10px!important;overflow:hidden!important}.presets,.readout,.scrub{display:none!important}` +
  `.grid{grid-template-columns:${COL}px 320px!important}#input{height:32px!important;min-height:0!important;padding:3px 16px!important}` +
  `.tokens-head{margin-top:${G2}px!important;margin-bottom:0!important;line-height:12px!important}.tokens-head .label{line-height:12px!important}#step{display:block;height:18px!important;margin:${G1}px 0 ${G1}px!important}` +
  `#info{visibility:hidden;margin-top:${G1}px!important;min-height:0!important;line-height:14px!important;height:14px}#info.__show{visibility:visible}` });
// capture-only: the scrubber moves up between the label and the box; in a two-row column the readout would wrap onto its own line above the box, far from the ë on row 2; move it just under the box.
await p.evaluate(() => { document.querySelector('#tokens').after(document.querySelector('#info')); document.querySelector('.tokens-head').after(document.querySelector('#step')); });
await p.evaluate(() => { const i = document.querySelector('#input'); i.value = 'O Romeo, Romeo, where art thou, Zoë?'; i.dispatchEvent(new Event('input', { bubbles: true })); });
const top = await p.evaluate(h => { const y = e => document.querySelector(e).getBoundingClientRect();
  const a = y('#input').top + scrollY, z = y('#info').bottom + scrollY; return Math.round((a + z) / 2 - h / 2); }, CLIP.h);
await p.evaluate(y => { document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, y); }, top);
if (ONLY) console.log('layout (video px):', JSON.stringify(await p.evaluate((top, D) => Object.fromEntries(['#input', '#tokens-label', '#step', '#tokens', '#info'].map(e => { const r = document.querySelector(e).getBoundingClientRect(); return [e, [Math.round((r.top + scrollY - top) * D), Math.round((r.bottom + scrollY - top) * D)]]; })), top, DPR)));
const apply = (s, vt) => p.evaluate(({ text, step, vt }) => {
  window.__vt = vt;
  const i = document.querySelector('#input'); if (i.value !== text) { i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); }
  const r = document.querySelector('#step'); if (+r.value !== step) { r.value = step; r.dispatchEvent(new Event('input', { bubbles: true })); }
  window.__tick(vt);
}, { ...s, vt });
let hovering = false;
const drawPtr = (f, vt) => p.evaluate((f) => {
  let c = document.getElementById('__ptr');
  if (!c) { c = document.createElement('div'); c.id = '__ptr'; c.style.cssText = 'position:fixed;left:0;top:0;width:18px;height:26px;pointer-events:none;z-index:99;display:none;transform-origin:0 0';
    c.innerHTML = '<svg width="18" height="26" viewBox="0 0 18 26"><path d="M1 1 L1 20 L6 15.5 L9.5 23.5 L12.6 22.2 L9.2 14.4 L16 14.4 Z" fill="#fff" stroke="#000" stroke-width="1.3" stroke-linejoin="round"/></svg>'; document.body.append(c); }
  if (f < 0) { c.style.display = 'none'; return; }
  const e = [...document.querySelectorAll('#tokens .tk')].find(x => x.textContent.includes('ë')); const r = e.getBoundingClientRect();
  const x1 = r.right - 5, y1 = r.bottom - 5, x0 = x1 + 150, y0 = y1 + 150; // tip inside the tile's lower-right corner, body off the glyph
  c.style.display = 'block'; c.style.transform = `translate(${x0 + (x1 - x0) * f}px, ${y0 + (y1 - y0) * f}px) scale(.7)`; // .7: the whole arrow stays inside the token box
}, f);
const shoot = async (t, path) => { const st = state(t); await apply(st, t); await drawPtr(st.ptr, t);
  if (st.hover !== hovering) { hovering = st.hover; await p.evaluate(h => document.querySelector('#info').classList.toggle('__show', h), hovering);
    if (hovering) { const c = await p.evaluate(() => { const e = [...document.querySelectorAll('#tokens .tk')].find(x => x.textContent.includes('ë')); const r = e.getBoundingClientRect(); return [r.right - 5, r.bottom - 5]; }); await p.mouse.move(c[0], c[1]); }
    else await p.mouse.move(1400, 10);
  } await p.evaluate(() => new Promise(r => requestAnimationFrame(() => r()))); return p.screenshot({ path, type: 'jpeg', quality: 88, clip: { x: CLIP.x, y: top, width: CLIP.w, height: CLIP.h } }); };

if (ONLY) {
  for (const s of ONLY.split(',')) await shoot(+s, `${DIR}still-${s}.jpg`);
} else {
  const frames = [];
  for (let f = 0; f < Math.round(DUR * FPS); f++) frames.push(Buffer.from(await shoot(f / FPS)).toString('base64'));
  // Encode: draw frames onto a canvas in real time and record it.
  const e = await b.newPage();
  await e.goto('about:blank');
  const W = Math.round(CLIP.w * DPR / 2) * 2, H = Math.round(CLIP.h * DPR / 2) * 2;
  await e.evaluate(() => { window.__blobs = []; });
  for (let i = 0; i < frames.length; i += 40) await e.evaluate(batch => { for (const f of batch) window.__blobs.push(new Blob([Uint8Array.from(atob(f), ch => ch.charCodeAt(0))], { type: 'image/jpeg' })); }, frames.slice(i, i + 40));
  const mp4 = await e.evaluate(async (n, W, H, FPS) => {
    const frames = { length: n };
    const c = document.createElement('canvas'); c.width = W; c.height = H; document.body.append(c);
    const g = c.getContext('2d');
    const dec = i => createImageBitmap(window.__blobs[i]);
    const ahead = new Map(); const want = i => { for (let k = i; k < Math.min(frames.length, i + 20); k++) if (!ahead.has(k)) ahead.set(k, dec(k)); };
    want(0); g.drawImage(await ahead.get(0), 0, 0, W, H);
    const rec = new MediaRecorder(c.captureStream(FPS), { mimeType: 'video/mp4;codecs=avc1.42E01E', videoBitsPerSecond: 2_000_000 });
    const chunks = []; rec.ondataavailable = ev => chunks.push(ev.data);
    rec.start();
    const t0 = performance.now();
    for (let i = 0; i < frames.length; i++) {
      want(i);
      const bmp = await ahead.get(i); ahead.delete(i);
      const due = t0 + i * 1000 / FPS; const wait = due - performance.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      g.drawImage(bmp, 0, 0, W, H); bmp.close();
    }
    await new Promise(r => setTimeout(r, 1000 / FPS));
    const done = new Promise(r => rec.onstop = r); rec.stop(); await done;
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, frames.length, W, H, FPS);
  fs.writeFileSync(DIR + 'story.mp4', Buffer.from(mp4, 'base64'));
  // poster/frames for review at the beat moments
  for (const s of [2.4, 5.8, 8.8, 12.2, 15.5, 19.0]) fs.writeFileSync(`${DIR}beat-${s}.jpg`, Buffer.from(frames[Math.round(s * FPS)], 'base64'));
}
console.log('errs', errs);
await b.close();
