// Sesh: pay your coach by the second over Fiber.
// One call = one coach link. While the student's browser says the call is connected it sends a beat every 2 s.
// Every 10 s the server prepays the next 10 s window: a keysend from the payer node to the coach node,
// with the call id and window number in a custom record. No beat for 5 s and the paying stops.
//   node server.mjs            (needs both fnn nodes, see README)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = +(process.env.PORT || 8790);
const PAYER = process.env.PAYER_RPC || 'http://127.0.0.1:8227';   // hosts the students' balances (custodial, said on the page)
const COACH = process.env.COACH_RPC || 'http://127.0.0.1:8237';   // the coach's own node
const VIA = process.env.ROUTE_VIA || '';   // pubkey of a public node every payment is routed through (empty = let Fiber pick)
const WINDOW_MS = 10_000, BEAT_GRACE_MS = 5_000, CKB = 1e8;
const MAX_LIVE_CALLS = +(process.env.MAX_LIVE_CALLS || 4);
const MAX_CALL_CKB = +(process.env.MAX_CALL_CKB || 100);
const MAX_CALL_WINDOWS = +(process.env.MAX_CALL_WINDOWS || 180);
const TURN_HOST = process.env.TURN_HOST || '', TURN_SECRET = process.env.TURN_SECRET || '';   // coturn with use-auth-secret (empty = direct calls only)
const DB = path.join(here, 'data', 'calls.json');
fs.mkdirSync(path.dirname(DB), { recursive: true });
const calls = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : {};
const save = () => fs.writeFileSync(DB, JSON.stringify(calls, null, 1));

async function rpc(url, method, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params: params === undefined ? [] : [params] }), signal: AbortSignal.timeout(30_000) });
  const j = await r.json(); if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`); return j.result;
}
let coachPub = null;
const coachPubkey = async () => coachPub ??= (await rpc(COACH, 'node_info')).pubkey;

// shannons per 10 s window for a price in CKB per minute
const perWindow = (pricePerMin) => Math.round(pricePerMin * CKB * WINDOW_MS / 60_000);

async function payWindow(c) {
  const i = c.windows.length, w = { i, at: Date.now(), status: 'Sending', ms: null, hash: null, fee: null };
  c.windows.push(w); save();
  try {
    const rec = { '0x1': '0x' + Buffer.from(`sesh/${c.id}/w${i}`).toString('hex') };
    const amount = '0x' + perWindow(c.price).toString(16);
    let p;
    if (VIA) {   // force the route through a public node, so the payment really crosses the network
      const router = (await rpc(PAYER, 'build_router', { amount, hops_info: [{ pubkey: VIA }, { pubkey: await coachPubkey() }] })).router_hops;
      p = await rpc(PAYER, 'send_payment_with_router', { router, keysend: true, custom_records: rec });
    } else p = await rpc(PAYER, 'send_payment', { target_pubkey: await coachPubkey(), amount, keysend: true, custom_records: rec });
    w.via = VIA || null;
    w.hash = p.payment_hash;
    for (let k = 0; !['Success', 'Failed'].includes(p.status) && k < 600; k++) {
      await new Promise((r) => setTimeout(r, 50)); p = await rpc(PAYER, 'get_payment', { payment_hash: w.hash });
    }
    w.status = p.status; w.ms = Date.now() - w.at; w.fee = p.fee ? parseInt(p.fee, 16) : 0;
    if (p.status !== 'Success') end(c, 'payment failed: ' + (p.failed_error || p.status));
  } catch (e) { w.status = 'Failed'; w.ms = Date.now() - w.at; end(c, 'payment failed: ' + e.message.slice(0, 120)); }
  save();
}

function end(c, reason) {
  if (c.state === 'ended') return;
  c.state = 'ended'; c.endedAt = Date.now(); c.endedReason = reason; save();
}

// the meter: one tick every 250 ms for all live calls
setInterval(() => {
  const now = Date.now();
  for (const c of Object.values(calls)) {
    if (c.state !== 'live') continue;
    if (now - c.lastBeat > BEAT_GRACE_MS) { end(c, 'connection lost'); continue; }
    const paidCkb = c.windows.filter((w) => w.status === 'Success').length * perWindow(c.price) / CKB;
    if (c.windows.length >= MAX_CALL_WINDOWS || paidCkb >= MAX_CALL_CKB) {
      end(c, 'testnet demo cap reached');
      continue;
    }
    if (now >= c.nextWindowAt) { c.nextWindowAt += WINDOW_MS; payWindow(c); }
  }
}, 250);

const pub = (c) => {
  const ok = c.windows.filter((w) => w.status === 'Success');
  const talked = c.firstBeat ? ((c.state === 'ended' ? Math.min(c.lastBeat, c.endedAt) : Date.now()) - c.firstBeat) / 1000 : 0;
  return { id: c.id, coach: c.coach, price: c.price, state: c.state, createdAt: c.createdAt, startedAt: c.firstBeat, endedAt: c.endedAt,
    endedReason: c.endedReason, windows: c.windows, perWindowCkb: perWindow(c.price) / CKB,
    paidCkb: ok.length * perWindow(c.price) / CKB, paidSeconds: ok.length * WINDOW_MS / 1000, talkedSeconds: Math.max(0, talked) };
};

// How the two browsers find each other. When a direct connection is not possible (mobile data, strict routers)
// the call goes through our relay, with a password made for this call that stops working after 4 hours.
const ice = (c) => {
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (TURN_HOST && TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + 4 * 3600}:${c.id}`;
    const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');
    iceServers.push({ urls: [`turn:${TURN_HOST}?transport=udp`, `turn:${TURN_HOST}?transport=tcp`], username, credential });
  }
  return { iceServers };
};

const ledger = () => {
  const verified = Object.values(calls)
    .map(pub)
    .filter((c) => c.windows.some((w) => w.status === 'Success'))
    .sort((a, b) => (b.startedAt || b.createdAt || 0) - (a.startedAt || a.createdAt || 0));
  const coachCounts = new Map();
  let totalPayments = 0, routedPayments = 0, totalPaidSeconds = 0, totalPaidCkb = 0;
  const routedMs = [], allMs = [];
  const sessions = verified.map((c) => {
    const key = c.coach.trim().toLowerCase();
    coachCounts.set(key, (coachCounts.get(key) || 0) + 1);
    const ok = c.windows.filter((w) => w.status === 'Success');
    const ms = ok.map((w) => w.ms).filter((x) => typeof x === 'number').sort((a, b) => a - b);
    const via = ok.find((w) => w.via)?.via || null;
    totalPayments += ok.length;
    totalPaidSeconds += c.paidSeconds;
    totalPaidCkb += c.paidCkb;
    for (const w of ok) {
      if (typeof w.ms === 'number') {
        allMs.push(w.ms);
        if (w.via) routedMs.push(w.ms);
      }
      if (w.via) routedPayments++;
    }
    return {
      id: c.id,
      coach: c.coach,
      price: c.price,
      state: c.state,
      startedAt: c.startedAt,
      endedAt: c.endedAt,
      endedReason: c.endedReason,
      talkedSeconds: Math.round(c.talkedSeconds),
      paidSeconds: Math.round(c.paidSeconds),
      paidCkb: +c.paidCkb.toFixed(2),
      settledCount: ok.length,
      totalWindows: c.windows.length,
      medianMs: ms.length ? ms[ms.length >> 1] : null,
      via,
      firstHash: ok[0]?.hash || null,
    };
  });
  const lat = (routedMs.length ? routedMs : allMs).sort((a, b) => a - b);
  return {
    totalSessions: verified.length,
    distinctCoaches: coachCounts.size,
    repeatCoaches: [...coachCounts.values()].filter((n) => n >= 2).length,
    totalPayments,
    routedPayments,
    totalPaidSeconds: Math.round(totalPaidSeconds),
    totalPaidCkb: +totalPaidCkb.toFixed(2),
    medianSettleMs: lat.length ? lat[lat.length >> 1] : null,
    p95SettleMs: lat.length ? lat[Math.min(lat.length - 1, Math.floor(lat.length * 0.95))] : null,
    routedSample: routedMs.length > 0,
    sessions: sessions.slice(0, 25),
  };
};

const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
const body = (req) => new Promise((r) => { let b = ''; req.on('data', (d) => { b += d; if (b.length > 1e4) req.destroy(); }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), parts = u.pathname.split('/').filter(Boolean);
  try {
    if (parts[0] !== 'api') {   // static files
      const f = path.join(here, 'public', path.normalize(u.pathname === '/' ? 'index.html' : u.pathname).replace(/^(\.\.[/\\])+/, ''));
      if (!f.startsWith(path.join(here, 'public')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || 'application/octet-stream');
    }
    if (req.method === 'GET' && parts[1] === 'ledger' && parts.length === 2) {
      return send(res, 200, ledger());
    }
    if (req.method === 'POST' && parts[1] === 'calls' && parts.length === 2) {
      const liveNow = Object.values(calls).filter((x) => x.state === 'live').length;
      if (liveNow >= MAX_LIVE_CALLS) return send(res, 429, { error: 'demo node busy, try again in a minute' });
      const b = await body(req), price = Number(b.price);
      if (!(price > 0 && price <= 600)) return send(res, 400, { error: 'price must be 1-600 CKB per minute' });
      const id = crypto.randomBytes(4).toString('hex'), coachKey = crypto.randomBytes(12).toString('hex');
      calls[id] = { id, coach: String(b.coach || 'Coach').slice(0, 40), price, coachKey, state: 'waiting', createdAt: Date.now(), windows: [] }; save();
      return send(res, 200, { id, coachKey });
    }
    if (parts[0] === 'api' && parts[1] === 'nodes') {
      const [a, b] = await Promise.all([rpc(PAYER, 'node_info'), rpc(COACH, 'node_info')]);
      const target = VIA || b.pubkey;
      const ch = (await rpc(PAYER, 'list_channels', { pubkey: target })).channels.find((x) => x.state.state_name === 'ChannelReady');
      return send(res, 200, { payer: a.pubkey, coach: b.pubkey, via: VIA || null, channel: ch ? { id: ch.channel_id, peer: target, payerBalance: parseInt(ch.local_balance, 16) / CKB, remoteBalance: parseInt(ch.remote_balance, 16) / CKB } : null });
    }
    const c = calls[parts[2]];
    if (parts[1] !== 'calls' || !c) return send(res, 404, { error: 'no such call' });
    if (req.method === 'GET') return send(res, 200, pub(c));
    const b = await body(req);
    if (parts[3] === 'start') {          // the student's browser is connected to the coach: prepay the first window now
      if (c.state === 'waiting') { c.state = 'live'; c.firstBeat = c.lastBeat = Date.now(); c.nextWindowAt = Date.now(); save(); }
      return send(res, 200, pub(c));
    }
    if (parts[3] === 'ice') return c.state === 'ended' ? send(res, 410, { error: 'call ended' }) : send(res, 200, ice(c));
    if (parts[3] === 'beat') { if (c.state === 'live') c.lastBeat = Date.now(); return send(res, 200, { state: c.state }); }
    if (parts[3] === 'hangup') { end(c, b.coachKey === c.coachKey ? 'coach hung up' : 'student hung up'); return send(res, 200, pub(c)); }
    return send(res, 404, { error: 'unknown action' });
  } catch (e) { return send(res, 500, { error: e.message.slice(0, 300) }); }
}).listen(PORT, HOST, () => console.log(`Sesh on http://${HOST}:${PORT}  payer ${PAYER}  coach ${COACH}`));
