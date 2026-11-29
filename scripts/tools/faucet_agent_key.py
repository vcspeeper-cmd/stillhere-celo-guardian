#!/usr/bin/env python3
"""用 ERC-8004 agentId 10178 换取 faucet API key，然后领 Celo Sepolia 测试币。
零成本、无浏览器、无 captcha —— 走官方 agent 通道。
"""
import json, sys, time, urllib.request, urllib.error

API = "https://faucet.celo.org"
AGENT_ID = "10178"
NETWORK = "celo-sepolia"
WALLET = "/root/.stillhere-wallet.json"
KEYFILE = "/root/.secrets/faucet-api-key.json"

def req(method, path, body=None, token=None, timeout=40):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(API + path, data=data, method=method,
        headers={"Content-Type": "application/json", "Accept": "application/json",
                 "User-Agent": "stillhere-agent/0.1"})
    if token:
        r.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return resp.status, json.load(resp)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")

def load_privkey():
    d = json.load(open(WALLET))
    pk = d.get("privateKey") or d.get("private_key") or d.get("key")
    if not pk:
        sys.exit("wallet json 无 privateKey")
    return pk if pk.startswith("0x") else "0x" + pk

def get_or_mint_key():
    # 复用已有 key
    if __import__("os").path.exists(KEYFILE):
        d = json.load(open(KEYFILE))
        if d.get("key"):
            print(f"[key] 复用已有 key (keyId={d.get('record',{}).get('keyId','?')})")
            return d["key"]

    from eth_account import Account
    from eth_account.messages import encode_defunct

    print("[1] 请求 challenge …")
    st, ch = req("POST", "/api/keys/challenge", {"agentId": AGENT_ID, "action": "mint"})
    if st != 200:
        sys.exit(f"challenge 失败 {st}: {ch}")
    print(f"    nonce={ch['nonce']}  过期={ch['expiresAt']}")

    print("[2] 本地签名 …")
    acct = Account.from_key(load_privkey())
    assert acct.address.lower() == ch["agentWallet"].lower(), \
        f"钱包不匹配: {acct.address} != {ch['agentWallet']}"
    sig = acct.sign_message(encode_defunct(text=ch["message"])).signature.hex()
    if not sig.startswith("0x"):
        sig = "0x" + sig
    print(f"    签名 {sig[:20]}…  签名者 {acct.address}")

    print("[3] 换取 API key …")
    st, mk = req("POST", "/api/keys/agent",
                 {"agentId": AGENT_ID, "nonce": ch["nonce"], "signature": sig})
    if st not in (200, 201):
        sys.exit(f"换 key 失败 {st}: {mk}")
    key = mk.get("key")
    if not key:
        sys.exit(f"响应无 key: {mk}")
    json.dump({"key": key, "record": mk.get("record", {})}, open(KEYFILE, "w"), indent=1)
    __import__("os").chmod(KEYFILE, 0o600)
    print(f"    ✓ API key 已保存 {KEYFILE}  keyId={mk.get('record',{}).get('keyId','?')}")
    return key

def claim(key, beneficiary):
    print(f"[4] 领取 {NETWORK} CELO → {beneficiary} …")
    st, q = req("POST", "/api/faucet", {"beneficiary": beneficiary, "network": NETWORK}, token=key)
    print(f"    HTTP {st}: {json.dumps(q, ensure_ascii=False)}")
    if st != 200:
        return None
    rk = q.get("key")
    if not rk:
        return None
    print(f"[5] 轮询状态 key={rk} …")
    for i in range(40):
        time.sleep(3)
        st, s = req("GET", f"/api/status?key={rk}&network={NETWORK}", token=key)
        status = s.get("status")
        print(f"    [{i+1}] {status}" + (f" tx={s.get('txHash')}" if s.get("txHash") else ""))
        if status == "Done":
            return s.get("txHash")
        if status == "Failed":
            print(f"    失败: {s}")
            return None
    return None

if __name__ == "__main__":
    beneficiary = sys.argv[1] if len(sys.argv) > 1 else "0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b"
    key = get_or_mint_key()
    tx = claim(key, beneficiary)
    print()
    if tx:
        print(f"✅ 成功 txHash = {tx}")
        print(f"   https://celo-sepolia.blockscout.com/tx/{tx}")
    else:
        print("❌ 未拿到 txHash")
        sys.exit(1)
