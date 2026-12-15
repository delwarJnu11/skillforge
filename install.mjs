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

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.quiet ? "pipe" : "inherit", encoding: "utf8", shell: IS_WIN && opts.shell, ...opts });
  return { code: r.status ?? (r.error ? 127 : 1), out: (r.stdout || "").trim(), err: (r.stderr || "").trim() };
}
const has = (cmd) => run(cmd, ["--version"], { quiet: true, shell: true }).code === 0;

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

function installCopy(spec, srcRoot, skillsDir, lock, force, root) {
  const placed = [];
  for (const { src, name, include } of expandCopies(spec, srcRoot)) {
    if (!fs.existsSync(path.join(src, "SKILL.md"))) { fail(`${spec.id}: ${rel(srcRoot, src)} has no SKILL.md (upstream layout changed?)`); continue; }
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
  const tries = [
    ["uv", ["tool", "install", pkg]],
    ["pipx", ["install", pkg]],
    [IS_WIN ? "python" : "python3", ["-m", "pip", "install", "--user", pkg]],
  ];
  for (const [cmd, args] of tries) {
    if (!has(cmd)) continue;
    log(dim(`    $ ${cmd} ${args.join(" ")}`));
    if (run(cmd, args, { quiet: true, shell: true }).code === 0) return ok(`installed ${pkg} via ${cmd}`);
  }
  warn(`could not install ${pkg}. Install uv (https://docs.astral.sh/uv/) then: uv tool install ${pkg}`);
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
    const mcp = {};
    try {
      for (const id of ids) {
        const spec = BUNDLE.skills.find((s) => s.id === id);
        log(bold(spec.title) + dim(`  ${spec.repo}`));
        let src;
        try { src = fetchRepo(spec.repo, args.latest ? "HEAD" : spec.ref, tmp); }
        catch (e) { fail(e.message); continue; }
        const placed = installCopy(spec, src.dir, skillsDir, lock, !!args.force, root);
        placed.forEach((p) => ok(p));
        lock.skills[id] = { repo: spec.repo, ref: src.sha, license: spec.license, paths: placed };
        if (spec.mcp) { Object.assign(mcp, spec.mcp); ok(`.mcp.json ← ${Object.keys(spec.mcp).join(", ")} MCP server`); }
        if (spec.tool) installPythonTool(spec.tool, args);
        for (const r of spec.requires || []) if (![r.cmd, ...(r.alt || [])].some(has)) warn(`${r.cmd} not found — needed for ${r.why}${r.optional ? " (optional)" : ""}`);
      }
      // router skill ships inside this package
      const rdst = path.join(skillsDir, BUNDLE.router.to);
      fs.rmSync(rdst, { recursive: true, force: true });
      copyDir(path.join(HERE, BUNDLE.router.from), rdst);
      lock.skills[BUNDLE.router.id] = { repo: BUNDLE.marketplace, ref: BUNDLE.version, paths: [rel(root, rdst)] };
      log(bold("Router")); ok(rel(root, rdst));
      if (Object.keys(mcp).length) { mergeMcp(root, mcp); lock.mcp = [...new Set([...(lock.mcp || []), ...Object.keys(mcp)])]; }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }

  const allIds = mode === "plugin" ? ids : Object.keys(lock.skills).filter((k) => k !== BUNDLE.router.id);
  if (!args["no-claude-md"]) { writeClaudeMd(root, allIds); ok("CLAUDE.md ← SkillForge routing block"); }
  lock.version = BUNDLE.version; lock.mode = mode; lock.installedAt = new Date().toISOString();
  writeJSON(lockPath, lock);
  log(`\n${green("Done.")} Restart Claude Code in this folder, then try: ${cyan("/graphify .")}  ${cyan("/impeccable init")}  ${cyan("/unslop cleanup README.md")}`);
  log(dim("Commit .claude/, .mcp.json and CLAUDE.md so everyone on the project gets the same skills.\n"));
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
  for (const t of ["git", "uv", "python3", "graphify", "npx"]) has(t) ? ok(t) : warn(`${t} not found`);
  if (!lock) return warn("SkillForge not installed in this folder");
  log(dim(`\n  mode ${lock.mode}, installed ${lock.installedAt}`));
  for (const [id, s] of Object.entries(lock.skills)) {
    const missing = (s.paths || []).filter((p) => !fs.existsSync(path.join(root, p, "SKILL.md")));
    missing.length ? fail(`${id}: missing ${missing.join(", ")}`) : ok(`${id} (${(s.paths || []).length} skill dir${(s.paths || []).length === 1 ? "" : "s"}) @ ${String(s.ref).slice(0, 10)}`);
  }
  const mcp = readJSON(path.join(root, ".mcp.json"), {}).mcpServers || {};
  for (const k of lock.mcp || []) mcp[k] ? ok(`MCP server "${k}" configured`) : fail(`MCP server "${k}" missing from .mcp.json`);
  log("");
}

function cmdList() {
  log(bold("\nSkillForge bundle\n"));
  for (const s of BUNDLE.skills) log(`  ${cyan(s.id.padEnd(12))} ${s.title.padEnd(34)} ${dim(s.repo + "@" + s.ref.slice(0, 7) + "  " + s.license)}`);
  log("");
}

// Maintainer: vendor Unslop for plugin mode + regenerate marketplace.json from bundle.json
function cmdSync(args) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skillforge-sync-"));
  try {
    const un = BUNDLE.skills.find((s) => s.id === "unslop");
    const src = fetchRepo(un.repo, args.latest ? "HEAD" : un.ref, tmp);
    const dst = path.join(HERE, "plugins", "unslop", "skills", "unslop");
    fs.rmSync(dst, { recursive: true, force: true });
    copyDir(src.dir, dst, un.copy[0].include);
    ok(`vendored unslop @ ${src.sha.slice(0, 10)} → plugins/unslop/skills/unslop`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const owner = BUNDLE.marketplace.split("/")[0];
  const market = {
    $schema: "https://anthropic.com/claude-code/marketplace.schema.json",
    name: "skillforge",
    owner: { name: owner, url: `https://github.com/${owner}` },
    metadata: { description: "One marketplace for Superpowers, Unslop, Graphify, Impeccable and REA, plus a router skill that ties them together.", version: BUNDLE.version },
    plugins: [
      { name: "skillforge", source: "./plugins/skillforge", description: "Router: when to use which bundled skill.", version: BUNDLE.version, category: "productivity" },
      ...BUNDLE.skills.map((s) => ({ name: s.plugin.name, source: s.plugin.source?.source === "github" ? { ...s.plugin.source, sha: s.ref } : s.plugin.source, description: `${s.title} — upstream ${s.repo} (${s.license})`, homepage: `https://github.com/${s.repo}` })),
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
  doctor       check prerequisites and what's installed
  uninstall    remove everything SkillForge added
  list         show bundled skills and pinned versions
  sync         ${dim("maintainer: vendor unslop + regenerate marketplace.json")}
  update-lock  ${dim("maintainer: bump pinned refs to upstream HEAD")}

${bold("Install options")}
  --dir <path>        project folder (default: current directory)
  --mode copy         vendor skill files into .claude/skills + .mcp.json  ${dim("(default)")}
  --mode plugin       register the SkillForge marketplace in .claude/settings.json
  --only a,b          install a subset (${BUNDLE.skills.map((s) => s.id).join(", ")})
  --skip a,b          install all except these
  --latest            use upstream HEAD instead of pinned refs
  --force             overwrite skill folders not created by SkillForge
  --skip-tools        don't install the graphify Python CLI
  --no-claude-md      don't touch CLAUDE.md
  --marketplace o/r   GitHub repo hosting the marketplace (plugin mode)
`);
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || (args.help || args.h ? "help" : "install");
try {
  ({ install: cmdInstall, uninstall: cmdUninstall, doctor: cmdDoctor, list: cmdList, sync: cmdSync, "update-lock": cmdUpdateLock, help }[cmd] || (() => { help(); process.exitCode = 1; }))(args);
} catch (e) { fail(e.message); process.exitCode = 1; }
