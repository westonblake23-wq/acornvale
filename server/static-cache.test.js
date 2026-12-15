import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { start } from "./index.js";

async function tempDir() {
  return mkdtemp(path.join(tmpdir(), "acornvale-cache-"));
}

test("hashed assets stay cached and index.html does not", async () => {
  const dir = await tempDir();
  const app = await start({ port: 0, dataDir: dir });
  try {
    const page = await fetch(`http://127.0.0.1:${app.port}/`, { headers: { "accept-encoding": "br" } });
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-cache");
    assert.equal(page.headers.get("content-encoding"), "br");
    const html = await page.text();
    assert.match(html, /Acornvale/);
    assert.match(html, /importmap/);
    assert.match(html, /\/js\/app\.js\?v=[0-9a-f]{10}/);
    assert.match(html, /\/css\/app\.css\?v=[0-9a-f]{10}/);
    const csp = page.headers.get("content-security-policy");
    assert.match(csp, /sha256-zZzBH\/Sv6gUu\+tmgUWBdBES5ucRStAPO3StcetSpNLQ=/);

    const appJs = html.match(/\/js\/app\.js\?v=([0-9a-f]{10})/);
    assert.ok(appJs);
    const hashed = await fetch(`http://127.0.0.1:${app.port}${appJs[0]}`, { headers: { "accept-encoding": "gzip" } });
    assert.equal(hashed.status, 200);
    assert.equal(hashed.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(hashed.headers.get("content-encoding"), "gzip");
    const source = await hashed.text();
    assert.match(source, /serviceWorker/);

    const bare = await fetch(`http://127.0.0.1:${app.port}/js/app.js`);
    assert.equal(bare.status, 200);
    assert.equal(bare.headers.get("cache-control"), "no-cache");

    const stale = await fetch(`http://127.0.0.1:${app.port}/js/app.js?v=0000000000`);
    assert.equal(stale.status, 200);
    assert.equal(stale.headers.get("cache-control"), "no-cache");

    const worker = await fetch(`http://127.0.0.1:${app.port}/sw.js`);
    assert.equal(worker.headers.get("cache-control"), "no-cache");
    assert.match(await worker.text(), /acornvale-v75/);

    const hero = await fetch(`http://127.0.0.1:${app.port}/asset-rev.json`);
    const rev = await hero.json();
    const heroPath = "/heroes/warrior/body.webp";
    const heroRes = await fetch(`http://127.0.0.1:${app.port}${heroPath}?v=${rev[heroPath]}`, {
      headers: { "accept-encoding": "br, gzip" },
    });
    assert.equal(heroRes.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(heroRes.headers.get("content-encoding"), null);

    const css = html.match(/\/css\/app\.css\?v=([0-9a-f]{10})/);
    const cssRes = await fetch(`http://127.0.0.1:${app.port}${css[0]}`);
    const cssText = await cssRes.text();
    assert.match(cssText, /\/fonts\/fredoka-500\.woff2\?v=[0-9a-f]{10}/);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
