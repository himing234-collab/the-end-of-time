import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE_URL = process.env.BASE_URL || "http://localhost:4173/";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-webgl"],
});

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(`[console] ${message.text()}`);
});
page.on("pageerror", (error) => errors.push(`[pageerror] ${error.message}`));

await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForTimeout(2500);
await page.click("#enter");
await page.waitForTimeout(1500);
await page.click('[data-time="pause"]');
await page.waitForTimeout(800);

const result = await page.evaluate(() => ({
  title: document.title,
  mode: window.__universe?.view.mode,
  freeze: window.__universe ? +window.__universe.uniforms.uFreeze.value.toFixed(2) : null,
  timeState: document.querySelector("#timeState span")?.textContent,
  fallback: !document.querySelector("#fallback")?.hidden,
}));

await mkdir("test-results", { recursive: true });
await page.screenshot({ path: "test-results/smoke.png" });
await browser.close();

const ok = result.mode === "observe" && result.freeze > 0.5 && result.timeState === "时间静止" && !result.fallback && errors.length === 0;
console.log(ok ? "SMOKE PASS" : "SMOKE FAIL", JSON.stringify({ ...result, errors }));
process.exit(ok ? 0 : 1);
