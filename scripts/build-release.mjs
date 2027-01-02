/**
 * pnpm release → release/asway-meeting-<waktu>/ dan zip-nya: semua yang dibutuhkan VPS (hasil build, server,
 * node_modules untuk Linux, skrip pemasangan), tanpa kode sumber dan tanpa build di VPS.
 * Cara memasangnya: deploy/vps/PANDUAN-VPS.md.
 *
 * Bisa dijalankan di Mac maupun di GitHub Actions. RELEASE_CPU=arm64 untuk VPS ARM (bawaannya x64).
 * Mode "standalone" Next tidak dipakai, karena tidak mendukung server sendiri (server.ts).
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { buildSync } from "esbuild";

const root = process.cwd();
const cpu = process.env.RELEASE_CPU || "x64";
const builtAt = new Date().toISOString();
const name = `asway-meeting-${builtAt.replace(/[-:]/g, "").replace("T", "-").slice(0, 13)}`; // 20270102-1530
const out = join(root, "release", name);
const app = join(out, "app");

function fail(message) {
  rmSync(out, { recursive: true, force: true });
  console.error(`\nDIBATALKAN: ${message}`);
  process.exit(1);
}
function run(command, args, options = {}) {
  const { status } = spawnSync(command, args, { stdio: "inherit", ...options });
  if (status !== 0) fail(`${command} ${args[0]} gagal.`);
}

/** Link diganti isi tujuannya: update-vps.sh menolak zip yang berisi link. */
function copyResolved(from, to, skip = () => false) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const [source, target] = [join(from, entry), join(to, entry)];
    if (skip(source)) continue;
    if (statSync(source).isDirectory()) copyResolved(source, target, skip);
    else copyFileSync(source, target);
  }
}
const files = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) return fail(`masih ada link: ${relative(out, path)}`);
    return entry.isDirectory() ? files(path) : [path];
  });

run("pnpm", ["exec", "next", "build"], { env: { ...process.env, APP_BUILD: builtAt } });
rmSync(out, { recursive: true, force: true });
mkdirSync(app, { recursive: true });

const build = join(root, ".next");
const unused = ["cache", "dev", "types", "trace", "trace-build", "diagnostics"].map((entry) => join(build, entry));
copyResolved(build, join(app, ".next"), (path) => unused.includes(path));
copyResolved(join(root, "public"), join(app, "public"));
const bundle = { bundle: true, platform: "node", target: "node22", packages: "external" };
buildSync({ ...bundle, entryPoints: ["server.ts"], format: "cjs", outfile: join(app, "server.js") });
buildSync({ ...bundle, entryPoints: ["next.config.ts"], format: "esm", outfile: join(app, "next.config.mjs") });

// Paket dipasang di luar repo, supaya pnpm tidak menganggapnya bagian dari workspace ini.
const stage = mkdtempSync(join(tmpdir(), "asway-release-"));
for (const file of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"]) copyFileSync(join(root, file), join(stage, file));
run(
  "pnpm",
  // "hoisted" menghasilkan node_modules rata tanpa link, seperti npm.
  ["install", "--prod", "--frozen-lockfile", "--ignore-scripts", "--config.node-linker=hoisted", "--os=linux", `--cpu=${cpu}`, "--libc=glibc"],
  { cwd: stage },
);
// Hanya dipakai saat build atau di browser (yang dibutuhkan browser sudah ada di .next), atau untuk Alpine (musl).
const buildOnly = [".bin", ".pnpm", ".modules.yaml", ".pnpm-workspace-state-v1.json", "@next", "@esbuild", "esbuild", "tsx", "lucide-react"];
const modules = join(stage, "node_modules");
copyResolved(modules, join(app, "node_modules"), (path) => /\/\.bin$|linuxmusl/.test(path) || buildOnly.some((entry) => path === join(modules, entry)));
// @next/env dibutuhkan saat berjalan; kompilernya (@next/swc-*, 100 MB lebih) tidak.
copyResolved(join(modules, "@next", "env"), join(app, "node_modules", "@next", "env"));
rmSync(stage, { recursive: true, force: true });

const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
writeFileSync(join(app, "package.json"), `${JSON.stringify({ name: "asway-meeting", version, private: true }, null, 2)}\n`);
cpSync(join(root, "deploy", "vps"), join(out, "vps"), { recursive: true });
writeFileSync(join(out, "VERSION.txt"), `${builtAt}\n`);

// Jaring pengaman: isi .env di komputer ini tidak boleh terbawa ke rilis.
const secrets = [".env", ".env.local", ".env.production", ".env.production.local"]
  .filter((file) => existsSync(join(root, file)))
  .flatMap((file) => [...readFileSync(join(root, file), "utf8").matchAll(/^([A-Z0-9_]+)=["']?([^"'\n]{12,})/gm)]);
const all = files(out);
for (const file of all) {
  if (secrets.length === 0 || statSync(file).size > 20 * 1024 * 1024) continue;
  const text = readFileSync(file, "latin1");
  const leaked = secrets.find(([, , value]) => text.includes(value));
  if (leaked) fail(`nilai ${leaked[1]} ditemukan di ${relative(out, file)}.`);
}
const foreign = all.filter((file) => file.endsWith(".node") && !file.includes(`linux-${cpu}`));
if (foreign.length) fail(`ada modul untuk sistem lain: ${foreign.map((file) => relative(out, file)).join(", ")}`);

run("zip", ["-qr", `../${name}.zip`, "."], { cwd: out });
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
console.log(`\nRilis siap: release/${name}/ (linux-${cpu}, ${all.length} file, ${mb(all.reduce((sum, file) => sum + statSync(file).size, 0))})`);
console.log(`Zip: release/${name}.zip (${mb(statSync(`${out}.zip`).size)})`);
console.log("Langkah pasang dan update: vps/PANDUAN-VPS.md di dalam rilis.\n");
