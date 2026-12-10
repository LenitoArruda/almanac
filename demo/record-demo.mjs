import { chromium } from "playwright";
import fs from "node:fs";

const BASE = "http://localhost:5174";
const OUT = process.argv[2];
const W = 1440,
  H = 900;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  recordVideo: { dir: OUT, size: { width: W, height: H } },
  colorScheme: "light",
});
const page = await ctx.newPage();

// Visible cursor + click ripple, re-injected on every navigation.
await ctx.addInitScript(() => {
  const add = () => {
    if (document.getElementById("__cur")) return;
    const s = document.createElement("style");
    s.textContent = `
      #__cur{position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;pointer-events:none;
        transform:translate(-100px,-100px);transition:transform .05s linear}
      #__cur svg{filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
      .__rip{position:fixed;z-index:2147483646;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;
        border:2px solid #e5484d;pointer-events:none;animation:__rip .55s ease-out forwards}
      @keyframes __rip{to{transform:scale(3.2);opacity:0}}`;
    document.head.appendChild(s);
    const c = document.createElement("div");
    c.id = "__cur";
    c.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l7 19 2.8-7.6L21 10.6z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
    document.body.appendChild(c);
    addEventListener(
      "mousemove",
      (e) => {
        c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
      },
      true,
    );
    addEventListener(
      "mousedown",
      (e) => {
        const r = document.createElement("div");
        r.className = "__rip";
        r.style.left = e.clientX + "px";
        r.style.top = e.clientY + "px";
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 600);
      },
      true,
    );
  };
  if (document.body) add();
  else addEventListener("DOMContentLoaded", add);
});

let cx = 40,
  cy = 40;
async function glide(x, y, steps = 28) {
  await page.mouse.move(x, y, { steps });
  cx = x;
  cy = y;
}
async function moveTo(loc, steps = 28) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await glide(b.x + Math.min(b.width / 2, 120), b.y + b.height / 2, steps);
  await sleep(250);
}
async function click(loc) {
  await moveTo(loc);
  await page.mouse.down();
  await sleep(70);
  await page.mouse.up();
  await sleep(350);
}
async function type(loc, text, delay = 38) {
  await click(loc);
  await loc.pressSequentially(text, { delay });
  await sleep(300);
}
async function scroll(y, ms = 900) {
  await page.evaluate(
    ([y, ms]) =>
      new Promise((res) => {
        const start = scrollY,
          d = y - start,
          t0 = performance.now();
        const f = (t) => {
          const p = Math.min((t - t0) / ms, 1);
          const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          scrollTo(0, start + d * e);
          p < 1 ? requestAnimationFrame(f) : res();
        };
        requestAnimationFrame(f);
      }),
    [y, ms],
  );
}

const agentsToCreate = [
  {
    name: "Support Triage",
    description: "Classifies incoming tickets and drafts a first reply",
    instructions:
      "You are a support triage assistant. Read each ticket, label it as bug, billing or question, set a priority from P1 to P3 and draft a short, friendly first reply.",
    model: null,
    temp: "0.3",
    webhook: true,
    cron: null,
  },
  {
    name: "Weekly Digest",
    description: "Summarizes the week's activity every Monday morning",
    instructions:
      "You write a concise weekly digest. Group updates by theme, highlight blockers first and end with three suggested priorities for the week ahead.",
    model: null,
    temp: "0.7",
    webhook: false,
    cron: ["0 9 * * 1", "Summarize last week and propose priorities."],
  },
];

// 1 — Landing on the agent index
await page.goto(`${BASE}/agents`, { waitUntil: "networkidle" });
await sleep(2200);
await glide(700, 420, 40);
await sleep(600);
await scroll(260, 1200);
await sleep(700);
await scroll(0, 900);
await sleep(500);

// 2 — Dark mode
await click(page.getByRole("button", { name: /Switch to dark theme/i }));
await sleep(1600);

// 3 — Filter by trigger
await click(page.getByLabel("Trigger", { exact: true }));
await page.getByLabel("Trigger", { exact: true }).selectOption("webhook");
await sleep(1500);
await page.getByLabel("Trigger", { exact: true }).selectOption("cron");
await sleep(1500);
await page.getByLabel("Trigger", { exact: true }).selectOption("all");
await sleep(600);

// 4 — Search
await type(page.getByLabel("Search agents"), "release", 120);
await sleep(1400);
await page.getByLabel("Search agents").fill("");
await sleep(600);

// 5 — Create agents
for (const a of agentsToCreate) {
  await click(page.getByRole("link", { name: /new agent|create/i }).first());
  await page.waitForURL("**/agents/new");
  await sleep(900);
  await type(page.locator("#name"), a.name);
  await type(page.locator("#description"), a.description, 22);
  await page.locator("#temperature").fill("");
  await type(page.locator("#temperature"), a.temp, 120);
  await page.locator("#status").selectOption("active");
  await sleep(500);
  await type(page.locator("#instructions"), a.instructions, 14);
  await scroll(520, 1100);
  await sleep(500);
  if (a.webhook) await click(page.getByLabel("Webhook", { exact: true }));
  if (a.cron) {
    await click(page.getByLabel("Schedule", { exact: true }));
    await type(page.locator("#cronExpression"), a.cron[0], 90);
    await type(page.locator("#cronPrompt"), a.cron[1], 24);
  }
  await sleep(700);
  await scroll(2000, 900);
  await click(page.getByRole("button", { name: /create agent|save/i }).first());
  await page.waitForURL(/\/agents\/[0-9a-f-]{36}$/);
  await sleep(2200);
  await scroll(500, 1200);
  await sleep(1200);
  await scroll(0, 800);
  await sleep(600);
}

// 6 — Back to the index to show the result
await click(page.getByRole("link", { name: "Almanac home" }));
await page.waitForURL("**/agents");
await sleep(2500);

// 7 — Light theme finale
await click(page.getByRole("button", { name: /Switch to light theme/i }));
await sleep(2500);

await ctx.close();
await browser.close();
console.log(fs.readdirSync(OUT));
