import { createRequire } from 'node:module';
const require = createRequire('D:/code/alphalabs terminal vps/alphalabs-terminal-vps/vps-scraper/package.json');
const puppeteer = require('puppeteer');
const here = 'D:/AppData/Temp/claude/46caf532659c2ee5/768bd58c-0ad9-4963-9033-bd4c17768458/scratchpad/detik/';
const b = await puppeteer.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const p = await b.newPage(); await p.setViewport({ width: 640, height: 480 });
for (const [f, q] of [['raka', 'i=R&n=Raka, camera off&bg=%23182531&fg=%23137a4d'], ['migs', 'i=M&n=Migs, camera off&bg=%23261d31&fg=%236d4bc2']]) {
  await p.goto('file:///' + here + 'tile.html?' + q); await p.screenshot({ path: here + f + '.png' });
}
await b.close();
