import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { start } from "./index.js";

const CHROME = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((file) => existsSync(file));

// The hud refreshes on every server tick. The Class Master list used to be rebuilt on each one,
// swapping the Switch buttons out from under a finger mid-tap. Skips when no Chrome is installed.
test("class master buttons stay put between ticks and Switch works", { skip: !CHROME, timeout: 90000 }, async () => {
  const { default: puppeteer } = await import("puppeteer-core");
  const dataDir = await mkdtemp(path.join(tmpdir(), "acv-class-"));
  const game = await start({ port: 0, dataDir });
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox"], headless: "new" });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.evaluateOnNewDocument(() => {
      const Real = window.WebSocket;
      window.WebSocket = function (...args) {
        const socket = new Real(...args);
        window.__ws = socket;
        return socket;
      };
      window.WebSocket.prototype = Real.prototype;
      Object.assign(window.WebSocket, { OPEN: 1, CONNECTING: 0, CLOSING: 2, CLOSED: 3 });
    });
    await page.goto("http://127.0.0.1:" + game.port + "/", { waitUntil: "networkidle2" });
    await wait(1500);
    await page.mouse.click(195, 700);
    await wait(800);
    await page.click("#tab-register");
    await page.type("#name", "Switcher" + Math.floor(Math.random() * 10000));
    await page.type("#password", "switch-" + Math.random().toString(36).slice(2));
    await page.evaluate(() => document.getElementById("login-btn").click());
    await wait(2500);
    await page.click("#job-grid button.job");
    await wait(2500);
    if (await page.$eval("#screen-look", (node) => !node.classList.contains("hidden")).catch(() => false)) {
      await page.click("#look-done");
      await wait(1500);
    }
    await page.evaluate(() => window.__ws.send(JSON.stringify({ t: "zone", id: "guild" })));
    await wait(2500);
    const right = await (await page.$("#btn-right")).boundingBox();
    await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
    await page.mouse.down();
    await wait(2200);
    await page.mouse.up();
    await wait(600);
    await page.tap("#btn-npc");
    await wait(600);
    await page.evaluate(() => {
      window.__rebuilds = 0;
      new MutationObserver((list) => {
        window.__rebuilds += list.filter((entry) => entry.addedNodes.length).length;
      }).observe(document.getElementById("class-list"), { childList: true });
    });
    await wait(1500);
    assert.equal(await page.evaluate(() => window.__rebuilds), 0, "the class list was rebuilt while idle");
    const button = await page.$("#class-list button.primary");
    const box = await button.boundingBox();
    await page.touchscreen.touchStart(box.x + box.width / 2, box.y + box.height / 2);
    await wait(150);
    await page.touchscreen.touchEnd();
    await wait(1200);
    assert.match(await page.$eval("#who", (node) => node.textContent), /Mage/);
    // The Hero tab must not offer any way to switch class; only the Class Master does.
    await page.tap("#class-close");
    await wait(400);
    await page.evaluate(() => {
      document.querySelector('nav button')?.click();
    });
    await wait(500);
    await page.evaluate(() => document.querySelector('.menu-grid button[data-tab="hero"]')?.click());
    await wait(600);
    const heroSwitch = await page.evaluate(() => {
      const panel = document.getElementById("panel-hero") || document.querySelector('[id*="hero"]');
      const scope = document.getElementById("sheet") || document.body;
      return {
        switchRows: scope.querySelectorAll(".switch-row, .switch").length,
        classButtons: [...scope.querySelectorAll("button")].filter((b) => /^(Warrior|Mage|Archer|Thief)\b/.test(b.textContent.trim()) || b.textContent.trim() === "Switch").length,
        panel: !!panel,
      };
    });
    assert.equal(heroSwitch.switchRows, 0, "Hero menu still has the class switch list");
    assert.equal(heroSwitch.classButtons, 0, "Hero menu still has class switch buttons");
  } finally {
    await browser.close();
    await game.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
