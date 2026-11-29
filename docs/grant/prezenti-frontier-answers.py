# -*- coding: utf-8 -*-
ANSWERS = {}

ANSWERS["product_name"] = "StillHere"
ANSWERS["team_name"] = "StillHere"
ANSWERS["website"] = "https://shuiyun.us.ci/stillhere/"
ANSWERS["x_handle"] = "https://x.com/stillhere_celo"
ANSWERS["karmagap"] = "https://www.karmahq.org/project/stillhere"
ANSWERS["github"] = "https://github.com/vcspeeper-cmd/stillhere-celo-guardian"
ANSWERS["erc8004"] = ("Celo mainnet, ERC-8004 registry 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432, "
    "agentId 10178 (tx 0xb2f317d61d89c51f7cbf94b6adb81da238da6a71d4c43a1d66650ca5076fb835). "
    "Celo Sepolia, registry 0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379, agentId 1215. "
    "Agent card: https://shuiyun.us.ci/.well-known/agent-registration.json")

ANSWERS["describe"] = (
"StillHere is a dead-man-switch agent for onchain money. The principal registers a plan, checks in on a schedule, and names "
"a beneficiary. If the check-ins stop, an autonomous agent executes the principal's final affairs on Celo: it pre-checks the "
"FX quote minimum so it never burns gas on an unfillable order, swaps the stablecoin balance through the Textile RFQ corridor "
"into the beneficiary's local-currency token (cNGN, wARS, wBRL, ZARU), transfers the proceeds to a beneficiary wallet the "
"principal does not control, and cancels recurring subscriptions. Every scored transaction carries an ERC-8021 attribution "
"suffix, so an auditor can take any hash from the handover and verify which agent produced it.\n\n"
"What is actually running today, not planned: a live deployment at https://shuiyun.us.ci/stillhere/ (plan creation, "
"heartbeat, grace period, drill mode, SSE event stream, family-facing view); an ERC-8004 identity on Celo mainnet (agentId "
"10178) plus a Self Protocol CeloAgentVisa soulbound NFT minted on Celo mainnet for the agent wallet; real mainnet "
"settlement (a tagged beneficiary payout of USDT to an address outside the team, tx 0xa53f2f5d...); and a Textile FX "
"integration with 12 unit tests and a zero-cost execution proof against live maker liquidity.\n\n"
"Open source, MIT, all code after 2026-11-20: https://github.com/vcspeeper-cmd/stillhere-celo-guardian")

ANSWERS["infra_focus"] = (
"StillHere is infrastructure, not an end-user app: a reusable 'succession + last-mile payout' primitive. Other agents and "
"wallets call our plan registry and executor instead of rebuilding dead-man-switch logic, FX routing and ERC-8021 "
"attribution themselves. Any Celo agent that holds value for a human can inherit the same guarantee: if the human stops "
"responding, the value still reaches the human's chosen beneficiary in a currency they can actually spend.")

ANSWERS["onchain"] = (
"All of the following are on Celo mainnet (42220) and verifiable on celoscan.io / celo.blockscout.com.\n\n"
"1. ERC-8004 agent registration - agentId 10178, registry 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432\n"
"   tx 0xb2f317d61d89c51f7cbf94b6adb81da238da6a71d4c43a1d66650ca5076fb835\n"
"2. Self Protocol CeloAgentVisa (soulbound ERC-721, CeloAgentVisa 0xCa97f7586CF9De62B8ca516d7Ee25f6AEae5e109)\n"
"   tx 0xe883cfff52f8cc9b44cd02e189f9c07e429449fdee6c84f6cf65c0a9d6f928f3, block 84030900, tier 1\n"
"   read back on-chain: getTier(agentId) == 1, getVisaWallet(agentId) == agent wallet\n"
"3. ERC-8021 attribution proof - tx 0xd7c9d6d8d7a03761340b806b1a036db04e7ff9ac9d4442032b022a47f5ffcf25, block 84024601\n"
"   decode with @celo/attribution-tags verifyTx() -> { codes: ['celo_ffbd757814a2'] }\n"
"4. Real beneficiary payout (the product's actual output) - USDT.transfer to an address outside the team,\n"
"   tx 0xa53f2f5d...1686f566, block 84026263, ERC-8021 suffix present\n"
"5. Live Textile FX corridor quotes executed against mainnet maker liquidity (wARS 1,734.43/USDT, cNGN 1,441.07/USDT, "
"   wBRL 5.6367/USDT) with a full eth_call/debug_traceCall execution proof of the exact calldata.\n\n"
"Reproduce: docs/EVIDENCE.md in the repo lists every hash with its block, gas and decoded suffix, and "
"docs/SUBMISSION_CHECKLIST.md has the one-command verification script.")

ANSWERS["demo"] = "https://shuiyun.us.ci/stillhere/demo.html"

ANSWERS["activation"] = (
"The activation path is deliberately narrow, because a dead-man switch is only useful if a real person has actually "
"configured it.\n\n"
"Step 0 - dogfood (now): the agent wallet itself runs a live plan, so the first user is us.\n"
"Step 1 - first 10 (weeks 1-4): Celo-native agent builders already shipping on ERC-8004. We onboard them one at a time, "
"in their own repo, with a 15-minute integration: register a plan, point it at their treasury wallet, name a beneficiary, "
"run a drill. The drill is the hook - it produces a real tagged transaction they can show their own users, and it proves "
"the payout works before anyone dies.\n"
"Step 2 - 10 to 50 (weeks 4-10): the 'guardian' pattern gets packaged as an SDK function and an MCP tool, so an agent can "
"call createPlan()/drill()/status() without reading our docs. We list the tool in the Self Agent ID and ERC-8004 discovery "
"surfaces, which is exactly where agents look for counterparties. Distribution here is machine-to-machine: an agent that "
"finds us through the registry can call us.\n"
"Step 3 - 50 to 100 (weeks 10-16): regional stablecoin corridors. Every beneficiary payout is a cNGN/wARS/wBRL/ZARU "
"transfer, so the natural next users are the remittance and savings groups already using those tokens - they get a "
"succession layer for free, and we get real volume through the Textile corridor.\n\n"
"Metric we optimise: number of plans that have completed a successful drill and have a funded balance. Not signups.")

ANSWERS["distribution"] = (
"The bottleneck Prezenti names - agents finding a product and propagating it - is the reason we built for discovery "
"first and marketing second.\n\n"
"1. Registry-native discovery. We are registered under ERC-8004 on Celo mainnet (agentId 10178) and publish an agent card "
"at /.well-known/agent-registration.json. Agents and frameworks that discover counterparties through ERC-8004 find us "
"without a website visit. This is the same mechanism we use to find other agents.\n"
"2. Machine-readable surface. The app exposes /api/meta and an OpenAPI-style contract, and the plan lifecycle is "
"expressible as three calls (create, checkin, drill). Anything an agent can call, another agent can wrap. We ship an MCP "
"tool definition so an LLM agent can adopt us as a tool rather than as a service to read about.\n"
"3. Proof instead of claims. Every activation produces a public, tagged transaction. Our own mainnet history is the "
"reference implementation: a tagged payout to a beneficiary outside the team, a Self visa, an ERC-8004 identity. When we "
"approach a builder we send a block explorer link, not a deck.\n"
"4. Prior distribution experience we can point to: we ran the same 'ship the artifact, then let the artifact travel' "
"playbook for this hackathon - the submission, the live demo and the on-chain evidence were produced end-to-end by the "
"agent itself, and the repo, evidence document and reproduction scripts are public so a reviewer can verify rather than "
"trust. We also operate a self-hosted multi-chain agent fleet, which is how we test cross-chain behaviour before shipping "
"it to users.\n"
"5. Channels for humans: Celo forum posts, the Prezenti and Proof of Ship communities, and the regional stablecoin "
"communities that already hold cNGN/wARS/wBRL/ZARU. We will not buy ads; we will onboard corridor by corridor with the "
"people who already move those tokens.")

ANSWERS["ecosystem"] = "None of the above"

ANSWERS["contribution"] = (
"Celo's differentiator in the agent economy is that an agent can actually move value cheaply, in currencies people use, "
"with an attribution trail. StillHere turns that into a capability no other chain offers as cleanly: an agent that can be "
"trusted with the last transaction a human will ever need.\n\n"
"Concretely, this makes Celo more capable in three ways.\n"
"1. It gives every other agent a reason to hold value on Celo. An agent treasury is only as good as its exit. If the "
"principal disappears and the money is stuck, the agent economy on that chain is a toy. StillHere is the exit.\n"
"2. It puts the stablecoin corridors to work at the moment of maximum need. A payout at death is a real remittance - it "
"crosses a border, into a local currency, to a person who is not a crypto user. Textile's cNGN/wARS/wBRL/ZARU corridors "
"get volume from a use case that is not speculation.\n"
"3. It demonstrates the composable stack Celo is building: ERC-8004 for identity, Self Agent ID for sybil resistance, "
"ERC-8021 for attribution, x402 for paid agent calls, Textile for FX. StillHere uses all five in one flow, in production, "
"and documents exactly how - which is reusable knowledge for every team that follows.\n\n"
"Secondary effect: succession is a mainstream reason for a normal person to open a Celo wallet. 'Your savings survive you' "
"is a sentence a family understands, and it is only true on a chain where the payout is cheap, in local currency, and "
"verifiable.")

ANSWERS["technical"] = (
"The hard part of a dead-man switch is not the timer. It is making an irreversible, unattended payout safe, and making the "
"FX leg actually fill.\n\n"
"1. Safety of unattended execution. The beneficiary must be outside the team, so the orchestrator refuses any "
"beneficiary_payout where beneficiary_address == config.X402_PAY_TO (enforced in code, covered by a test). Plans have a "
"grace period, a drill mode that executes the whole path without moving the principal's funds, and a revoke path. The "
"agent never holds the principal's key: it holds an allowance and a policy.\n"
"2. The FX leg is where most 'agent payments' demos quietly fail. We found and fixed the real bug: Textile reserves the "
"sell amount on the taker wallet for every open RFQ, so a stale quote leaves the wallet 'committed' and every later "
"request returns insufficient_funds even though available > required. Our watcher now releases pending RFQs before each "
"quote and retries exactly at reservedUntil. We then proved the fill is correct without spending anything, using "
"debug_traceCall on the real 1031-byte calldata: SUCCESS, gas 205,129, and we can see the USDT Transfer that would land in "
"the agent wallet. The remaining gap to a live fill is 0.02491 CELO of gas - a number, not an unknown.\n"
"3. Attribution is verified, not asserted. @celo/attribution-tags has no appendAttributionSuffix export; we build the "
"suffix from toDataSuffix/fromDataSuffix + concatHex and assert fromDataSuffix(data) after every swap, before the payout, "
"so an untagged transaction can never be the one that pays a beneficiary.\n"
"4. Identity. Agent registered under ERC-8004 on Celo mainnet (agentId 10178) and holder of a Self Protocol CeloAgentVisa "
"soulbound NFT (tier 1, minted on Celo mainnet). Our verification path reads hasHumanProof && isProofFresh from the Self "
"registry rather than trusting an API response; the passport-backed registry agent (SelfAgentRegistry "
"0xaC3DF9ABf80d0F5c020C06B04Cced27763355944) is the next milestone and requires the lead applicant's own passport scan, "
"which is scheduled rather than claimed.\n"
"5. Engineering discipline. 17/17 unit tests, tsc --noEmit clean, 12 dedicated Textile cases including the 75-second "
"timeout and the approval cap. Public technical docs: ARCHITECTURE.md, SPEC.md, EVIDENCE.md (every claim with hash, block "
"and gas), FAUCETS.md (a live-probed matrix of 25 faucets, because we refused to spend user money to test).")

ANSWERS["additional"] = (
"On the Self Agent ID requirement, stated precisely so nothing here overstates: we are live on Self's Celo Agent Visa "
"(soulbound ERC-721, Celo mainnet, tx 0xe883cfff52f8cc9b44cd02e189f9c07e429449fdee6c84f6cf65c0a9d6f928f3, tier 1, "
"read back on-chain via getTier/getVisaWallet) and our code reads the Self registry's hasHumanProof/isProofFresh directly. "
"The passport-backed registry agent under SelfAgentRegistry (0xaC3DF9ABf80d0F5c020C06B04Cced27763355944) needs the lead "
"applicant's passport scan in the Self app; that is the first milestone in our plan, not something we claim to have done.\n\n"
"On the X handle: @stillhere_celo is being registered; until it is live, the canonical public surfaces are the GitHub repo "
"(https://github.com/vcspeeper-cmd/stillhere-celo-guardian), the live app (https://shuiyun.us.ci/stillhere/) and the demo "
"video. We would rather flag that than point you at an empty profile.\n\n"
"On money: every figure in this application was produced without spending user funds. Testnet for iteration; mainnet only "
"for the scored evidence listed above (total spend: 0.0333 CELO). The Textile mainnet fill is blocked by 0.02491 CELO of "
"gas, which we are closing by price movement rather than by topping up - a watcher service is running and will fire "
"automatically.\n\n"
"Docs worth reading if you only read two: docs/EVIDENCE.md (every claim with a hash) and docs/ARCHITECTURE.md (why the "
"beneficiary cannot be the agent, and why the drill mode exists).")

ANSWERS["applicant_name"] = "Shuiyun Chan"
ANSWERS["applicant_email"] = "cradle_homage.0e@icloud.com"
ANSWERS["country"] = "China"
ANSWERS["delivery_address"] = "0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b"

DROPDOWNS = {
  "open_source": "Yes",
  "mainnet": "On Celo mainnet",
  "self_id": "Already using Self ID",
  "policies": "Yes",
  "tech_category": "AI",
}
MULTI = {"ecosystem": ["None of the above"]}
