// Installs the bundle into a throwaway project and checks every expected SKILL.md exists, then uninstalls.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "skillforge-smoke-"));
const sf = (...a) => spawnSync(process.execPath, [path.join(root, "install.mjs"), ...a, "--dir", dir, "--skip-tools"], { encoding: "utf8" });

let r = sf("install");
if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
const lock = JSON.parse(fs.readFileSync(path.join(dir, ".claude", "skillforge.lock.json"), "utf8"));
const expected = ["superpowers", "unslop", "graphify", "impeccable", "rea", "skillforge"];
let bad = 0;
for (const id of expected) {
  const paths = lock.skills[id]?.paths || [];
  const okAll = paths.length && paths.every((p) => fs.existsSync(path.join(dir, p, "SKILL.md")));
  console.log(`${okAll ? "ok  " : "FAIL"} ${id} (${paths.length})`);
  if (!okAll) bad++;
}
const mcp = JSON.parse(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8"));
if (!mcp.mcpServers?.rea) { console.log("FAIL rea MCP"); bad++; } else console.log("ok   rea MCP");
r = sf("uninstall");
const left = fs.readdirSync(dir);
if (left.length) { console.log("FAIL leftovers:", left); bad++; } else console.log("ok   clean uninstall");
fs.rmSync(dir, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
