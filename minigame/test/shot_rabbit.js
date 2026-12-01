/* shot_rabbit.js — 出图：暗夜荧光 · 荧光兔子（卡片页 / 跑动中 / 静止 / 点中星爆 / 平板三只）
   用法：NODE_PATH=/Users/lipeng/node_modules node test/shot_rabbit.js
*/
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const OUT = "/tmp/rabbit-shots";
fs.mkdirSync(OUT, { recursive: true });
const MODS = ["./js/platform.js", "./js/config.js", "./js/rank.js", "./js/audio.js", "./js/draw.js",
  "./js/scenery.js", "./js/prey.js", "./js/ui.js", "./js/sharecard.js", "./js/ad.js", "./js/feedback.js", "./js/feeder.js", "./game.js"];
const modules = {};
for (const n of MODS) modules[n] = fs.readFileSync(path.join(ROOT, n), "utf8");
const WX_MOCK = `
  (function(){ const wx = window.wx;
    wx.shareAppMessage=()=>{}; wx.onShareAppMessage=()=>{}; wx.showShareMenu=()=>{};
    wx.showToast=()=>{}; wx.showModal=()=>{}; wx.reportAnalytics=()=>{}; wx.reportEvent=()=>{};
    HTMLCanvasElement.prototype.toTempFilePathSync=function(){return this.toDataURL("image/jpeg",0.9);};
  })();`;
const land = { windowWidth: 844, windowHeight: 390, pixelRatio: 2,
  safeArea: { left: 47, top: 0, right: 797, bottom: 369 } };

(async () => {
  const browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const errs = [];
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
  page.on("pageerror", e => { errs.push("pageerror: " + e.message); console.log("ERR " + e.message); });
  page.on("console", m => {
    const s = m.text();
    if (m.type() === "error" && !/ERR_FILE_NOT_FOUND|ERR_UNKNOWN_URL_SCHEME/.test(s)) {
      errs.push("console: " + s); console.log("CONSOLE " + s);
    }
  });
  await page.goto("file://" + path.join(ROOT, "test/harness.html"));
  await page.evaluate(s => { window.__sysInfo = s; }, land);
  await page.evaluate(m => Object.assign(window.__MODULES__, m), modules);
  await page.evaluate(WX_MOCK);
  await page.evaluate(() => window.require("./game.js"));
  await page.waitForTimeout(300);

  // 1) 二级玩法卡：翻到第三张「荧光兔子」
  await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");
    G.config.targetType = "pool";
    G.config.ffMode = "ff-rabbit";
    G.openModePick("pool");
    G.bgPick.idx = 2;
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "card.png") });
  console.log("cards:", (await page.evaluate(() => window.G.bgPickList().map(c => c.key))).join(","));

  // 2) 实机：兔子在木地板上跳
  await page.evaluate(() => {
    const G = window.G;
    G.config.targetType = "pool";
    G.config.ffMode = "ff-rabbit";
    G.config.difficulty = "normal";
    G.config.preyCount = 1;
    G.config.duration = 60;
    G.startGame();
    G.session.counting = false;
    G.session.running = true;
    G.switchScreen("playing");
  });
  // 等到它正在全速跳的时候截图（耳朵甩开 + 星尾）
  await page.waitForFunction(() => {
    const p = window.G.preys[0];
    return p && (p.spd || 0) > 120 && (p.pauseT || 0) <= 0;
  }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(320);   // 多跑一小段，让身后落下几颗星星
  await page.evaluate(() => {
    const G = window.G, b = G.bounds(), p = G.preys[0];
    if (!p) return;
    const nx = Math.min(Math.max(p.x, b.x + b.w * 0.30), b.x + b.w * 0.70);
    const ny = Math.min(Math.max(p.y, b.y + b.h * 0.30), b.y + b.h * 0.70);
    const dx = nx - p.x, dy = ny - p.y;
    (G.fx.starTrail || []).forEach(st => { st.x += dx; st.y += dy; });   // 星尾跟着兔子一起挪
    p.x = nx; p.y = ny;
  });
  await page.waitForTimeout(40);
  const info = await page.evaluate(() => {
    const G = window.G, p = G.preys[0];
    return { n: G.preys.length, species: p && p.species, wood: !!(G.scene && G.scene.ffRabbit),
      x: p && Math.round(p.x), y: p && Math.round(p.y), spd: p && Math.round(p.spd || 0),
      stars: (G.fx.starTrail || []).length, loop: !!G.rabbitLoopActive };
  });
  console.log("state:", JSON.stringify(info));
  await page.screenshot({ path: path.join(OUT, "play.png") });

  // 3) 静止：耳朵贴回身侧
  await page.evaluate(() => {
    const G = window.G, b = G.bounds(), p = G.preys[0];
    p.x = b.x + b.w * 0.5; p.y = b.y + b.h * 0.5;
    p.pauseT = 0.9; p.pauseDur = 0.9; p.spd = 0;
    G.fx.starTrail.length = 0;
  });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, "rest.png") });

  // 4) 点中：大星星 + 暖光闪
  await page.evaluate(() => {
    const G = window.G, p = G.preys[0];
    p.pauseT = 0;
    G.onHit(p.x, p.y, p);
  });
  await page.waitForTimeout(70);
  await page.screenshot({ path: path.join(OUT, "hit.png") });
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(OUT, "hit2.png") });
  console.log("errors:", errs.length ? errs.join(" | ") : "none");

  // 5) 平板尺寸 + 三只：检查布局与光晕叠加
  const page2 = await browser.newPage({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1 });
  page2.on("pageerror", e => console.log("ERR2 " + e.message));
  await page2.goto("file://" + path.join(ROOT, "test/harness.html"));
  await page2.evaluate(s => { window.__sysInfo = s; }, { windowWidth: 1024, windowHeight: 768,
    pixelRatio: 2, safeArea: { left: 0, top: 0, right: 1024, bottom: 768 } });
  await page2.evaluate(m => Object.assign(window.__MODULES__, m), modules);
  await page2.evaluate(WX_MOCK);
  await page2.evaluate(() => window.require("./game.js"));
  await page2.waitForTimeout(300);
  await page2.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");
    G.config.targetType = "pool"; G.config.ffMode = "ff-rabbit"; G.config.difficulty = "normal";
    G.config.preyCount = 3; G.config.duration = 60;
    G.startGame();
    G.session.counting = false; G.session.running = true;
    G.switchScreen("playing");
  });
  await page2.waitForTimeout(1500);
  await page2.screenshot({ path: path.join(OUT, "tablet-3.png") });
  console.log("errors2:", errs.length ? errs.join(" | ") : "none");
  await browser.close();
})();
