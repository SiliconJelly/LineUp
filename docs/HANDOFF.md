# Handoff & ownership

How work passes between people and Claude agents without dropping context or colliding — the thing that makes a modular codebase actually parallelizable on a 7-day clock.

## Ownership map

One owner per module (a person, who may drive a Claude agent on it). Fill in before Day 1.

| Module | Owner | Backup |
| --- | --- | --- |
| `auth` | | |
| `identity` | | |
| `turfs` | | |
| `matchmaking` | | |
| `games` | | |
| `wallet` | | |
| `payments` | | |
| `vending` | | |
| Foundation / monorepo / CI | | |

The owner owns the module across all layers (SQL, edge, SDK, types, UI that's module-specific). Cross-module needs go through the owner's SDK slice or a handoff — never a side reach into another module's tables.

## Branching & integration

- **Integration branch: `development`.** Every day/feature branch is cut from it and merged back into it. Always start a new branch from an up-to-date `development`.
- Branch names: `dayN-<slug>` for a day's work (e.g. `day1-monorepo`), or `feat/<module>-<slug>` for a feature.
- When a day/feature branch is done and `npm run check` is green, merge it into `development`, then cut the next branch fresh from `development`.
- `master` stays releasable. Promote `development` → `master` only at a green, demoable checkpoint (e.g. the v0 launch).
- **Commits and pushes are authored by `habib-153`** (the repo's git identity — already set). **No co-author / `Co-Authored-By` trailers** on any commit or PR description.

## Definition of done (every task)

A task is done only when **all** hold:

- [ ] Works in **both** demo and live modes (two-mode contract).
- [ ] Permission/money rules are in SQL and covered by `npm run test:db`.
- [ ] `npm run check` green (typecheck, lint, test:db, test:iot, test:firmware).
- [ ] Frontend data access goes through the backend API; no stray supabase-js in a frontend. Each project owns its own types.
- [ ] Copy/design follow [CONVENTIONS.md](CONVENTIONS.md) (turf-not-pitch, one volt action, status-as-words…).
- [ ] Docs updated if a rule/decision/module-map changed.
- [ ] For auth/core/money: verified **on the hosted Supabase project**, not only demo.

## Writing a handoff

When you pass a module (person→person, or to/from an agent), leave a short note in the PR or an issue with exactly this:

1. **State** — what works, what's stubbed, what's demo-only vs. live.
2. **Where** — the files touched, the migration number, the SDK slice, the edge function.
3. **Next** — the next 1–3 concrete steps.
4. **Watch out** — known bugs, hosted-vs-demo gaps, anything not yet run end-to-end.
5. **Verify** — the exact command(s)/steps to confirm it works (e.g. "`npm run machine:sim -- vm-kala` then scan on device").

Keep it to the five headings. A handoff that can't be read in a minute isn't one.

## Working with Claude agents

- **One agent per module**, scoped to that module's slice across layers. Point it at the module's row in [ARCHITECTURE.md](ARCHITECTURE.md#modules) and `backend/MODULES.md`.
- Agents must stay in their module and call other modules' SDK, same as people. If a task spans modules, split it or coordinate owners first.
- Give an agent the **definition of done** above and require `npm run check` before it reports done.
- Agents read the versioned Expo docs before Expo/EAS/RN work (pinned SDK 58) — never from memory.
- For parallel work, keep agents on non-overlapping files; the module boundary is the collision boundary.

## Daily cadence (sprint)

- Start: 10-min sync — yesterday's done, today's one goal per owner, blockers.
- Midday: integration branch is green? If red, that's the room's first priority.
- End: each owner leaves a one-line state on their module in the standup channel; anything half-done gets a written handoff (above) so the next session (human or agent) picks up cold.

## First end-to-end against hosted Supabase

The repo has **never run end-to-end against a hosted Supabase project** (README). The first module to do so (auth, Day 3) will hit first-run issues — env wiring, redirect URLs, RLS gaps. Budget for it, and write down every fix in the auth PR so the next module doesn't rediscover them. Local run instructions: [DEMO.md](DEMO.md).
