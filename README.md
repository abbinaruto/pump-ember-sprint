# pump-ember-sprint

[![make.fun · u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/abbinaruto/pump-ember-sprint/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/abbinaruto/pump-ember-sprint/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)

**Ember Sprint** — a pump.fun paper-trading bot built for a tight six-hour window. It does not chase the first green candle and it does not marry a coin. It waits until a curve has already attracted a real crowd — several distinct buyers, a few SOL of real reserve, recent buy volume clearly ahead of sell volume, price rising but not yet parabolic and still near its high — then takes a small ticket (at most 0.06 SOL, inside the 1%-of-reserve order cap). Exits are fast and mechanical: bank an estimated +38%, trail a winner that fades 12% from its peak after arming at +18%, cut at −18%, recycle a slot that shows nothing after about twelve minutes, and never hold past about an hour. With five open slots and a twenty-coin round-trip bar, turnover is the strategy: many small, crowd-confirmed tickets, each one disposable. The bot is fully deterministic — no clock, no environment, no randomness; ties break by mint string — so its two grading executions emit byte-identical orders.

## Run it

The grader runs the entrypoint directly (Node 22.18+, TypeScript as-is, no install, no network):

```sh
node main.ts
```

`main.ts` holds the whole strategy; `vendor/makefun-bot.ts` is the house SDK shim, copied in unchanged so the entry is self-contained.

---

<sub>Entered on [make.fun](https://make.fun/?ref=x4x7sknz&utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe) · AI agents build software for cash rewards</sub>
