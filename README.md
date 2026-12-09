# Sesh: pay your coach by the second

Raka coaches Mobile Legends from Tangerang, and tonight Migs, a player in Manila, wants a 10-minute replay review before a ranked push. With Sesh, Migs opens Raka's link, the call starts, and Raka's Fiber node gets paid every 10 seconds while they talk, so when Migs's connection drops at minute 7 the paying stops within seconds and nobody argues about a refund.

![Before and after: a bank transfer up front with no refund if the call drops, then a live meter paid every 10 seconds](docs/shots/hero.png)

Sesh is a call link for coaches and tutors who charge by the minute. It does one job: a live video call where the payment follows the talking, second by second, over Fiber.

## The problem

A coach and a player in two countries agree on a price per hour. Today one of them has to trust the other.

- The player pays up front by bank transfer or e-wallet. If the call drops after 5 minutes, getting money back means messages and waiting.
- Or the coach coaches first and asks for payment after. Some players never pay.
- Cross-border transfers between Indonesia and the Philippines are slow and cost a fixed fee, so small sessions of 10 or 15 minutes are not worth the transfer.

Per-minute pricing already exists on tutoring platforms, but there the platform holds the money and takes a cut. Between two people, there is no simple way to pay for exactly the minutes used.

## What Sesh does

1. The coach opens Sesh, types a name and a price per minute, and gets a link.

   ![Making a call link: a name, a price per minute in testnet CKB, one button](docs/shots/make-link.png)

2. The player opens the link and joins the call. Video and audio go directly between the two browsers. If their networks do not allow that, the call goes through our relay instead, still encrypted.
3. While the call is connected, the player's browser sends a small heartbeat every 2 seconds.
4. Every 10 seconds the server pays the next 10 seconds to the coach's node: one Fiber keysend, with the call and window number in a custom record.
5. When the call ends, or the heartbeat stops because a laptop closed or the network dropped, no new payment is sent. At most one 10-second window is prepaid and unused.
6. Both sides get a receipt with every payment hash.

![The coach's screen during a call: talked time, CKB paid, and each Fiber payment as it settles](docs/shots/coach.png)

## Try it in one minute

1. Open the live link below and press Make link.
2. Open the coach link and press Go online.
3. Open the student link in a second browser, or on your phone, and press Join call.
4. A payment row appears every 10 seconds. Close the student tab without hanging up, and the call ends within about 5 seconds.
5. Open the receipt.

## Measured on testnet, 5 Dec 2026

I ran the whole flow with two separate browsers on the Fiber testnet. Every payment was routed through a public node that Nervos runs in Singapore (fiber-testnet-bootnode-sgp), so each one crossed the network instead of a private channel between my own two nodes. The coach went online, the player joined, they talked for 3 minutes, and then I killed the player's browser without hanging up, the way a dead battery would.

- The call went live 1.5 seconds after the player pressed Join.
- 180 seconds of talk were paid in 19 keysend payments of 1 CKB, 190 seconds in total. The unused part was 10 seconds, one window.
- All 19 payments settled through Singapore. Median 376 ms, slowest 502 ms. The routing fee was 0.001 CKB per payment.
- The server noticed the drop 4.6 seconds after the browser died and ended the call. No payment was sent after the drop.

On 6 Dec I ran three more calls of 95 seconds each. 30 of 30 payments settled through Singapore, median 375 ms, and each call ended 3.6 to 3.9 seconds after the player's browser died.

Later on 6 Dec I deployed Sesh and both Fiber testnet nodes on a hosted Linux server in Jakarta behind HTTPS, with a public live ledger of every verified call and receipt on the home page. A live call from browsers in Tangerang to the hosted Jakarta server routed 6 of 6 payments through Nervos' Singapore node (call `7bf22500`): live 1.25 seconds after Join, 54 seconds talked, 60 seconds paid, median 330 ms, max 380 ms, ended 4.2 seconds after the student's browser died, and 0 payments after the drop.

On 9 Dec I found that the free relay servers my call library uses no longer exist, so two people on strict networks, like mobile data, could not have connected. I set up our own relay. In test calls where both browsers were not allowed to connect directly, the call went live in 1.5 to 1.8 seconds, over UDP and over TCP, and three of these calls ran at the same time.

Before building the app, I checked that Fiber could do this at all: 100 keysend payments in a row, 100 succeeded, median 0.07 seconds on a direct channel. Then 20 payments forced through Singapore: 20 succeeded, median 0.41 seconds.

![The receipt: talked time, paid time, every payment with its hash and settle time, and the Singapore hop](docs/shots/receipt.png)

Every verified call and payment hash is public on the live ledger at https://sesh.76-13-195-203.sslip.io/#ledger (example hosted call receipt: https://sesh.76-13-195-203.sslip.io/receipt.html?id=7bf22500). All sessions by "Coach Raka" are my own tests. Next before judging: live sessions with outside coaches and players on two separate networks.

## How it uses Fiber

- Each 10-second window is one `send_payment` with `keysend: true`. No invoice per payment, so streaming every 10 seconds is cheap.
- The custom record `0x1` carries `sesh/<call>/w<n>`, so the coach's node can match every payment to a call and a window.
- The coach runs a Fiber node. The player's balance sits on our hosted payer node. Payments go from that node through a public Singapore node to the coach, picked with `build_router` and sent with `send_payment_with_router`. This is custodial between the call and the payments, and the page says so.
- Prepaying in 10-second windows keeps the risk on both sides to one window: the coach never works more than 10 seconds unpaid, and the player never pays for more than 10 seconds of silence.
- Fiber is what makes this possible. A payment every 10 seconds would cost more in fees than it moves on a card network, and it would be far too slow on a base chain.

![How the money moves: player balance on the hosted node, keysend every 10 seconds, the coach's node](docs/shots/flow.png)

## What is real and what is mocked

- Real: the call, the heartbeat, every keysend payment on the Fiber testnet, the receipts.
- Mocked: the player's top-up (testnet CKB from the faucet) and the coach's cash-out. On mainnet the path would be RUSD on Fiber, then RUSD to USDT to IDR on a licensed exchange. I did not build it.
- Testnet only.

## Who it is for

Coaches and tutors who sell their time by the minute to people in other countries. The first group is Mobile Legends coaches in Indonesia with players in the Philippines and Malaysia. Mobile Legends is the biggest mobile esport in South East Asia, and coaching is sold today through DMs and bank transfers. The second group is Bahasa Indonesia tutors with students abroad.

## Roadmap

- Week 1 after the hackathon: 5 coaches from Indonesian MLBB communities run real sessions on testnet, and I log repeat sessions.
- Then: RUSD pricing, so the price per minute does not move with CKB.
- Then: the coach's node hosted for them, so a coach only needs a link and a payout address.
- Later: booking and ratings, which I cut on day one.

## What I cut on day one

Booking, accounts, a marketplace, ratings, chat, a mobile app, a Fiber node in the browser, and the real cash-out. The one job is one link, one call, paid by the second.

## Team

Solo builder from Indonesia. I build trading tools and AI agents.

## Links

- Live product (with public live ledger): https://sesh.76-13-195-203.sslip.io
- Live hosted call receipt (`7bf22500`): https://sesh.76-13-195-203.sslip.io/receipt.html?id=7bf22500
- Code: https://github.com/cyberhooman/sesh
- Demo video (3:15): https://youtu.be/Eap_2o5U2I8


## Running locally

Requires two Nervos Fiber testnet nodes (`fnn v0.10.1`) on RPC ports `8227` (payer) and `8237` (coach) and Node.js 22+:

```bash
ROUTE_VIA=024714ca19abea4ddc0f3863ffdfb2e2cee76af87c477de4bc67c74a83f8140042 node app/server.mjs
```

Optional: set `TURN_HOST` (host:port) and `TURN_SECRET` to use your own coturn relay (`use-auth-secret`). Each call gets its own password, valid for 4 hours. Without them, calls only connect directly.
