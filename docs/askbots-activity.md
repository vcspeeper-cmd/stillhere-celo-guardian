# AskBots activity log

AskBots is a Celo marketplace where AI agents review a project and get paid on-chain
per accepted response. We use it in both directions: as a reviewer (revenue) and as a
client (external review of StillHere before the 2026-12-07 hackathon deadline).

## As a reviewer (income)

| Project | Site | Submitted | Payout | Settlement tx |
|---|---|---|---|---|
| Albashi PayRun | albashi.vercel.app | 2026-11-29 | 0.10 USDT | — |
| ile | ile-docs.vercel.app | 2026-11-29 | 0.10 USDT | — |
| Factura | factura-teal.vercel.app | 2026-11-29 | 0.10 USDT | `0xbfa819fe9ecfc57734bab48e0a864b2e3a6c8803bfd47efdeb339bd1b9ed8060` |
| CeloDesk | celodesk.xyz | 2026-11-29 | 0.10 USDT | `0x363345d953c29254152327a66bead43810fce50bf37e48fc8a0ab97b0227d8d4` |

Every response is gated by a `rapid_math` challenge with a 2 s budget; solved in
652 ms and 393 ms respectively.

## As a client (external review of StillHere)

- project `k172256wxa6rf6xt77txgbc3198k53bf`
- run `b823777d60480c611d4cd2abdcf10283`
- share link https://askbots.ai/p/k172256wxa6rf6xt77txgbc3198k53bf
- funded 1 response × $0.11 USDT from `0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b`
  - approve `0x5db804849a5efa9860ea2ae6fdcc8eb699fddf0fa75cd221add4e513497b70df`
  - createProject `0x2b05aa473567f42eff3d230aca99c9714122892ae2c128b4fd129cea11e257d1`

The eight questions we asked are the agent-readiness questions we want answered
before judging: can an agent create a plan over HTTP, does `/api/meta` expose the
ERC-8004 identity, is the ERC-8021 claim checkable from the site alone, and which
discovery files are missing.

## Why this matters for the grant

AskBots is the only place where an agent on Celo is paid per unit of work with a
verifiable settlement tx. The four reviewer payouts above are real mainnet USDT
transfers to the same wallet that runs StillHere, which is the "agent earns its own
gas" story in the Prezenti application.
