import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { start } from "../server/index.js";
import { SAVE_NAME } from "../server/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shots = path.join(root, "docs", "screenshots");
const dataDir = path.join(root, "data", "shot");

async function phone(browser) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => console.error("pageerror", error));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error("console", msg.text());
  });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setUserAgent(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  );
  return page;
}

async function signIn(page, url, name, pin, job) {
  await page.goto(url, { waitUntil: "networkidle0" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate((hero, code) => {
    document.getElementById("tab-register").click();
    document.getElementById("name").value = hero;
    document.getElementById("password").value = `vale-${code}-ok`;
    document.getElementById("login-form").requestSubmit();
  }, name, pin);
  await page.waitForFunction(() => {
    const jobScreen = document.getElementById("screen-job");
    const game = document.getElementById("screen-game");
    return (jobScreen && !jobScreen.classList.contains("hidden") && document.querySelector(".job"))
      || (game && !game.classList.contains("hidden"));
  }, { timeout: 8000 });
  const needsJob = await page.evaluate(() => !document.getElementById("screen-job").classList.contains("hidden"));
  if (needsJob) {
    await page.evaluate((wanted) => {
      const button = [...document.querySelectorAll("#screen-job .job")].find((node) => node.innerText.startsWith(wanted));
      button.click();
    }, job);
  }
  await page.waitForFunction(() => !document.getElementById("screen-game").classList.contains("hidden"));
  await page.waitForFunction(() => document.getElementById("stage-wrap").dataset.monster, { timeout: 10000 });
  await page.waitForFunction(() => /for \d+/.test(document.getElementById("combat-log").textContent), { timeout: 10000 });
}

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/usr/bin/google-chrome",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars"],
});
browser.on("disconnected", () => console.log("browser disconnected"));

await mkdir(shots, { recursive: true });
let app = await start({ port: 8791, dataDir });
const url = `http://127.0.0.1:${app.port}/`;

async function hold(page, id, ms) {
  await page.evaluate((buttonId) => {
    document.getElementById(buttonId).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
  }, id);
  await new Promise((resolve) => setTimeout(resolve, ms));
  await page.evaluate((buttonId) => {
    document.getElementById(buttonId).dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  }, id);
}

try {
  const lakai = await phone(browser);
  console.log("signing in Lakai");
  await signIn(lakai, url, "Lakai", "1234", "Warrior");
  await lakai.waitForFunction(() => Number(document.getElementById("stage-wrap").dataset.mobs) >= 4);
  await lakai.evaluate(() => {
    if (document.getElementById("stage-wrap").dataset.auto === "1") document.getElementById("btn-auto").click();
  });
  await hold(lakai, "btn-right", 700);
  await hold(lakai, "btn-jump", 80);
  await hold(lakai, "btn-attack", 200);
  await lakai.screenshot({ path: path.join(shots, "phone-manual.png") });
  console.log("manual shot");

  await lakai.evaluate(() => document.getElementById("btn-auto").click());
  await lakai.waitForFunction(() => document.getElementById("stage-wrap").dataset.auto === "1");
  await new Promise((resolve) => setTimeout(resolve, 1200));
  await lakai.screenshot({ path: path.join(shots, "phone-auto.png") });
  console.log("auto shot");

  const pip = await phone(browser);
  console.log("signing in Pip");
  await signIn(pip, url, "Pip", "5678", "Archer");
  await lakai.waitForFunction(() => document.getElementById("presence").textContent.includes("Pip"));
  await lakai.evaluate(() => document.querySelector('nav button[data-tab="social"]').click());
  await pip.evaluate(() => {
    const input = document.getElementById("chat-input");
    input.value = "hi from the orchard";
    document.getElementById("chat-form").requestSubmit();
  });
  await lakai.waitForFunction(() => document.getElementById("chat-log").textContent.includes("hi from the orchard"));
  await new Promise((resolve) => setTimeout(resolve, 600));
  await lakai.screenshot({ path: path.join(shots, "phone-two-players.png") });
  console.log("two player shot");

  await lakai.waitForFunction(() => document.getElementById("stage-wrap").dataset.boss, { timeout: 20000 });
  await hold(lakai, "btn-right", 900);
  await hold(lakai, "btn-attack", 400);
  await lakai.screenshot({ path: path.join(shots, "phone-boss.png") });
  console.log("boss shot", await lakai.evaluate(() => document.getElementById("stage-wrap").dataset.boss));

  const moth = await phone(browser);
  await signIn(moth, url, "Moth", "1357", "Mage");
  await moth.close();
  await lakai.close();
  await pip.close();
} finally {
  await app.close();
}

const savedPath = path.join(dataDir, SAVE_NAME);
const saved = JSON.parse(await readFile(savedPath, "utf8"));
saved.players.moth.lastSimAt = Date.now() - 2 * 60 * 60 * 1000;
await writeFile(savedPath, JSON.stringify(saved));

app = await start({ port: 8791, dataDir });
try {
  const back = await phone(browser);
  await back.goto(`http://127.0.0.1:${app.port}/`, { waitUntil: "networkidle0" });
  await back.evaluate(() => document.fonts.ready);
  await back.evaluate(() => {
    document.getElementById("name").value = "Moth";
    document.getElementById("pin").value = "1357";
    document.getElementById("login-form").requestSubmit();
  });
  await back.waitForSelector("#modal:not(.hidden)", { timeout: 10000 });
  await back.waitForFunction(() => /foes/.test(document.getElementById("away-body").textContent));
  await back.screenshot({ path: path.join(shots, "phone-away.png") });
  const summary = await back.$eval("#away-body", (node) => node.innerText);
  console.log("AWAY\n" + summary);
  await back.close();
} finally {
  await app.close();
  await browser.close();
}

console.log("Screenshots in", shots);
