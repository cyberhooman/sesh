"""Day-1 kill check: can one Fiber node stream keysend payments to another fast enough?

Opens a channel A -> B on testnet, then sends 100 keysend payments of 1 CKB with a
custom record, timing each from send to Success. Pass: median under 2 s, 0 failures.
Needs both fnn nodes running (RPC 8227 and 8237) and node A funded.
"""
import json, re, statistics, sys, time, urllib.request

A, B = "http://127.0.0.1:8227", "http://127.0.0.1:8237"
CKB = 10**8  # shannons


def rpc(url, method, params=None):
    body = json.dumps({"id": 1, "jsonrpc": "2.0", "method": method, "params": [params] if params is not None else []})
    req = urllib.request.Request(url, body.encode(), {"Content-Type": "application/json"})
    r = json.load(urllib.request.urlopen(req, timeout=60))
    if "error" in r:
        raise RuntimeError(f"{method}: {r['error']}")
    return r["result"]


def ready_channel():
    for c in rpc(A, "list_channels", {"pubkey": b_pub})["channels"]:
        if c["state"]["state_name"] == "ChannelReady":
            return c
    return None


b_pub = rpc(B, "node_info")["pubkey"]
b_peer = re.search(r"tcp/8238/p2p/(\w+)", open(r"D:\tools\fiber\nodeB.log", encoding="utf-8", errors="ignore").read()).group(1)
rpc(A, "connect_peer", {"address": f"/ip4/127.0.0.1/tcp/8238/p2p/{b_peer}"})
time.sleep(3)

if not ready_channel() and not rpc(A, "list_channels", {"pubkey": b_pub, "only_pending": True})["channels"]:
    while True:  # retry until the faucet's CKB has landed on A
        try:
            rpc(A, "open_channel", {"pubkey": b_pub, "funding_amount": hex(1000 * CKB)})
            print("open_channel sent", flush=True)
            break
        except RuntimeError as e:
            print("waiting for funds:", str(e)[:120], flush=True)
            time.sleep(30)

t0 = time.time()
while not (ch := ready_channel()):
    if time.time() - t0 > 1800:
        sys.exit("FAIL: channel not ready after 30 min")
    time.sleep(10)
print(f"channel ready after {time.time() - t0:.0f} s, local balance {int(ch['local_balance'], 16) / CKB} CKB", flush=True)

times, fails = [], []
for i in range(100):
    rec = {"0x1": "0x" + f"call-1/window-{i}".encode().hex()}
    s = time.time()
    try:
        p = rpc(A, "send_payment", {"target_pubkey": b_pub, "amount": hex(CKB), "keysend": True, "custom_records": rec})
        while p["status"] not in ("Success", "Failed"):
            time.sleep(0.05)
            p = rpc(A, "get_payment", {"payment_hash": p["payment_hash"]})
    except RuntimeError as e:
        p = {"status": "Failed", "failed_error": str(e)}
    if p["status"] == "Success":
        times.append(time.time() - s)
    else:
        fails.append(p.get("failed_error"))
        print("fail", i, str(p.get("failed_error"))[:150], flush=True)

times.sort()
print(f"sent 100, ok {len(times)}, failed {len(fails)}")
if times:
    print(f"median {statistics.median(times):.3f} s, p95 {times[int(len(times) * 0.95) - 1]:.3f} s, max {times[-1]:.3f} s")
print("PASS" if len(times) == 100 and statistics.median(times) < 2 else "FAIL")
