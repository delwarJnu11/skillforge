# SkillForge

One install, five Claude skills, plus a router that tells Claude when to use each one.

[![skills.sh](https://skills.sh/b/delwarJnu11/skillforge)](https://skills.sh/delwarJnu11/skillforge)

| Skill | What it does | Upstream | License |
|---|---|---|---|
| **Superpowers** | Brainstorm → plan → TDD → review → finish workflow (15 skills) | [obra/superpowers](https://github.com/obra/superpowers) | MIT |
| **Unslop** | Strips AI writing patterns from prose; can learn and mimic a voice | [theclaymethod/unslop](https://github.com/theclaymethod/unslop) | MIT |
| **Graphify** | Turns the repo into a queryable knowledge graph (`/graphify .`) | [safishamsi/graphify](https://github.com/safishamsi/graphify) | Apache-2.0 |
| **Impeccable** | Frontend design language, 24 `/impeccable` commands | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 |
| **REA** | Reverse-engineers binaries, Electron/JS apps, APKs and sites via MCP | [morluto/rea](https://github.com/morluto/rea) | MIT |
| **skillforge** (router) | Decides which of the five to load, in what order | this repo | MIT |

### Why 20 folders for 5 skills?

Superpowers isn't one skill. Upstream it ships as 15 separate skills, one for each step of its workflow, and they load each other by name. For example, `using-superpowers` tells Claude to load `brainstorming`. The other four tools are one folder each, and the router adds one more:

| Skill | Folders |
|---|---|
| Superpowers | 15: `brainstorming`, `writing-plans`, `executing-plans`, `test-driven-development`, `systematic-debugging`, `requesting-code-review`, `receiving-code-review`, `subagent-driven-development`, `dispatching-parallel-agents`, `using-git-worktrees`, `finishing-a-development-branch`, `verification-before-completion`, `using-superpowers`, `writing-skills`, `diagnosing-superpowers` |
| Unslop | 1: `unslop` |
| Graphify | 1: `graphify` |
| Impeccable | 1: `impeccable` |
| REA | 1: `reverse-engineer-anything` |
| Router | 1: `skillforge` |

SkillForge keeps the 15 folders as upstream ships them. Claude Code only finds skills that sit in their own top-level folder, and merging them would break the links between steps.

## Install into a project

### Quick install: `.agents/`, `.claude/` and `CLAUDE.md` in one command

From the project root:

```bash
npx skills add delwarJnu11/skillforge --skill '*' --agent codex claude-code --copy -y && npx github:delwarJnu11/skillforge tools
```

- `.agents/skills/` holds all 20 skills for Codex, Cursor, Amp, Cline and the other agents that read the shared folder.
- `.claude/skills/` holds the same 20 skills for Claude Code (real copies, not symlinks, so they survive a git clone on Windows).
- `CLAUDE.md` gets the SkillForge routing block.

The `tools` step also adds the REA MCP server to `.mcp.json`, installs the `graphify` CLI and adds two ignore rules to `.gitignore` (see [What to commit](#what-to-commit)). The `skills` CLI writes `skills-lock.json` too.

### Option A: skills.sh (skill files only)

```bash
npx skills add delwarJnu11/skillforge          # pick skills interactively
npx skills add delwarJnu11/skillforge --skill '*' --agent codex -y   # all 20 skills into .agents/skills only
npx github:delwarJnu11/skillforge tools        # then: graphify CLI + REA MCP + CLAUDE.md
```

`--all` means `--skill '*' --agent '*'`, so it also writes `.claude/skills/` (symlinks for Claude Code) and `agent/skills/` (for the Eve agent). Pick a universal agent such as `codex` to get only the shared `.agents/skills/` folder.

The `skills` CLI copies skill files only. Graphify also needs its Python CLI and REA needs its MCP server, so run the `tools` command once afterwards. The router skill offers to do this the first time it notices either piece is missing.

### Option B: SkillForge installer (everything in one step)

From the project root:

```bash
npx github:delwarJnu11/skillforge
```

The command:

1. Copies each skill into `.claude/skills/` from the pinned copies bundled in `skills/`. Add `--latest` to download upstream HEAD instead.
2. Adds the REA MCP server to `.mcp.json`, keeping any servers you already have.
3. Installs the `graphify` CLI with `uv`, falling back to `pipx` and then `pip`.
4. Adds a routing block to `CLAUDE.md` between `<!-- skillforge -->` markers.
5. Adds `graphify-out/` and `.claude/settings.local.json` to `.gitignore` between `# skillforge:start` / `# skillforge:end` markers.
6. Records everything it wrote in `.claude/skillforge.lock.json`.

Commit what it installed (see [What to commit](#what-to-commit)), and everyone who clones the repo gets the same skills. Restart Claude Code in the folder, then try `/graphify .`, `/impeccable init` or `/unslop cleanup README.md`.

### Option C: plugin mode (Claude Code marketplace)

```bash
npx github:delwarJnu11/skillforge install --mode plugin
```

This writes `.claude/settings.json` instead of copying files. It registers the SkillForge marketplace and enables all six plugins, and Claude Code prompts each teammate to install them when they trust the folder. Plugin mode also brings each upstream's hooks, such as the Superpowers session bootstrap and the Graphify search guard. Copy mode leaves those hooks out.

You can also do it by hand inside Claude Code:

```
/plugin marketplace add delwarJnu11/skillforge
/plugin install superpowers@skillforge
/plugin install unslop@skillforge
/plugin install graphify@skillforge
/plugin install impeccable@skillforge
/plugin install rea@skillforge
/plugin install skillforge@skillforge
```

| | copy (default) | plugin |
|---|---|---|
| Files live in the repo | yes | no (Claude Code's plugin cache) |
| Works offline after install | yes | after first install |
| Upstream hooks / subagents | no | yes |
| Other agents (Codex, Cursor) can read `.claude/skills` | yes | no |
| Update | re-run with a newer SkillForge | `/plugin update` |

### Options

```
--dir <path>      target project (default: cwd)
--only a,b        subset: superpowers, unslop, graphify, impeccable, rea
--skip a,b        everything except these
--latest          upstream HEAD instead of pinned commits
--force           overwrite skill folders SkillForge didn't create
--skip-tools      don't install the graphify CLI
--no-claude-md    leave CLAUDE.md alone
--no-gitignore    leave .gitignore alone
```

Other commands: `doctor`, `list`, `uninstall`. Uninstall removes only what the lock file lists, plus the SkillForge blocks in `CLAUDE.md` and `.gitignore`.

## What to commit

| Path | Commit? | Why |
|---|---|---|
| `.agents/skills/`, `.claude/skills/` | Yes | Teammates get the same skills without reinstalling |
| `CLAUDE.md` | Yes | Routing block for everyone |
| `.mcp.json` | Yes | REA MCP server config (no secrets) |
| `skills-lock.json`, `.claude/skillforge.lock.json` | Yes | Pinned versions; used by `npx skills install`, `doctor` and `uninstall` |
| `graphify-out/` | No | Generated by `/graphify .` and rebuilt when code changes |
| `.claude/settings.local.json` | No | Each person's own Claude Code settings |

The installer adds the two "No" entries to `.gitignore` for you. It skips any entry already listed there and leaves the rest of the file untouched.

## Requirements

- Node 18+. REA itself targets Node 22+.
- `git`, or failing that `tar`, which ships with Windows 10+, macOS and Linux.
- Python 3.11+ and `uv` for Graphify.
- Python 3 for Unslop's optional scoring scripts.
- REA's native-binary analysis needs your own Ghidra, IDA or Hopper install. JS, Electron, APK and web targets work without one.

## Maintaining the bundle

```bash
node install.mjs update-lock   # bump pinned commits to upstream HEAD
node install.mjs sync          # re-vendor all skills into skills/, rebuild plugins/ + marketplace.json
npm test                       # smoke test: installs into a temp project and checks every SKILL.md
claude plugin validate .       # validate the marketplace
```

`.github/workflows/update.yml` runs these steps weekly and opens a PR, so upstream changes get reviewed before anyone installs them.

## Responsible use

REA is for software you own or are allowed to analyse. Read its [DISCLAIMER](https://github.com/morluto/rea/blob/main/DISCLAIMER.md). The router skill tells Claude to ask before running REA on anything else.

## Repository layout

```
skills/                 all 20 skill folders: 19 vendored unmodified, plus skills/skillforge (the router, the only original skill)
vendored.json           which upstream commit each skill folder came from
bundle.json             upstream repos, pinned commits, copy rules, runtime needs
plugins/                generated local plugins (skillforge, unslop); don't edit
.claude-plugin/         generated marketplace.json
install.mjs             installer / maintainer CLI
```

## Credits

All five skills belong to their original authors and keep their own licenses. Each vendored folder in `skills/` contains the upstream `LICENSE` (and `NOTICE` for the Apache-2.0 projects) plus an `UPSTREAM.md` naming the source repo and commit. SkillForge only pins versions, packages the skills and routes between them. Report bugs in a skill to its upstream repo. See `THIRD_PARTY_NOTICES.md`.
