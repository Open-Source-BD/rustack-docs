#!/usr/bin/env node
// Usage: node scripts/measure-perf.mjs [--label <name>] [--with-playground]
// Measures bundle sizes from out/ and Lighthouse (mobile, median of 3) against
// `npx serve out -l 4000`, prints a Markdown table and appends it to
// docs/superpowers/specs/perf-baseline.md under "## <label>".
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "out");
const REPORT = join(ROOT, "docs/superpowers/specs/perf-baseline.md");
const PORT = 4000;
const RUNS = 3;
const LIGHTHOUSE = "lighthouse@13.7.0"; // pinned so runs are comparable
const WITH_PLAYGROUND = process.argv.includes("--with-playground");
const PAGES = ["/en/", "/en/docs/axum/routing/", "/bn/docs/tutorial/crud/", ...(WITH_PLAYGROUND ? ["/en/playground/"] : [])];

const argIdx = process.argv.indexOf("--label");
const label = argIdx > -1 && process.argv[argIdx + 1] ? process.argv[argIdx + 1] : "run";

if (!process.env.CHROME_PATH && existsSync("/Applications/Google Chrome.app")) {
  process.env.CHROME_PATH = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const kb = (n) => (n / 1024).toFixed(1);

function readAsset(url) {
  const p = join(OUT, decodeURIComponent(url.split("?")[0]));
  return existsSync(p) ? readFileSync(p) : null;
}

function bundleSizes(page) {
  const html = readFileSync(join(OUT, page, "index.html"));
  const text = html.toString("utf8");
  const js = new Set();
  const css = new Set();
  for (const m of text.matchAll(/<script\b[^>]*\bsrc="(\/_next\/[^"]+)"/g)) js.add(m[1]);
  for (const m of text.matchAll(/<link\b[^>]*>/g)) {
    const tag = m[0];
    const href = /href="(\/_next\/[^"]+)"/.exec(tag);
    if (href && /rel="stylesheet"/.test(tag)) css.add(href[1]);
  }
  const sum = (set) => {
    let raw = 0, gz = 0;
    for (const u of set) {
      const b = readAsset(u);
      if (!b) continue;
      raw += b.length;
      gz += gzipSync(b).length;
    }
    return { raw, gz };
  };
  return { htmlGz: gzipSync(html).length, js: sum(js), css: sum(css) };
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://localhost:${PORT}/en/`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("serve did not start");
}

function lighthouse(url) {
  const r = spawnSync(
    "npx",
    ["-y", LIGHTHOUSE, url, "--form-factor=mobile", "--only-categories=performance",
      "--output=json", "--quiet", "--chrome-flags=--headless=new"],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, env: process.env },
  );
  if (r.status !== 0) throw new Error(`lighthouse failed for ${url}: ${r.stderr}`);
  const j = JSON.parse(r.stdout);
  const a = j.audits;
  return {
    score: Math.round(j.categories.performance.score * 100),
    lcp: a["largest-contentful-paint"].numericValue,
    tbt: a["total-blocking-time"].numericValue,
    cls: a["cumulative-layout-shift"].numericValue,
    transfer: a["total-byte-weight"].numericValue,
  };
}

const rows = [];
const portBusy = await new Promise((res) => {
  const c = net.connect(PORT, "127.0.0.1");
  c.on("connect", () => { c.destroy(); res(true); });
  c.on("error", () => res(false));
});
if (portBusy) {
  console.error(`Port ${PORT} is already in use; stop the other server and retry.`);
  process.exit(1);
}
const server = spawn("npx", ["serve", "out", "-l", String(PORT)], {
  cwd: ROOT, stdio: "ignore", detached: true,
});
const killServer = () => {
  try { process.kill(-server.pid, "SIGKILL"); } catch {}
};
process.on("exit", killServer);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(1));

try {
  await waitForServer();
  for (const page of PAGES) {
    const sizes = bundleSizes(page);
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(lighthouse(`http://localhost:${PORT}${page}`));
    const m = (k) => median(runs.map((r) => r[k]));
    rows.push({
      page, ...sizes,
      score: m("score"), lcp: m("lcp"), tbt: m("tbt"), cls: m("cls"), transfer: m("transfer"),
    });
    console.error(`done ${page}`);
  }
} finally {
  killServer();
}

const header =
  "| Page | HTML gz (KB) | JS raw (KB) | JS gz (KB) | CSS gz (KB) | Score | LCP (s) | TBT (ms) | CLS | Transfer (KB) |\n" +
  "|---|---|---|---|---|---|---|---|---|---|";
const lines = rows.map((r) =>
  `| ${r.page} | ${kb(r.htmlGz)} | ${kb(r.js.raw)} | ${kb(r.js.gz)} | ${kb(r.css.gz)} | ${r.score} | ${(r.lcp / 1000).toFixed(2)} | ${Math.round(r.tbt)} | ${r.cls.toFixed(3)} | ${kb(r.transfer)} |`,
);
const table = `${header}\n${lines.join("\n")}\n`;
console.log(`## ${label}\n\n${table}`);

mkdirSync(dirname(REPORT), { recursive: true });
appendFileSync(REPORT, `\n## ${label}\n\nMobile, median of ${RUNS} runs, ${new Date().toISOString().slice(0, 10)}.\n\n${table}`);
