// One real call for the page and the film: coach online, Migs joins, talk TALK s, Migs's browser dies.
// Saves make-link.png, coach.png (mid call) and a 2 fps capture of the coach page with a timeline.
import { createRequire } from 'node:module'; import fs from 'node:fs';
const require = createRequire('D:/code/alphalabs terminal vps/alphalabs-terminal-vps/vps-scraper/package.json');
const puppeteer = require('puppeteer');
const here = 'D:/AppData/Temp/claude/46caf532659c2ee5/768bd58c-0ad9-4963-9033-bd4c17768458/scratchpad/detik/';
const BASE = 'http://localhost:8790', TALK = +(process.argv[2] || 95), SHOT_AT = 64;
const cap = here + 'cap/'; fs.rmSync(cap, { recursive: true, force: true }); fs.mkdirSync(cap);
const opts = (cam) => ({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${here}${cam}.y4m`] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bc = await puppeteer.launch(opts('raka')), bs = await puppeteer.launch(opts('migs'));
const coach = await bc.newPage(); await coach.setViewport({ width: 1100, height: 1000, deviceScaleFactor: 2 });
// 1. the coach makes a link
await coach.goto(BASE + '/'); await wait(800);
await (await coach.$('main')).screenshot({ path: here + 'make-link.png' });
await coach.click('#go'); await coach.waitForSelector('#made:not([hidden])');
const clink = await coach.$eval('#clink', (a) => a.href), slink = await coach.$eval('#slink', (e) => e.textContent);
const id = new URL(slink).searchParams.get('id'); console.log('call', id);
await coach.goto(clink); await coach.waitForSelector('#go'); await wait(1200); await coach.click('#go'); await wait(3000);
// capture loop for the film
const t0 = Date.now(), tl = { id, frames: [], ev: {} }; let n = 0, capOn = true;
(async () => { while (capOn) { const t = Date.now() - t0, f = `f${String(n++).padStart(4, '0')}.jpg`;
  await coach.screenshot({ path: cap + f, type: 'jpeg', quality: 92 }); tl.frames.push({ t, f }); await wait(Math.max(0, 500 - (Date.now() - t0 - t))); } })();
await wait(2000);
const student = await bs.newPage(); await student.setViewport({ width: 1100, height: 1000, deviceScaleFactor: 1 });
await student.goto(slink); await student.waitForSelector('#go'); await wait(1200);
tl.ev.join = Date.now() - t0; await student.click('#go');
for (let k = 0; k < 60; k++) { const s = await fetch(`${BASE}/api/calls/${id}`).then((r) => r.json()); if (s.state === 'live') { tl.ev.live = Date.now() - t0; break; } await wait(250); }
console.log('live after', ((tl.ev.live - tl.ev.join) / 1000).toFixed(1), 's');
await wait(SHOT_AT * 1000); await (await coach.$('main')).screenshot({ path: here + 'coach.png' }); console.log('coach.png at', SHOT_AT, 's');
await student.screenshot({ path: here + 'student.png', fullPage: true });
await wait((TALK - SHOT_AT) * 1000);
tl.ev.drop = Date.now() - t0; await bs.close(); console.log('Migs dropped');
let s; for (let k = 0; k < 60; k++) { s = await fetch(`${BASE}/api/calls/${id}`).then((r) => r.json()); if (s.state === 'ended') break; await wait(250); }
tl.ev.ended = s.endedAt - t0; await wait(14000); capOn = false; await wait(800);
s = await fetch(`${BASE}/api/calls/${id}`).then((r) => r.json()); tl.call = s; tl.t0 = t0;
fs.writeFileSync(here + 'timeline.json', JSON.stringify(tl, null, 1));
const ok = s.windows.filter((w) => w.status === 'Success'), ms = ok.map((w) => w.ms).sort((a, b) => a - b);
console.log(JSON.stringify({ talked: s.talkedSeconds, paidS: s.paidSeconds, windows: s.windows.length, ok: ok.length, medianMs: ms[ms.length >> 1], maxMs: ms.at(-1),
  endedAfterDrop: ((tl.ev.ended - tl.ev.drop) / 1000).toFixed(1), lastPayBeforeDrop: ((tl.t0 + tl.ev.drop - s.windows.at(-1).at) / 1000).toFixed(1), frames: tl.frames.length }));
await coach.screenshot({ path: here + 'coach_end.png', fullPage: true }); await bc.close();
