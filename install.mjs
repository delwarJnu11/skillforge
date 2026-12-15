#!/usr/bin/env node
// SkillForge — install Superpowers, Unslop, Graphify, Impeccable and REA into a project in one step.
// Zero dependencies. Node 18+. Works on Linux, macOS and Windows.
//
//   npx github:delwarJnu11/skillforge                 # install into current project (copy mode)
//   npx github:delwarJnu11/skillforge install --mode plugin
//   npx github:delwarJnu11/skillforge doctor | uninstall | list
//
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLE = JSON.parse(fs.readFileSync(path.join(HERE, "bundle.json"), "utf8"));
const VENDORED_PATH = path.join(HERE, "vendored.json");
const VENDORED = fs.existsSync(VENDORED_PATH) ? JSON.parse(fs.readFileSync(VENDORED_PATH, "utf8")) : {};
const IS_WIN = process.platform === "win32";
const LOCK_NAME = "skillforge.lock.json";
const MARK_START = "<!-- skillforge:start -->";
const MARK_END = "<!-- skillforge:end -->";

// ---------- tiny utils ----------
const c = (code) => (s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = c(1), dim = c(2), green = c(32), yellow = c(33), red = c(31), cyan = c(36);
const log = (...a) => console.log(...a);
const ok = (m) => log(`  ${green("✓")} ${m}`);
const warn = (m) => log(`  ${yellow("!")} ${m}`);
const fail = (m) => log(`  ${red("✗")} ${m}`);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=");
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

const quote = (a) => (/^[\w@=.:/\\+-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`);
function run(cmd, args, opts = {}) {
  const useShell = IS_WIN && opts.shell; // Windows needs a shell for .cmd shims (npx, uv, pipx)
  const { shell: _s, quiet, ...rest } = opts;
  const r = useShell
    ? spawnSync([cmd, ...args].map(quote).join(" "), { stdio: quiet ? "pipe" : "inherit", encoding: "utf8", shell: true, ...rest })
    : spawnSync(cmd, args, { stdio: quiet ? "pipe" : "inherit", encoding: "utf8", ...rest });
  return { code: r.status ?? (r.error ? 127 : 1), out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}
const has = (cmd) => run(cmd, ["--version"], { quiet: true, shell: true }).code === 0;
const PYTHONS = IS_WIN ? ["py", "python", "python3"] : ["python3", "python"];
const findPython = () => PYTHONS.find((p) => {
  const r = run(p, ["-c", "import sys;print(sys.version_info[0])"], { quiet: true, shell: true });
  return r.code === 0 && r.out.trim() === "3";
});
const UV_HINT = IS_WIN
  ? 'winget install --id=astral-sh.uv -e   (or: powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex")'
  : "curl -LsSf https://astral.sh/uv/install.sh | sh";

const readJSON = (p, d = {}) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const writeJSON = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o, null, 2) + "\n"); };
const rel = (root, p) => path.relative(root, p).split(path.sep).join("/");

function copyDir(src, dst, include) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (name === ".git") continue;
    if (include && !include.includes(name)) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    const st = fs.lstatSync(s);
    if (st.isSymbolicLink()) continue; // never follow links out of a downloaded tree
    if (st.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// ---------- fetch a pinned repo snapshot ----------
function fetchRepo(repo, ref, tmpRoot) {
  const dir = path.join(tmpRoot, repo.replace("/", "__"));
  fs.mkdirSync(dir, { recursive: true });
  const url = `https://github.com/${repo}.git`;
  if (has("git")) {
    const q = { quiet: true, cwd: dir };
    run("git", ["init", "-q"], q);
    let r = run("git", ["fetch", "-q", "--depth", "1", url, ref], q);
    if (r.code !== 0 && ref !== "HEAD") r = run("git", ["fetch", "-q", "--depth", "1", url, "HEAD"], q), r.code === 0 && warn(`${repo}: pinned ref unavailable, used latest HEAD`);
    if (r.code === 0 && run("git", ["checkout", "-q", "FETCH_HEAD"], q).code === 0) {
      return { dir, sha: run("git", ["rev-parse", "HEAD"], q).out };
    }
  }
  // Fallback: tarball via tar (bundled with Windows 10+, macOS, Linux)
  const tgz = path.join(tmpRoot, repo.replace("/", "__") + ".tgz");
  const tarUrl = `https://codeload.github.com/${repo}/tar.gz/${ref === "HEAD" ? "HEAD" : ref}`;
  const dl = run(process.execPath, ["-e", `fetch(${JSON.stringify(tarUrl)}).then(async r=>{if(!r.ok)process.exit(1);require('fs').writeFileSync(${JSON.stringify(tgz)},Buffer.from(await r.arrayBuffer()))}).catch(()=>process.exit(1))`], { quiet: true });
  if (dl.code !== 0) throw new Error(`could not download ${repo}@${ref}`);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  if (run("tar", ["-xzf", tgz, "-C", dir, "--strip-components=1"], { quiet: true }).code !== 0) throw new Error(`could not extract ${repo}`);
  return { dir, sha: ref };
}

// ---------- copy-mode pieces ----------
function expandCopies(spec, srcRoot) {
  const out = [];
  for (const m of spec.copy) {
    if (m.from.endsWith("/*")) {
      const base = path.join(srcRoot, m.from.slice(0, -2));
      for (const n of fs.readdirSync(base)) if (fs.existsSync(path.join(base, n, "SKILL.md"))) out.push({ src: path.join(base, n), name: n });
    } else out.push({ src: path.join(srcRoot, m.from), name: m.to, include: m.include });
  }
  return out;
}

function installCopy(spec, copies, skillsDir, lock, force, root) {
  const placed = [];
  for (const { src, name, include } of copies) {
    if (!fs.existsSync(path.join(src, "SKILL.md"))) { fail(`${spec.id}: ${name} has no SKILL.md (upstream layout changed?)`); continue; }
    const dst = path.join(skillsDir, name);
    const ours = Object.values(lock.skills || {}).some((s) => s.paths?.includes(rel(root, dst)));
    if (fs.existsSync(dst) && !ours && !force) { warn(`${rel(root, dst)} exists and isn't managed by SkillForge — skipped (use --force)`); continue; }
    fs.rmSync(dst, { recursive: true, force: true });
    copyDir(src, dst, include);
    placed.push(rel(root, dst));
  }
  return placed;
}

function mergeMcp(root, servers) {
  const p = path.join(root, ".mcp.json");
  const cfg = readJSON(p, {});
  cfg.mcpServers = { ...(cfg.mcpServers || {}), ...servers };
  writeJSON(p, cfg);
}

function installPythonTool(tool, { skipTools }) {
  if (has(tool.bin)) return ok(`${tool.bin} CLI already on PATH`);
  if (skipTools) return warn(`${tool.bin} CLI not installed (--skip-tools). Later: uv tool install ${tool.package}`);
  const pkg = tool.version ? `${tool.package}==${tool.version}` : tool.package;
  const py = findPython();
  const tries = [
    ["uv", ["tool", "install", pkg]],
    ["pipx", ["install", pkg]],
    ...(py ? [[py, ["-m", "pip", "install", "--user", pkg]]] : []),
  ];
  for (const [cmd, args] of tries) {
    if (!has(cmd)) continue;
    log(dim(`    $ ${cmd} ${args.join(" ")}`));
    if (run(cmd, args, { quiet: true, shell: true }).code === 0) return ok(`installed ${pkg} via ${cmd}`);
  }
  warn(`could not install ${pkg}. Install uv, open a NEW terminal, then re-run this command:`);
  log(dim(`    ${UV_HINT}`));
}

function setupRuntime(root, ids, args, lock) {
  const mcp = {};
  for (const id of ids) {
    const spec = BUNDLE.skills.find((s) => s.id === id);
    if (spec.mcp) { Object.assign(mcp, spec.mcp); ok(`.mcp.json ← ${Object.keys(spec.mcp).join(", ")} MCP server`); }
    if (spec.tool) installPythonTool(spec.tool, args);
    for (const r of spec.requires || []) if (r.cmd === "python3" ? !findPython() : ![r.cmd, ...(r.alt || [])].some(has)) warn(`${r.cmd} not found — needed for ${r.why}${r.optional ? " (optional)" : ""}`);
  }
  if (Object.keys(mcp).length) { mergeMcp(root, mcp); lock.mcp = [...new Set([...(lock.mcp || []), ...Object.keys(mcp)])]; }
}

function writeClaudeMd(root, ids) {
  const p = path.join(root, "CLAUDE.md");
  const block = [
    MARK_START,
    "## Skills (SkillForge bundle)",
    `Installed: ${ids.join(", ")}.`,
    "Before any non-trivial task, load the `skillforge` skill and follow its routing:",
    "Superpowers runs the process; Graphify maps this repo; REA analyses third-party builds;",
    "Impeccable owns UI design; Unslop cleans user-facing prose. If `graphify-out/GRAPH_REPORT.md`",
    "exists, read it before searching raw files.",
    MARK_END,
  ].join("\n");
  let txt = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
  const re = new RegExp(`${MARK_START}[\\s\\S]*?${MARK_END}`);
  txt = re.test(txt) ? txt.replace(re, block) : (txt.trimEnd() + (txt ? "\n\n" : "") + block + "\n");
  fs.writeFileSync(p, txt);
}

// Generated or per-user files that should stay out of git. Skills, CLAUDE.md and .mcp.json are meant to be committed.
const GI_START = "# skillforge:start";
const GI_END = "# skillforge:end";
const GI_RE = new RegExp(`\\n*${GI_START}[\\s\\S]*?${GI_END}\\n?`);
const GI_ENTRIES = [
  ["graphify-out/", "Graphify knowledge graph (rebuild with /graphify .)"],
  [".claude/settings.local.json", "per-user Claude Code settings"],
];

function writeGitignore(root) {
  const p = path.join(root, ".gitignore");
  const txt = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
  const outside = new Set(txt.replace(GI_RE, "\n").split(/\r?\n/).map((l) => l.trim()));
  const entries = GI_ENTRIES.filter(([e]) => !outside.has(e) && !outside.has("/" + e));
  const rest = txt.replace(GI_RE, "\n").trimEnd();
  if (!entries.length) { if (rest !== txt.trimEnd()) fs.writeFileSync(p, rest + "\n"); return false; }
  const block = [GI_START, ...entries.flatMap(([e, why]) => [`# ${why}`, e]), GI_END].join("\n");
  fs.writeFileSync(p, rest + (rest ? "\n\n" : "") + block + "\n");
  return true;
}

function removeGitignore(root) {
  const p = path.join(root, ".gitignore");
  if (!fs.existsSync(p)) return;
  const t = fs.readFileSync(p, "utf8");
  if (!GI_RE.test(t)) return;
  const out = t.replace(GI_RE, "\n").trimEnd();
  out ? fs.writeFileSync(p, out + "\n") : fs.rmSync(p);
}

// ---------- plugin mode ----------
function installPlugin(root, ids, marketplace) {
  const p = path.join(root, ".claude", "settings.json");
  const s = readJSON(p, {});
  s.extraKnownMarketplaces = { ...(s.extraKnownMarketplaces || {}), skillforge: { source: { source: "github", repo: marketplace } } };
  s.enabledPlugins = { ...(s.enabledPlugins || {}) };
  for (const id of [BUNDLE.router.id, ...ids]) {
    const spec = BUNDLE.skills.find((x) => x.id === id);
    s.enabledPlugins[`${spec ? spec.plugin.name : id}@skillforge`] = true;
  }
  writeJSON(p, s);
  ok(`.claude/settings.json → marketplace ${cyan(marketplace)} + ${ids.length + 1} plugins enabled`);
  log(dim("    Claude Code prompts each teammate to install them when they trust this folder."));
  log(dim("    Or install now:  claude plugin marketplace add " + marketplace));
  log(dim("                     " + [BUNDLE.router.id, ...ids].map((i) => `claude plugin install ${BUNDLE.skills.find((x) => x.id === i)?.plugin.name || i}@skillforge --scope project`).join("\n                     ")));
}

// ---------- commands ----------
function selected(args) {
  const all = BUNDLE.skills.map((s) => s.id);
  const only = args.only ? String(args.only).split(",") : all;
  const skip = args.skip ? String(args.skip).split(",") : [];
  const bad = [...only, ...skip].filter((x) => !all.includes(x));
  if (bad.length) throw new Error(`unknown skill id(s): ${bad.join(", ")}. Valid: ${all.join(", ")}`);
  return only.filter((x) => !skip.includes(x));
}

function cmdInstall(args) {
  const root = path.resolve(args.dir || process.cwd());
  const mode = args.mode || "copy";
  if (!["copy", "plugin"].includes(mode)) throw new Error("--mode must be copy or plugin (using both would load every skill twice)");
  const ids = selected(args);
  const skillsDir = path.join(root, ".claude", "skills");
  const lockPath = path.join(root, ".claude", LOCK_NAME);
  const lock = readJSON(lockPath, { skills: {} });
  log(bold(`\nSkillForge ${BUNDLE.version} → ${root}`) + dim(`  (mode: ${mode})\n`));

  if (mode === "plugin") installPlugin(root, ids, args.marketplace || BUNDLE.marketplace);

  if (mode === "copy") {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skillforge-"));
    try {
      for (const id of ids) {
        const spec = BUNDLE.skills.find((s) => s.id === id);
        const v = VENDORED[id];
        let copies, ref;
        if (v && !args.latest) {
          // default: files shipped in this package's skills/ folder (pinned by `sync`)
          log(bold(spec.title) + dim(`  ${spec.repo}@${v.ref.slice(0, 7)} (bundled)`));
          copies = v.dirs.map((n) => ({ src: path.join(HERE, "skills", n), name: n }));
          ref = v.ref;
        } else {
          log(bold(spec.title) + dim(`  ${spec.repo} (downloading)`));
          let src;
          try { src = fetchRepo(spec.repo, args.latest ? "HEAD" : spec.ref, tmp); }
          catch (e) { fail(e.message); continue; }
          copies = expandCopies(spec, src.dir);
          ref = src.sha;
        }
        const placed = installCopy(spec, copies, skillsDir, lock, !!args.force, root);
        placed.forEach((p) => ok(p));
        lock.skills[id] = { repo: spec.repo, ref, license: spec.license, paths: placed };
      }
      const rdst = path.join(skillsDir, BUNDLE.router.to);
      fs.rmSync(rdst, { recursive: true, force: true });
      copyDir(path.join(HERE, BUNDLE.router.from), rdst);
      lock.skills[BUNDLE.router.id] = { repo: BUNDLE.marketplace, ref: BUNDLE.version, paths: [rel(root, rdst)] };
      log(bold("Router")); ok(rel(root, rdst));
      log(bold("Runtime"));
      setupRuntime(root, ids, args, lock);
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  const allIds = mode === "plugin" ? ids : Object.keys(lock.skills).filter((k) => k !== BUNDLE.router.id);
  if (!args["no-claude-md"]) { writeClaudeMd(root, allIds); ok("CLAUDE.md ← SkillForge routing block"); }
  if (!args["no-gitignore"] && writeGitignore(root)) ok(".gitignore ← graphify-out/, .claude/settings.local.json");
  lock.version = BUNDLE.version; lock.mode = mode; lock.installedAt = new Date().toISOString();
  writeJSON(lockPath, lock);
  log(`\n${green("Done.")} Restart Claude Code in this folder, then try: ${cyan("/graphify .")}  ${cyan("/impeccable init")}  ${cyan("/unslop cleanup README.md")}`);
  log(dim("Commit .claude/, .mcp.json and CLAUDE.md so everyone on the project gets the same skills.\n"));
}

// For users who got the skill files from skills.sh (`npx skills add`): add only the runtime pieces
function cmdTools(args) {
  const root = path.resolve(args.dir || process.cwd());
  const lockPath = path.join(root, ".claude", LOCK_NAME);
  const lock = readJSON(lockPath, { skills: {} });
  const ids = selected(args);
  log(bold(`\nSkillForge tools → ${root}\n`));
  setupRuntime(root, ids, args, lock);
  if (!args["no-claude-md"]) { writeClaudeMd(root, ids); ok("CLAUDE.md ← SkillForge routing block"); }
  if (!args["no-gitignore"] && writeGitignore(root)) ok(".gitignore ← graphify-out/, .claude/settings.local.json");
  lock.version = BUNDLE.version; lock.mode = lock.mode || "tools"; lock.installedAt = new Date().toISOString();
  writeJSON(lockPath, lock);
  log(`\n${green("Done.")} Restart Claude Code in this folder.\n`);
}

function cmdUninstall(args) {
  const root = path.resolve(args.dir || process.cwd());
  const lockPath = path.join(root, ".claude", LOCK_NAME);
  const lock = readJSON(lockPath, null);
  if (!lock) return warn("no SkillForge lock file here — nothing to remove");
  for (const s of Object.values(lock.skills)) for (const p of s.paths || []) { fs.rmSync(path.join(root, p), { recursive: true, force: true }); ok(`removed ${p}`); }
  if (lock.mcp?.length) {
    const p = path.join(root, ".mcp.json"); const cfg = readJSON(p, {});
    for (const k of lock.mcp) delete cfg.mcpServers?.[k];
    Object.keys(cfg.mcpServers || {}).length ? writeJSON(p, cfg) : fs.rmSync(p, { force: true });
    ok(`.mcp.json: removed ${lock.mcp.join(", ")}`);
  }
  const sp = path.join(root, ".claude", "settings.json");
  if (fs.existsSync(sp)) {
    const s = readJSON(sp, {});
    delete s.extraKnownMarketplaces?.skillforge;
    for (const k of Object.keys(s.enabledPlugins || {})) if (k.endsWith("@skillforge")) delete s.enabledPlugins[k];
    for (const k of ["extraKnownMarketplaces", "enabledPlugins"]) if (s[k] && !Object.keys(s[k]).length) delete s[k];
    Object.keys(s).length ? writeJSON(sp, s) : fs.rmSync(sp);
  }
  const cm = path.join(root, "CLAUDE.md");
  if (fs.existsSync(cm)) {
    const t = fs.readFileSync(cm, "utf8").replace(new RegExp(`\\n*${MARK_START}[\\s\\S]*?${MARK_END}\\n?`), "\n");
    t.trim() ? fs.writeFileSync(cm, t.trimEnd() + "\n") : fs.rmSync(cm);
  }
  removeGitignore(root);
  fs.rmSync(lockPath, { force: true });
  for (const d of [path.join(root, ".claude", "skills"), path.join(root, ".claude")]) try { fs.rmdirSync(d); } catch {}
  log(green("Uninstalled.") + dim(" (CLI tools like graphify stay installed; remove with `uv tool uninstall graphifyy`.)"));
}

function cmdDoctor(args) {
  const root = path.resolve(args.dir || process.cwd());
  const lock = readJSON(path.join(root, ".claude", LOCK_NAME), null);
  log(bold("\nSkillForge doctor") + dim(`  ${root}\n`));
  const [maj] = process.versions.node.split(".").map(Number);
  maj >= 18 ? ok(`node ${process.versions.node}`) : fail(`node ${process.versions.node} (need 18+; REA prefers 22+)`);
  for (const t of ["git", "npx"]) has(t) ? ok(t) : warn(`${t} not found`);
  const py = findPython();
  py ? ok(`python (${py})`) : warn(`Python 3 not found — needed by Graphify (3.11+) and Unslop's scripts`);
  has("uv") ? ok("uv") : warn(`uv not found — install: ${UV_HINT}`);
  has("graphify") ? ok("graphify CLI") : warn("graphify CLI not found — run: npx github:" + BUNDLE.marketplace + " tools");

  log(bold("\n  Skills"));
  const where = [".claude/skills", ".agents/skills"].map((d) => path.join(root, d));
  const expected = [BUNDLE.router.to, ...Object.values(VENDORED).flatMap((v) => v.dirs)];
  const found = (n) => where.find((d) => fs.existsSync(path.join(d, n, "SKILL.md")));
  const byId = [[BUNDLE.router.id, [BUNDLE.router.to]], ...Object.entries(VENDORED).map(([id, v]) => [id, v.dirs])];
  for (const [id, dirs] of byId) {
    const miss = dirs.filter((n) => !found(n));
    miss.length ? warn(`${id}: missing ${miss.slice(0, 3).join(", ")}${miss.length > 3 ? ` +${miss.length - 3} more` : ""}`)
                : ok(`${id} (${dirs.length}) in ${rel(root, found(dirs[0]))}`);
  }
  if (expected.every((n) => !found(n))) warn("no SkillForge skills here — run: npx skills add " + BUNDLE.marketplace + "  or  npx github:" + BUNDLE.marketplace);

  log(bold("\n  Runtime"));
  const mcp = readJSON(path.join(root, ".mcp.json"), {}).mcpServers || {};
  mcp.rea ? ok('REA MCP server in .mcp.json') : warn("REA MCP server not configured — run: npx github:" + BUNDLE.marketplace + " tools");
  const cm = path.join(root, "CLAUDE.md");
  fs.existsSync(cm) && fs.readFileSync(cm, "utf8").includes(MARK_START) ? ok("CLAUDE.md routing block") : warn("CLAUDE.md routing block missing (added by install / tools)");
  if (lock) log(dim(`\n  installed by SkillForge ${lock.version} (${lock.mode}) at ${lock.installedAt}`));
  log("");
}

function cmdList() {
  log(bold("\nSkillForge bundle\n"));
  for (const s of BUNDLE.skills) log(`  ${cyan(s.id.padEnd(12))} ${s.title.padEnd(34)} ${dim(s.repo + "@" + s.ref.slice(0, 7) + "  " + s.license)}`);
  log("");
}

// Maintainer: vendor all five skills into skills/ (with upstream LICENSE/NOTICE) + regenerate marketplace.json
const UPSTREAM_LEGAL = ["LICENSE", "LICENSE.md", "LICENSE-MIT", "NOTICE", "NOTICE.md"];
function cmdSync(args) {
  const skillsRoot = path.join(HERE, "skills");
  fs.mkdirSync(skillsRoot, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skillforge-sync-"));
  const vendored = {};
  try {
    for (const old of Object.values(VENDORED)) for (const d of old.dirs) fs.rmSync(path.join(skillsRoot, d), { recursive: true, force: true });
    for (const spec of BUNDLE.skills) {
      const src = fetchRepo(spec.repo, args.latest ? "HEAD" : spec.ref, tmp);
      const dirs = [];
      for (const { src: from, name, include } of expandCopies(spec, src.dir)) {
        if (name === BUNDLE.router.to) throw new Error(`${spec.id}: skill name "${name}" clashes with the router`);
        const dst = path.join(skillsRoot, name);
        copyDir(from, dst, include);
        const legal = UPSTREAM_LEGAL.filter((f) => fs.existsSync(path.join(src.dir, f)) && !fs.existsSync(path.join(dst, f)));
        for (const f of legal) fs.copyFileSync(path.join(src.dir, f), path.join(dst, f));
        fs.writeFileSync(path.join(dst, "UPSTREAM.md"),
          `# ${name}\n\nPart of **${spec.title}** by its original authors, vendored unmodified by SkillForge.\n\n` +
          `- Source: https://github.com/${spec.repo}\n- Commit: ${src.sha}\n- License: ${spec.license}` +
          (legal.length ? ` (see ${legal.join(", ")})` : " (declared upstream; no license file in the repo)") +
          `\n\nReport problems with this skill upstream, not to SkillForge.\n`);
        dirs.push(name);
      }
      vendored[spec.id] = { repo: spec.repo, ref: src.sha, license: spec.license, dirs };
      ok(`${spec.id.padEnd(11)} @ ${src.sha.slice(0, 10)} → skills/${dirs.length > 1 ? `{${dirs.length} skills}` : dirs[0]}`);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  writeJSON(VENDORED_PATH, vendored);

  const owner = BUNDLE.marketplace.split("/")[0];
  // Local plugins get their own folder holding only their skill(s), so Claude Code never auto-loads the shared skills/ tree.
  const pluginsRoot = path.join(HERE, "plugins");
  fs.rmSync(pluginsRoot, { recursive: true, force: true });
  const local = (name, dirs, description, version, extra = {}) => {
    const proot = path.join(pluginsRoot, name);
    for (const d of dirs) copyDir(path.join(skillsRoot, d), path.join(proot, "skills", d));
    writeJSON(path.join(proot, ".claude-plugin", "plugin.json"), { name, version, description, author: extra.author || { name: owner, url: `https://github.com/${owner}` }, license: extra.license || "MIT", repository: extra.repository || `https://github.com/${BUNDLE.marketplace}`, skills: "./skills/" });
    fs.writeFileSync(path.join(proot, "README.md"),
      `# ${name}\n\n${description}\n\nThis plugin is part of the SkillForge bundle (https://github.com/${BUNDLE.marketplace}), ` +
      `which installs Superpowers, Unslop, Graphify, Impeccable and REA together with a router skill. ` +
      `Install it with \`/plugin marketplace add ${BUNDLE.marketplace}\` and \`/plugin install ${name}@skillforge\`, ` +
      `or install every skill into a project with \`npx github:${BUNDLE.marketplace}\`.\n\n` +
      `This folder is generated by \`node install.mjs sync\` from \`skills/\`. Edit the source there, not here.\n`);
    return { name, source: `./plugins/${name}`, description, version };
  };
  const market = {
    $schema: "https://anthropic.com/claude-code/marketplace.schema.json",
    name: "skillforge",
    owner: { name: owner, url: `https://github.com/${owner}` },
    metadata: { description: "One marketplace for Superpowers, Unslop, Graphify, Impeccable and REA, plus a router skill that ties them together.", version: BUNDLE.version },
    plugins: [
      local("skillforge", [BUNDLE.router.to], "Router: when to use which bundled skill.", BUNDLE.version),
      ...BUNDLE.skills.map((s) => s.plugin.source === "local"
        ? local(s.plugin.name, vendored[s.id].dirs, `${s.title} — upstream ${s.repo} (${s.license})`, s.plugin.version, { license: s.license, repository: `https://github.com/${s.repo}`, author: { name: s.repo.split("/")[0], url: `https://github.com/${s.repo.split("/")[0]}` } })
        : { name: s.plugin.name, source: s.plugin.source.source === "github" ? { ...s.plugin.source, sha: vendored[s.id].ref } : s.plugin.source, description: `${s.title} — upstream ${s.repo} (${s.license})`, homepage: `https://github.com/${s.repo}` }),
    ],
  };
  writeJSON(path.join(HERE, ".claude-plugin", "marketplace.json"), market);
  ok(".claude-plugin/marketplace.json regenerated");
}

// Maintainer: bump pinned refs to upstream HEAD
function cmdUpdateLock() {
  for (const s of BUNDLE.skills) {
    const r = run("git", ["ls-remote", `https://github.com/${s.repo}.git`, "HEAD"], { quiet: true });
    const sha = r.out.split(/\s+/)[0];
    if (r.code === 0 && sha) { if (sha !== s.ref) ok(`${s.id}: ${s.ref.slice(0, 7)} → ${sha.slice(0, 7)}`); s.ref = sha; }
    else fail(`${s.id}: could not resolve HEAD`);
  }
  writeJSON(path.join(HERE, "bundle.json"), BUNDLE);
  log(dim("Review upstream changes, then run `node install.mjs sync` and test before tagging a release."));
}

function help() {
  log(`
${bold("SkillForge")} — Superpowers + Unslop + Graphify + Impeccable + REA in one install

${bold("Usage")}  npx github:${BUNDLE.marketplace} [command] [options]

${bold("Commands")}
  install      (default) add the bundle to a project
  tools        only add runtime pieces (graphify CLI, REA MCP, CLAUDE.md) — use after \`npx skills add\`
  doctor       check prerequisites and what's installed
  uninstall    remove everything SkillForge added
  list         show bundled skills and pinned versions
  sync         ${dim("maintainer: vendor all skills into skills/ + regenerate marketplace.json")}
  update-lock  ${dim("maintainer: bump pinned refs to upstream HEAD")}

${bold("Install options")}
  --dir <path>        project folder (default: current directory)
  --mode copy         vendor skill files into .claude/skills + .mcp.json  ${dim("(default)")}
  --mode plugin       register the SkillForge marketplace in .claude/settings.json
  --only a,b          install a subset (${BUNDLE.skills.map((s) => s.id).join(", ")})
  --skip a,b          install all except these
  --latest            download upstream HEAD instead of the bundled pinned copies
  --force             overwrite skill folders not created by SkillForge
  --skip-tools        don't install the graphify Python CLI
  --no-claude-md      don't touch CLAUDE.md
  --no-gitignore      don't touch .gitignore
  --marketplace o/r   GitHub repo hosting the marketplace (plugin mode)
`);
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || (args.help || args.h ? "help" : "install");
try {
  ({ install: cmdInstall, tools: cmdTools, uninstall: cmdUninstall, doctor: cmdDoctor, list: cmdList, sync: cmdSync, "update-lock": cmdUpdateLock, help }[cmd] || (() => { help(); process.exitCode = 1; }))(args);
} catch (e) { fail(e.message); process.exitCode = 1; }
