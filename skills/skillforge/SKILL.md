---
name: skillforge
description: Router for the SkillForge bundle (Superpowers, Unslop, Graphify, Impeccable, REA). Use at the start of any non-trivial task to pick which bundled skill(s) to load and in what order — feature work, bug fixes, UI work, codebase questions, docs/PR writing, or understanding a third-party app or binary.
---

# SkillForge router

Five skills are installed in this project. Each owns one job. Pick by the job, load the
skill with the Skill tool, and follow its own instructions — this file only decides
**which** skill and **when**; it never replaces their content.

| Skill (invoke as) | Owns | Do not use it for |
|---|---|---|
| **Superpowers** (`brainstorming`, `writing-plans`, `executing-plans`, `test-driven-development`, `systematic-debugging`, `requesting-code-review`, `verification-before-completion`, …) | *How* work is done: design → plan → TDD → review → finish | Visual design decisions, prose polish |
| **Graphify** (`graphify`, `/graphify .`) | Understanding **this** repository: architecture, call graphs, "where is X", impact of a change | Shipped binaries or apps you don't have source for |
| **REA** (`reverse-engineer-anything`, MCP server `rea`) | Understanding **someone else's shipped software**: binaries, Electron/JS bundles, APKs, .NET, firmware, live websites | Ordinary source-repo analysis (use Graphify) |
| **Impeccable** (`impeccable`, `/impeccable <cmd>`) | Frontend design quality: shape, craft, critique, audit, polish | Backend code, non-UI tasks |
| **Unslop** (`unslop`, `/unslop cleanup\|rewrite`) | Human-sounding prose: READMEs, docs, PR/commit text, release notes, UI copy | Source code, logs, data |

## Precedence rules

1. **Process wraps everything.** Superpowers governs the lifecycle. The other four are
   tools used *inside* a Superpowers phase, never a replacement for planning, tests or
   verification.
2. **Own code → Graphify. Other people's builds → REA.** If source is in the workspace,
   Graphify first. Use REA only when a claim depends on a shipped artifact or runtime
   behavior. When both apply, REA describes the target, Graphify maps where it lands here.
3. **UI decisions → Impeccable**, even mid-plan. Superpowers' `brainstorming` settles
   *what* to build; `/impeccable shape` / `craft` settles *how it looks*.
4. **Prose leaves through Unslop.** Any user-facing text you are about to hand over
   (README, PR body, changelog, docs page, UI microcopy) gets an Unslop `cleanup` pass
   last. Never run it on code.
5. **Graph freshness.** If `graphify-out/GRAPH_REPORT.md` exists, read it before
   grepping. After large edits, rebuild (`/graphify . --update` or as the skill directs).
6. Authorization: REA is for software you own or are permitted to analyse. Ask before
   pointing it at anything else.

## Recipes

**New feature**
1. Graphify — load/refresh the graph; identify touched modules.
2. Superpowers `brainstorming` → `writing-plans`.
3. If UI: Impeccable `shape` before coding, `critique`/`polish` after.
4. Superpowers `test-driven-development` / `executing-plans`.
5. Superpowers `requesting-code-review` → `verification-before-completion`.
6. Unslop `cleanup` on the PR description and any docs.

**Bug fix**
Superpowers `systematic-debugging` → Graphify for blast radius (`/graphify path A B`,
`explain X`) → TDD regression test → verification.

**"Make ours work like theirs"** (clone a behavior from another app)
REA on the reference app (evidence + confidence) → Graphify on our repo for the
insertion point → Superpowers `writing-plans` → Impeccable if UI → TDD → review.

**Docs / README / release notes**
Graphify for accurate structure → draft → Unslop `cleanup` (or `mimic` with a team voice
profile from `teach`).

**UI review only**
Impeccable `audit` / `critique` → fixes via Superpowers TDD where behavior changes.

## First run and missing pieces

The skill files can arrive by three routes: `npx skills add delwarJnu11/skillforge`,
the SkillForge installer, or Claude Code plugins. Two bundled skills also need runtime
pieces that skill files alone don't provide:

- **Graphify** needs the `graphify` CLI (Python package `graphifyy`).
- **REA** needs its `rea` MCP server registered (in `.mcp.json` or via the plugin).

Before first using either one, check for them. Also check that the skill folders exist:
`brainstorming`, `graphify`, `impeccable`, `reverse-engineer-anything`, `unslop`.
If anything is missing, name it and offer to run one of these from the project root:

    npx -y github:delwarJnu11/skillforge tools    # runtime pieces only (after `npx skills add`)
    npx -y github:delwarJnu11/skillforge          # full install: skills + runtime pieces

Run a command only after the user agrees, then ask them to restart Claude Code.
Never imitate a missing skill from memory.
