/* shot_ladybug.js — 出图：暗夜荧光 · 荧光瓢虫（卡片页 / 实机爬行 / 点中星爆）
   用法：NODE_PATH=/Users/lipeng/node_modules node test/shot_ladybug.js
*/
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const OUT = "/tmp/ladybug-shots";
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

  // 1) 二级玩法卡：现在应有两张（暗夜荧光 / 荧光瓢虫）
  await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");
    G.config.targetType = "pool";
    G.config.ffMode = "ff-ladybug";
    G.openModePick("pool");
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, "card.png") });
  const cards = await page.evaluate(() => {
    const G = window.G;
    return G.bgPickList().map(c => c.key);
  });
  console.log("cards:", cards.join(","));

  // 2) 实机：瓢虫在枯叶地上爬
  await page.evaluate(() => {
    const G = window.G;
    G.config.targetType = "pool";
    G.config.ffMode = "ff-ladybug";
    G.config.preyCount = 1;
    G.config.duration = 60;
    G.startGame();
    G.session.counting = false;
    G.session.running = true;
    G.switchScreen("playing");
  });
  await page.waitForTimeout(900);
  const info = await page.evaluate(() => {
    const G = window.G, p = G.preys[0];
    return {
      n: G.preys.length,
      species: p && p.species,
      mulch: !!(G.scene && G.scene.ffLadybug),
      sc: p && p.sc,
      x: p && Math.round(p.x), y: p && Math.round(p.y),
      spd: p && Math.round(p.spd || 0)
    };
  });
  console.log("state:", JSON.stringify(info));
  await page.screenshot({ path: path.join(OUT, "play.png") });

  // 把瓢虫挪到画面中间偏左，方便看细节
  await page.evaluate(() => {
    const G = window.G, b = G.bounds(), p = G.preys[0];
    p.x = b.x + b.w * 0.34; p.y = b.y + b.h * 0.52;
    p.driftAng = Math.PI * 0.5; p.pauseT = 0; p.fade = 1;
  });
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(OUT, "play-mid.png") });

  // 3) 点中：彩色星星 + 暖橙闪光
  await page.evaluate(() => {
    const G = window.G, p = G.preys[0];
    G.onHit(p.x, p.y, p);
  });
  await page.waitForTimeout(70);
  await page.screenshot({ path: path.join(OUT, "hit.png") });
  await page.waitForTimeout(160);
  await page.screenshot({ path: path.join(OUT, "hit2.png") });

  console.log("errors:", errs.length ? errs.join(" | ") : "none");

  // 4) 平板尺寸 + 三只瓢虫：检查布局与光晕叠加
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
    G.config.targetType = "pool"; G.config.ffMode = "ff-ladybug";
    G.config.preyCount = 3; G.config.ffCount = 3; G.config.duration = 60;
    G.startGame(); G.session.counting = false; G.session.running = true;
    G.switchScreen("playing");
  });
  await page2.waitForTimeout(900);
  await page2.evaluate(() => {
    const G = window.G, b = G.bounds();
    const lay = [[.22, .42], [.5, .6], [.76, .36]];
    G.preys.forEach((p, i) => {
      p.x = b.x + lay[i][0] * b.w; p.y = b.y + lay[i][1] * b.h;
      p.driftAng = -Math.PI / 2 + i * 0.9; p.fade = 1; p.pauseT = 0;
    });
  });
  await page2.waitForTimeout(100);
  await page2.screenshot({ path: path.join(OUT, "tablet-3.png") });
  await browser.close();
})();
