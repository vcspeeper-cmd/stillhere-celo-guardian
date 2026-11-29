#!/usr/bin/env python3
"""从 faucet.circle.com 领 Celo Sepolia USDC（公开、无账号、20 USDC/2h）。"""
import os, sys, time
from camoufox.sync_api import Camoufox

OUT = "/root/faucet-evidence"
os.makedirs(OUT, exist_ok=True)
ADDR = sys.argv[1] if len(sys.argv) > 1 else "0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b"

def shot(page, tag):
    page.screenshot(path=f"{OUT}/{tag}.png", full_page=False)
    open(f"{OUT}/{tag}.txt", "w").write(page.evaluate("() => document.body.innerText"))

with Camoufox(headless=False, humanize=True, locale="en-US") as browser:
    page = browser.new_page()
    page.goto("https://faucet.circle.com", wait_until="domcontentloaded", timeout=90000)
    page.wait_for_timeout(5000)

    # cookie 弹窗
    for sel in ['button:has-text("Reject Cookies")', 'button:has-text("Accept Cookies")']:
        b = page.locator(sel).first
        if b.count() and b.is_visible():
            b.click(); page.wait_for_timeout(1500); break

    # 选网络
    print("[1] 打开 Network 下拉 …")
    net = page.locator('button:has-text("Arc Testnet")').first
    if not net.count():
        shot(page, "circle-02-nonet")
        sys.exit("找不到 Network 按钮")
    net.click(); page.wait_for_timeout(2500)
    shot(page, "circle-02-dropdown")

    # 找 Celo Sepolia 选项
    opt = page.locator('text="Celo Sepolia"').first
    if not opt.count():
        print("!! 下拉里没有 Celo Sepolia，列出所有选项：")
        print(page.evaluate("""() => Array.from(document.querySelectorAll('[role=option],li,button')).map(e=>(e.innerText||'').trim()).filter(t=>t&&t.length<40)"""))
        shot(page, "circle-02-options")
        sys.exit(1)
    opt.click(); page.wait_for_timeout(2000)
    print("    ✓ 已选 Celo Sepolia")

    # 填地址
    print("[2] 填地址 …")
    inp = page.locator('input[name="address"]').first
    inp.click(); page.wait_for_timeout(300)
    inp.fill(ADDR)
    page.wait_for_timeout(1200)
    shot(page, "circle-03-filled")

    # 点发送
    print("[3] 点 Send 20 USDC …")
    btn = page.locator('button:has-text("Send 20 USDC")').first
    if not btn.count():
        btn = page.locator('button:has-text("Send")').first
    btn.click()
    print("    已点击，等 reCAPTCHA + 提交 …")
    for i in range(12):
        page.wait_for_timeout(2500)
        txt = page.evaluate("() => document.body.innerText")
        if any(k in txt for k in ["Sent", "success", "Success", "transaction", "Transaction", "0x"]):
            break
    shot(page, "circle-04-result")
    print("\n=== 结果页文本 ===")
    print(page.evaluate("() => document.body.innerText")[:1500])
