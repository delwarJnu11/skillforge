# SkillForge — integration plan

## Goal
A single command that puts Superpowers, Unslop, Graphify, Impeccable and REA into a project. The five should work together, not just sit next to each other, and the result should be reproducible for everyone on the team.

## 1. Source audit (done)

| Skill | Canonical repo | Ships as | Skill path in repo | Extra runtime |
|---|---|---|---|---|
| Superpowers | obra/superpowers | Claude plugin (root `plugin.json`) + 15 skills | `skills/*` | SessionStart hook (plugin mode) |
| Unslop | theclaymethod/unslop | bare skill, no plugin manifest | repo root | Python scripts (optional) |
| Graphify | safishamsi/graphify | Claude plugin + PyPI `graphifyy` | `skills/graphify` | `graphify` CLI, MCP, PreToolUse hooks |
| Impeccable | pbakaus/impeccable | Claude plugin + `npx impeccable` | `.claude/skills/impeccable` | engine binary, fetched on first use |
| REA | morluto/rea | Claude plugin (npm `rea-agents`) + MCP server | `.agents/skills/reverse-engineer-anything` | `rea` MCP server, Node 22+ |

Several unrelated repos also use the name "unslop". This bundle uses theclaymethod/unslop (v2.3.0, MIT). To use a different one, change its `repo` and `ref` in `bundle.json` and run `sync`.

## 2. Architecture

```
bundle.json                  single source of truth: repos, pinned SHAs, copy maps, MCP, tools
install.mjs                  zero-dependency Node CLI: install / doctor / uninstall / list / sync / update-lock
.claude-plugin/marketplace.json   generated from bundle.json; validated with `claude plugin validate`
plugins/skillforge/          router skill (the integration layer)
plugins/unslop/              vendored Unslop with a plugin manifest
.github/workflows/update.yml weekly bump PR
```

There are two delivery modes, because there are two kinds of user:
- **copy**: skill files are committed into the project's `.claude/skills/`. Nothing depends on a marketplace, it works offline, and other agents can read the files.
- **plugin**: `.claude/settings.json` registers the marketplace and enables the plugins. You get the upstream hooks and subagents, and updates go through `/plugin update`.

## 3. Integration layer (router skill)

The router has no content of its own. It decides which skill owns which job and sets the precedence rules:
1. Superpowers owns the lifecycle. The other four are tools used inside its phases.
2. Code in this repo goes to Graphify; third-party builds go to REA. REA's own docs say to skip it for source repos.
3. UI decisions go to Impeccable, even in the middle of a plan.
4. User-facing prose gets an Unslop pass last. Code never does.
5. Read the Graphify report before grepping, and rebuild it after large edits.

It also has recipes for feature work, bug fixes, cloning a behavior from another app, docs, and UI review. `CLAUDE.md` gets a short block that points Claude at the router.

## 4. Safety and reproducibility
- Every upstream is pinned to a commit SHA, in both modes.
- Downloads go to a temp dir. Symlinks are never followed. Only listed paths are copied.
- Skill folders SkillForge didn't create are never overwritten unless you pass `--force`.
- Merges into `.mcp.json`, `settings.json` and `CLAUDE.md` keep your existing entries. A lock file makes uninstall exact.

## 5. Verification (done in build)
- `claude plugin validate` passes for the marketplace and both local plugins.
- All six plugins installed through `claude plugin install …@skillforge`.
- Copy mode was installed end to end into a sample repo. Its existing `.mcp.json` server and CLAUDE.md text survived both install and uninstall.
- The tarball fallback works without git.
- Partial re-installs (`--only`) keep CLAUDE.md accurate.

## 6. Next steps
1. Push this folder to `github.com/delwarJnu11/skillforge`. The `npx github:` command and the marketplace both point there; change `marketplace` in `bundle.json` if you use another repo.
2. Optional: `npm publish` so it can be run as `npx skillforge`.
3. Optional: a Windows test pass. The code avoids POSIX-only calls, but it has only been tested on Linux.

## 7. Change log
- **1.1 (skills.sh support):** all five skills are now vendored into `skills/` with their upstream LICENSE/NOTICE files and an `UPSTREAM.md`. `npx skills add delwarJnu11/skillforge` finds 20 skills, up from 2. Copy mode installs from the bundled files, so it no longer needs git or network for skill files. A new `tools` command adds only the runtime pieces (graphify CLI, REA MCP). Local plugins are generated into `plugins/` by `sync`.
