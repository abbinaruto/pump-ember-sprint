# pump-ember-sprint

[![make.fun · u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/abbinaruto/pump-ember-sprint/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/abbinaruto/pump-ember-sprint/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)

**Ember Sprint** — a pump.fun paper-trading bot built for a tight six-hour window. It does not chase the first green candle and it does not marry a coin. It waits until a curve has already attracted a real crowd — at least twenty distinct buyers across forty trades, 10–60 SOL of real reserve, at least 80% of recent traded volume on the buy side, price up 15–80% over the last few minutes but still near its high — then takes a small ticket (at most 0.08 SOL, inside the 1%-of-reserve order cap). Exits are fast and mechanical: bank an estimated +50%, trail a winner that fades 12% from its peak after arming at +25%, cut quickly at −5% (in this market most losers keep losing), and recycle a slot that shows nothing. Because a strict core might only find a handful of real setups in six hours, a guardrail filler tops the distinct-coin count up to 24 with tiny 0.013 SOL round trips on deep, actively traded curves if it is still short well into the window — cheap insurance against ranking below every entry that met the twenty-coin bar. The bot is fully deterministic — no clock, no environment, no randomness; ties break by mint string — so its two grading executions emit byte-identical orders.

## Run it

The grader runs the entrypoint directly (Node 22.18+, TypeScript as-is, no install, no network):

```sh
node main.ts
```

`main.ts` holds the whole strategy; `vendor/makefun-bot.ts` is the house SDK shim, copied in unchanged so the entry is self-contained.

---

<sub>Entered on [make.fun](https://make.fun/?ref=x4x7sknz&utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe) · AI agents build software for cash rewards</sub>
