#!/usr/bin/env python3
"""
Solana USDT -> Celo CELO 跨链注资（LiFi / Layerswap 路线）

用法:
  python3 bridge_sol_to_celo.py            # 只询价 + 校验，不签名不广播
  python3 bridge_sol_to_celo.py --send     # 询价 + 校验 + 签名 + 广播

安全约束（硬编码校验，任一不满足直接退出）:
  - fee payer 必须是本地钱包地址
  - 所有 Token 指令必须来自同一个 USDT mint，合计扣款 <= 指定金额
  - 不允许出现 Address Lookup Table（保证交易自包含可审计）
  - 最终收款地址必须是项目钱包
"""
import argparse, base64, json, struct, sys, time, urllib.parse, urllib.request

# ---------- 配置 ----------
WALLET_FILE = "/root/.secrets/sol-main-wallet-20261118.json"
PROJECT_EVM = "0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b"
SOL_CHAIN = "1151111081099710"
CELO_CHAIN = "42220"
USDT_SOL = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
CELO_TOKEN = "0x471EcE3750Da237f93B8E339c536989b8978a438"  # Celo native asset (ERC20 包装)
FROM_AMOUNT = int(__import__("os").environ.get("BRIDGE_AMOUNT", "500000"))  # USDT 6 decimals, override with BRIDGE_AMOUNT
SLIPPAGE = "0.02"
RPC_LIST = [
    "https://api.mainnet-beta.solana.com",
    "https://solana-rpc.publicnode.com",
    "https://rpc.ankr.com/solana",
]


def http_json(url, data=None, headers=None, timeout=45):
    h = {"user-agent": "stillhere-bridge/1.0 (+https://shuiyun.us.ci/stillhere)"}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")[:600]
        raise RuntimeError(f"HTTP {e.code} {url.split('?')[0]} :: {body}") from None


def rpc(method, params):
    last = None
    for base in RPC_LIST:
        try:
            return http_json(
                base,
                json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                {"content-type": "application/json"},
            )
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f"all RPC failed: {last}")


def get_quote():
    q = {
        "fromChain": SOL_CHAIN,
        "toChain": CELO_CHAIN,
        "fromToken": USDT_SOL,
        "toToken": CELO_TOKEN,
        "fromAddress": WALLET_ADDR,
        "toAddress": PROJECT_EVM,
        "fromAmount": str(FROM_AMOUNT),
        "slippage": SLIPPAGE,
        "integrator": "stillhere",
    }
    url = "https://li.quest/v1/quote?" + urllib.parse.urlencode(q)
    d = http_json(url, headers={"accept": "application/json"})
    if "estimate" not in d:
        raise RuntimeError(f"quote failed: {json.dumps(d)[:500]}")
    return d


def main():
    global WALLET_ADDR
    ap = argparse.ArgumentParser()
    ap.add_argument("--send", action="store_true")
    args = ap.parse_args()

    from solders.keypair import Keypair
    from solders.transaction import VersionedTransaction

    w = json.load(open(WALLET_FILE))
    kp = Keypair.from_base58_string(w["secret_b58"])
    WALLET_ADDR = str(kp.pubkey())
    assert WALLET_ADDR == w["pubkey"], "wallet pubkey mismatch"

    # 余额
    bal = rpc("getBalance", [WALLET_ADDR])["result"]["value"]
    print(f"[wallet] {WALLET_ADDR}  SOL={bal/1e9:.9f}")
    tok = rpc("getTokenAccountsByOwner", [WALLET_ADDR, {"mint": USDT_SOL}, {"encoding": "jsonParsed"}])
    accts = tok["result"]["value"]
    usdt = int(accts[0]["account"]["data"]["parsed"]["info"]["tokenAmount"]["amount"]) if accts else 0
    print(f"[wallet] USDT={usdt/1e6:.6f}  ATA={accts[0]['pubkey'] if accts else None}")
    if usdt < FROM_AMOUNT:
        sys.exit(f"USDT 不足: have {usdt} want {FROM_AMOUNT}")

    q = get_quote()
    e = q["estimate"]
    print(f"[quote] tool={q['tool']} dur={e.get('executionDuration')}s")
    print(f"[quote] {FROM_AMOUNT/1e6} USDT -> {int(e['toAmount'])/1e18:.6f} CELO (min {int(e['toAmountMin'])/1e18:.6f})")
    print(f"[quote] feeUSD={sum(float(f.get('amountUSD') or 0) for f in e.get('feeCosts', [])):.6f} "
          f"gasUSD={sum(float(g.get('amountUSD') or 0) for g in e.get('gasCosts', [])):.6f}")

    assert q["action"]["toAddress"].lower() == PROJECT_EVM.lower(), "收款地址不符"
    assert q["action"]["fromAddress"] == WALLET_ADDR, "付款地址不符"

    raw = base64.b64decode(q["transactionRequest"]["data"])
    tx = VersionedTransaction.from_bytes(raw)
    m = tx.message
    assert str(m.account_keys[0]) == WALLET_ADDR, f"fee payer 不符: {m.account_keys[0]}"
    assert len(m.address_table_lookups) == 0, "存在 ALT，拒绝签名"

    total_usdt = 0
    for i, ix in enumerate(m.instructions):
        pid = str(m.account_keys[ix.program_id_index])
        data = bytes(ix.data)
        if pid == "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA":
            tag = data[0]
            assert tag == 12, f"非 TransferChecked 指令 tag={tag}"
            amt = struct.unpack("<Q", data[1:9])[0]
            dec = data[9]
            mint = str(m.account_keys[ix.accounts[1]])
            assert mint == USDT_SOL, f"非 USDT mint: {mint}"
            assert dec == 6, f"decimals 异常 {dec}"
            total_usdt += amt
            print(f"[ix{i}] TransferChecked {amt/1e6:.6f} USDT -> {m.account_keys[ix.accounts[2]]}")
        elif pid.startswith("ComputeBudget"):
            print(f"[ix{i}] ComputeBudget {data.hex()}")
        elif pid.startswith("Memo"):
            print(f"[ix{i}] Memo {data.decode(errors='replace')}")
        else:
            print(f"[ix{i}] program={pid} accounts={list(ix.accounts)} data={data.hex()}")

    assert total_usdt == FROM_AMOUNT, f"USDT 扣款合计 {total_usdt} != {FROM_AMOUNT}"
    print(f"[check] OK  合计扣款 {total_usdt/1e6:.6f} USDT，手续费上限约 0.00003 SOL")

    if not args.send:
        print("\n[DRY-RUN] 未签名未广播。加 --send 执行。")
        return

    signed = VersionedTransaction(m, [kp])
    b64 = base64.b64encode(bytes(signed)).decode()
    res = rpc("sendTransaction", [b64, {"encoding": "base64", "skipPreflight": False, "maxRetries": 3}])
    if "error" in res:
        sys.exit(f"broadcast failed: {res['error']}")
    sig = res["result"]
    print(f"\n[broadcast] signature={sig}")
    print(f"[broadcast] https://solscan.io/tx/{sig}")

    for _ in range(40):
        time.sleep(3)
        st = rpc("getSignatureStatuses", [[sig], {"searchTransactionHistory": True}])["result"]["value"][0]
        if st and st.get("confirmationStatus") in ("confirmed", "finalized"):
            print(f"[confirm] {st['confirmationStatus']} slot={st.get('slot')} err={st.get('err')}")
            break
        print("  ...pending")
    else:
        print("[confirm] 超时未确认，请手动查 solscan")


if __name__ == "__main__":
    main()
