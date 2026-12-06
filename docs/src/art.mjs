import { createRequire } from 'node:module';
const require = createRequire('D:/code/alphalabs terminal vps/alphalabs-terminal-vps/vps-scraper/package.json');
const puppeteer = require('puppeteer');
const here = 'D:/AppData/Temp/claude/46caf532659c2ee5/768bd58c-0ad9-4963-9033-bd4c17768458/scratchpad/detik/';
const b = await puppeteer.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const p = await b.newPage(); await p.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1.5 });
for (const v of process.argv.slice(2)) { await p.goto(`file:///${here}art.html?v=${v}`); await p.evaluate(() => document.fonts.ready); await p.screenshot({ path: `${here}${v}.png` }); }
await b.close();
