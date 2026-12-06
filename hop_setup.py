"""Give Detik a real routing hop: payer node A -> public Singapore bootnode -> coach node B.

1. Both nodes connect to the bootnode and open a 1,000 CKB channel to it.
2. B keysends 500 CKB to the bootnode, so the bootnode holds balance on its side of the B channel
   (a node can only forward toward B with money on its own side). Testnet CKB from the faucet, $0.
3. 20 routed keysends A -> SGP -> B of 1 CKB each, forced through the bootnode with build_router, timed.
Run once. Safe to re-run: it skips channels that already exist.
"""
import json, statistics, sys, time, urllib.request

A, B = "http://127.0.0.1:8227", "http://127.0.0.1:8237"
SGP = "024714ca19abea4ddc0f3863ffdfb2e2cee76af87c477de4bc67c74a83f8140042"
SGP_ADDR = "/ip4/54.179.226.154/tcp/8228/p2p/Qmes1EBD4yNo9Ywkfe6eRw9tG1nVNGLDmMud1xJMsoYFKy"
CKB = 10**8


def rpc(url, method, params=None):
    body = json.dumps({"id": 1, "jsonrpc": "2.0", "method": method, "params": [params] if params is not None else []})
    r = json.load(urllib.request.urlopen(urllib.request.Request(url, body.encode(), {"Content-Type": "application/json"}), timeout=60))
    if "error" in r:
        raise RuntimeError(f"{method}: {r['error']}")
    return r["result"]


def channel(url):
    for c in rpc(url, "list_channels", {"pubkey": SGP})["channels"]:
        if c["state"]["state_name"] == "ChannelReady":
            return c
    return None


def wait_payment(url, p):
    while p["status"] not in ("Success", "Failed"):
        time.sleep(0.05)
        p = rpc(url, "get_payment", {"payment_hash": p["payment_hash"]})
    return p


for name, url in (("A", A), ("B", B)):
    rpc(url, "connect_peer", {"address": SGP_ADDR})
time.sleep(5)
for name, url in (("A", A), ("B", B)):
    if channel(url) or rpc(url, "list_channels", {"pubkey": SGP, "only_pending": True})["channels"]:
        print(name, "channel to SGP exists or is pending", flush=True)
        continue
    print(name, "open_channel", rpc(url, "open_channel", {"pubkey": SGP, "funding_amount": hex(1000 * CKB), "public": True}), flush=True)

t0 = time.time()
while not (channel(A) and channel(B)):
    if time.time() - t0 > 1800:
        sys.exit("FAIL: channels not ready after 30 min")
    time.sleep(15)
print(f"both channels ready after {time.time() - t0:.0f} s", flush=True)

cb = channel(B)
if int(cb["remote_balance"], 16) < 400 * CKB:
    p = wait_payment(B, rpc(B, "send_payment", {"target_pubkey": SGP, "amount": hex(500 * CKB), "keysend": True}))
    print("B -> SGP liquidity gift:", p["status"], p.get("failed_error"), flush=True)
    time.sleep(5)

b_pub = rpc(B, "node_info")["pubkey"]
times, fails, fees = [], 0, []
for i in range(20):
    s = time.time()
    try:
        hops = rpc(A, "build_router", {"amount": hex(CKB), "hops_info": [{"pubkey": SGP}, {"pubkey": b_pub}]})["router_hops"]
        rec = {"0x1": "0x" + f"detik/hoptest/w{i}".encode().hex()}
        p = wait_payment(A, rpc(A, "send_payment_with_router", {"router": hops, "keysend": True, "custom_records": rec}))
        if p["status"] == "Success":
            times.append(time.time() - s)
            fees.append(int(p["fee"], 16))
        else:
            fails += 1
            print("failed:", p.get("failed_error"), flush=True)
    except RuntimeError as e:
        fails += 1
        print("error:", str(e)[:200], flush=True)
if times:
    times.sort()
    print(f"routed A -> SGP -> B: {len(times)} ok, {fails} failed, median {statistics.median(times):.3f} s, "
          f"p95 {times[int(len(times) * 0.95) - 1]:.3f} s, max {times[-1]:.3f} s, fee {statistics.median(fees)} shannons per 1 CKB")
else:
    print("no routed payment succeeded")
