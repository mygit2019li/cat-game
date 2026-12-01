/* probe_firefly.js — 暗夜荧光三张卡的一致性探针
  ① ff-walk（荧光小虫）：移动音用新设计的 firefly-move.wav 循环，不叠瓢虫/兔子的实录循环
  ② ff-walk 命中：与兔子同款——大簇星星 + 暖光冲击波 + rabbit1-hit.wav
  ③ 体型：兔子/瓢虫视觉比小虫小 40%（0.69 / 0.78），命中盒不小于视觉半径
  ④ 手机（844×390）与平板（1024×768）两档都成立
   用法：NODE_PATH=/Users/lipeng/node_modules node test/probe_firefly.js
*/
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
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

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (extra ? " :: " + extra : "")); }
};

async function openPage(browser, sys, errs) {
  const page = await browser.newPage({ viewport: { width: sys.windowWidth, height: sys.windowHeight } });
  page.on("pageerror", e => errs.push("pageerror: " + e.message));
  await page.goto("file://" + path.join(ROOT, "test/harness.html"));
  await page.evaluate(s => { window.__sysInfo = s; }, sys);
  await page.evaluate(m => Object.assign(window.__MODULES__, m), modules);
  await page.evaluate(WX_MOCK);
  await page.evaluate(() => window.require("./game.js"));
  await page.waitForTimeout(300);
  return page;
}

async function startMode(page, mode, count) {
  await page.evaluate(({ mode, count }) => {
    const G = window.G;
    G.config.targetType = "pool"; G.config.ffMode = mode; G.config.difficulty = "normal";
    G.config.preyCount = count; G.config.duration = 60;
    G.startGame(); G.session.counting = false; G.session.running = true; G.switchScreen("playing");
  }, { mode, count });
  await page.waitForTimeout(500);
}

(async () => {
  const browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const errs = [];
  const phone = { windowWidth: 844, windowHeight: 390, pixelRatio: 2, safeArea: { left: 47, top: 0, right: 797, bottom: 369 } };
  const tablet = { windowWidth: 1024, windowHeight: 768, pixelRatio: 2, safeArea: { left: 0, top: 0, right: 1024, bottom: 768 } };

  /* ---------- 手机：ff-walk 的移动音 / 命中 ---------- */
  const page = await openPage(browser, phone, errs);
  await startMode(page, "ff-walk", 3);
  const loop = await page.evaluate(() => {
    const G = window.G, req = [];
    const orig = G.platform.loopSfx;
    G.platform.loopSfx = (src) => { req.push(src); return null; };
    G.stopFireflyMoveLoop(); G.stopLadybugLoop(); G.stopRabbitLoop();
    G.updateFireflyMoveLoop(); G.updateLadybugLoop(); G.updateRabbitLoop();
    G.platform.loopSfx = orig;
    return { req, n: G.preys.length, S: G.platform.S };
  });
  check("小虫移动音用新设计的 firefly-move.wav 循环", loop.req.indexOf("assets/sfx/firefly-move.wav") >= 0, JSON.stringify(loop));
  check("小虫模式不叠瓢虫/兔子实录循环", loop.req.every(s => !/ladybug-appear|rabbit1-run/.test(s)), JSON.stringify(loop.req));

  const hit = await page.evaluate(() => {
    const G = window.G, p = G.preys[0];
    const played = [];
    const origSfx = G.platform.sfx;
    G.platform.sfx = (src, vol) => { played.push(src); return true; };
    G.fx.clear();
    const before = G.session.hits;
    G.onHit(p.x, p.y, p);
    G.platform.sfx = origSfx;
    const drops = (G.fx.droplets || []).filter(d => d.star);
    return {
      played, scored: G.session.hits > before,
      stars: drops.length, maxR: Math.max(...drops.map(d => d.r)),
      waves: (G.fx.shockwaves || []).length, flash: G.fx.flash || 0, sc: p.sc
    };
  });
  check("小虫命中计分", hit.scored, JSON.stringify(hit));
  check("小虫命中音与兔子同款（rabbit1-hit.wav）", hit.played.indexOf("assets/sfx/rabbit1-hit.wav") >= 0, JSON.stringify(hit.played));
  check("小虫命中炸出兔子同款大簇星星（≥40 颗、含大星）", hit.stars >= 40 && hit.maxR >= 18, JSON.stringify(hit));
  check("小虫命中有暖光冲击波 + 闪光", hit.waves >= 1 && hit.flash >= 0.15, JSON.stringify(hit));

  /* ---------- 手机：体型比例与命中盒 ---------- */
  async function sizeInfo(page, mode) {
    await startMode(page, mode, 1);
    return page.evaluate(() => {
      const G = window.G, p = G.preys[0];
      const R = 42 * p.sc;                                  // 兔子/瓢虫绘制半径（draw.js）
      const edge = 0.92 * R;                               // 视觉边缘内侧一点必须可命中
      return { S: G.platform.S, sc: p.sc, hitScale: p.hitScale, R,
        hitEdge: p.hittable(p.x + edge, p.y), hitOut: p.hittable(p.x + R * 1.5, p.y) };
    });
  }
  await startMode(page, "ff-walk", 1);
  const base = await page.evaluate(() => ({ sc: window.G.preys[0].sc }));
  const rb = await sizeInfo(page, "ff-rabbit");
  const lb = await sizeInfo(page, "ff-ladybug");
  const ratioR = rb.sc / base.sc, ratioL = lb.sc / base.sc;
  check("手机：兔子体型 = 小虫的 65%（较原 1.15 缩小 40%，小虫 1.06）", Math.abs(ratioR - 0.651) < 0.01, "ratio=" + ratioR.toFixed(3) + " S=" + rb.S);
  check("手机：瓢虫体型 = 小虫的 74%（较原 1.30 缩小 40%）", Math.abs(ratioL - 0.736) < 0.01, "ratio=" + ratioL.toFixed(3) + " S=" + lb.S);
  check("手机：兔子/瓢虫视觉边缘可命中、外 1.5 倍不可", rb.hitEdge && !rb.hitOut && lb.hitEdge && !lb.hitOut,
    JSON.stringify({ rb, lb }));
  check("手机：运行期无 JS 报错", errs.length === 0, errs.join(" | "));

  /* ---------- 平板 1024×768 ---------- */
  const errs2 = [];
  const page2 = await openPage(browser, tablet, errs2);
  await startMode(page2, "ff-walk", 1);
  const base2 = await page2.evaluate(() => ({ sc: window.G.preys[0].sc }));
  const rb2 = await sizeInfo(page2, "ff-rabbit");
  const lb2 = await sizeInfo(page2, "ff-ladybug");
  check("平板：兔子/瓢虫体型比例不变（65% / 74%）",
    Math.abs(rb2.sc / base2.sc - 0.651) < 0.01 && Math.abs(lb2.sc / base2.sc - 0.736) < 0.01,
    JSON.stringify({ S: rb2.S, r: (rb2.sc / base2.sc).toFixed(3), l: (lb2.sc / base2.sc).toFixed(3) }));
  check("平板：兔子/瓢虫视觉边缘可命中", rb2.hitEdge && lb2.hitEdge, JSON.stringify({ rb2, lb2 }));
  check("平板：大屏整体放大系数在 1–1.7 之间（slim 不生效）", rb2.S > 1.15 && rb2.sc <= 0.69 * 1.7 * 1.01, JSON.stringify(rb2));
  check("平板：运行期无 JS 报错", errs2.length === 0, errs2.join(" | "));

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
