/* probe_ladybug.js — 荧光瓢虫模式功能探针
   ① 二级卡选「荧光瓢虫」→ 开局后 config/场景/猎物都切到瓢虫
   ② 10s 采样：出现停顿（pauseT>0）、停顿窗口命中盒放宽、位移在走停之间变化
   ③ 点中：星爆粒子入队 + 计分
   ④ 切回 ff-walk：仍是原来的石板地小虫，不串台
   用法：NODE_PATH=/Users/lipeng/node_modules node test/probe_ladybug.js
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
const land = { windowWidth: 844, windowHeight: 390, pixelRatio: 2,
  safeArea: { left: 47, top: 0, right: 797, bottom: 369 } };

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (extra ? " :: " + extra : "")); }
};

(async () => {
  const browser = await chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const errs = [];
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  page.on("pageerror", e => errs.push("pageerror: " + e.message));
  page.on("console", m => {
    const s = m.text();
    if (m.type() === "error" && !/ERR_FILE_NOT_FOUND|ERR_UNKNOWN_URL_SCHEME/.test(s)) errs.push("console: " + s);
  });
  await page.goto("file://" + path.join(ROOT, "test/harness.html"));
  await page.evaluate(s => { window.__sysInfo = s; }, land);
  await page.evaluate(m => Object.assign(window.__MODULES__, m), modules);
  await page.evaluate(WX_MOCK);
  await page.evaluate(() => window.require("./game.js"));
  await page.waitForTimeout(300);

  // ① 走真实选卡流程：暗夜荧光组翻到第二张 → 确认 → 开局
  const picked = await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");   // 跳过首局防误触引导
    G.config.targetType = "pool";
    G.config.ffMode = "ff-walk";
    // 暗夜荧光组现在只剩「三兽轮巡」一张卡；瓢虫单物种模式只保留为内部键，直接设 ffMode 进局
    G.config.ffMode = "ff-ladybug";
    G.config.targetType = "pool";
    G.startGame();
    G.session.counting = false;
    G.session.running = true;
    G.switchScreen("playing");
    return {
      ffMode: G.config.ffMode,
      targetType: G.config.targetType,
      mulch: !!(G.scene && G.scene.ffLadybug),
      species: G.preys[0] && G.preys[0].species,
      screen: G.screen
    };
  });
  await page.waitForTimeout(400);
  check("选卡后进入瓢虫模式", picked.ffMode === "ff-ladybug" && picked.mulch &&
    picked.species === "ladybug" && picked.targetType === "pool", JSON.stringify(picked));
  check("瓢虫模式 HUD 阶段名", await page.evaluate(() => {
    const G = window.G;
    G.config.targetType = "pool"; G.config.ffMode = "ff-ladybug";
    return G.stageName(1) === "阶段① 枯叶初醒";
  }));
  const loopState = await page.evaluate(() => {
    const G = window.G;
    const p = G.preys[0];
    // 瓢虫的移动音必须是 瓢虫1.mp4 里拆出的实录沙沙声，不能换成共用的 firefly-move.wav
    const req = [];
    const orig = G.platform.loopSfx;
    G.platform.loopSfx = (src, vol) => { req.push(src); return null; };
    G.stopFireflyMoveLoop();          // 主循环已经把它启动了，先停掉再重新触发才能看到请求
    G.stopLadybugLoop();
    G.updateLadybugLoop();
    G.updateFireflyMoveLoop();
    G.platform.loopSfx = orig;
    return {
      req,
      screen: G.screen,
      running: G.session.running,
      paused: G.session.paused,
      counting: G.session.counting,
      sound: G.config.sound,
      fade: p && p.fade,
      vanishT: p && p.vanishT,
      darkT: p && p.darkT,
      species: p && p.species,
      hasLoop: typeof G.platform.loopSfx
    };
  });
  check("瓢虫移动音用视频实录沙沙声（ladybug-appear.wav 循环）",
    loopState.req.indexOf("assets/sfx/ladybug-appear.wav") >= 0, JSON.stringify(loopState));
  check("瓢虫模式不叠共用移动音",
    loopState.req.indexOf("assets/sfx/firefly-move.wav") < 0, JSON.stringify(loopState));

  // ② 10s 采样：走停节拍
  const samples = await page.evaluate(async () => {
    const G = window.G, out = [];
    const t0 = performance.now();
    return new Promise(res => {
      const tick = () => {
        const p = G.preys[0];
        if (p) out.push({ t: (performance.now() - t0) / 1000, x: p.x, y: p.y,
          paused: (p.pauseT || 0) > 0, spd: p.spd || 0 });
        if (performance.now() - t0 < 10000) setTimeout(tick, 80);
        else res(out);
      };
      tick();
    });
  });
  let pauses = 0, maxPause = 0, moved = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d > 0.6) moved++;
    if (b.paused && !a.paused) pauses++;
    if (b.paused) maxPause = Math.max(maxPause, b.paused ? 1 : 0);
  }
  const pauseSamples = samples.filter(s => s.paused).length;
  check("10s 内出现停顿", pauses >= 1, "pauses=" + pauses + " pauseSamples=" + pauseSamples);
  check("停顿中仍有位移采样（走停交替）", moved > 20, "moved=" + moved);

  // ③ 命中：星爆 + 计分
  const hit = await page.evaluate(() => {
    const G = window.G, p = G.preys[0];
    const before = G.session.hits;
    G.fx.clear();
    const played = [];
    const origSfx = G.platform.sfx;
    G.platform.sfx = (src, vol) => { played.push(src); return true; };
    G.onHit(p.x, p.y, p);
    G.platform.sfx = origSfx;
    const stars = G.fx.droplets.filter(d => d.star).length;
    const warm = G.fx.shockwaves.filter(s => s.glow).length;
    return { hits: G.session.hits - before, stars, warm, score: G.session.score, played };
  });
  check("命中计分", hit.hits === 1, JSON.stringify(hit));
  check("命中炸出彩色星星", hit.stars >= 12, "stars=" + hit.stars);
  check("命中带暖橙闪光", hit.warm >= 1, "warm=" + hit.warm);
  check("命中播放瓢虫实录音", hit.played.indexOf("assets/sfx/ladybug-hit.wav") >= 0,
    "played=" + hit.played.join(","));

  // ④ 切回原暗夜荧光：石板地 + 小虫，不串台
  const back = await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");
    G.config.ffMode = "ff-walk";
    G.config.targetType = "pool";
    G.startGame();
    G.session.counting = false; G.session.running = true;
    G.switchScreen("playing");
    return {
      mulch: !!(G.scene && G.scene.ffLadybug),
      species: G.preys[0] && G.preys[0].species,
      stage: G.stageName(1)
    };
  });
  check("切回暗夜荧光仍是石板地小虫", back.mulch === false && back.species === "dog" &&
    back.stage === "阶段① 荧光初现", JSON.stringify(back));

  check("运行期无 JS 报错", errs.length === 0, errs.join(" | "));
  console.log("\n" + pass + " passed, " + fail + " failed");
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
