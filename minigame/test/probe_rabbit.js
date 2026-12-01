/* probe_rabbit.js — 荧光兔子模式功能探针
   ① 二级卡选「荧光兔子」→ 开局后 config/场景/猎物都切到兔子（木地板）
   ② 10s 采样：冲刺速度 ≥150px/s、出现停顿、停顿时跑动循环音停、跑动时循环音在
   ③ 跑动时身后撒星星（fx.starTrail 有粒子）
   ④ 点中：大星星爆 + 暖光闪 + 计分 + 实录命中音
   ⑤ 切回 ff-walk：仍是原来的石板地小虫，不串台
   用法：NODE_PATH=/Users/lipeng/node_modules node test/probe_rabbit.js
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

  // ① 走真实选卡流程：暗夜荧光组翻到第三张 → 确认 → 开局
  const picked = await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");   // 跳过首局防误触引导
    G.config.targetType = "pool";
    G.config.ffMode = "ff-walk";
    G.config.difficulty = "normal";                   // 速度按「适中」测：舒缓/激烈会整体乘 0.65 / 1.5
    // 暗夜荧光组现在只剩「三兽轮巡」一张卡；兔子单物种模式只保留为内部键，直接设 ffMode 进局
    G.config.ffMode = "ff-rabbit";
    G.config.targetType = "pool";
    G.startGame();
    G.session.counting = false;
    G.session.running = true;
    G.switchScreen("playing");
    return {
      ffMode: G.config.ffMode,
      targetType: G.config.targetType,
      wood: !!(G.scene && G.scene.ffRabbit),
      species: G.preys[0] && G.preys[0].species,
      screen: G.screen
    };
  });
  await page.waitForTimeout(400);
  check("选卡后进入兔子模式（木地板）", picked.ffMode === "ff-rabbit" && picked.wood &&
    picked.species === "rabbit" && picked.targetType === "pool", JSON.stringify(picked));
  check("兔子模式 HUD 阶段名", await page.evaluate(() => {
    const G = window.G;
    G.config.targetType = "pool"; G.config.ffMode = "ff-rabbit";
    return G.stageName(1) === "阶段① 木地板初醒";
  }));

  // ② 10s 采样：冲刺速度、停顿、循环音随走停开关、星尾粒子
  //    （速度按「适中」难度测：舒缓/激烈会整体乘 0.65 / 1.5）
  const samples = await page.evaluate(async () => {
    const G = window.G, out = [];
    G.stopRabbitLoop();
    const t0 = performance.now();
    return new Promise(res => {
      const tick = () => {
        const p = G.preys[0];
        G.updateRabbitLoop();
        if (p) out.push({ t: (performance.now() - t0) / 1000, x: p.x, y: p.y,
          paused: (p.pauseT || 0) > 0, spd: p.spd || 0,
          loop: !!G.rabbitLoopActive, stars: (G.fx.starTrail || []).length });
        if (performance.now() - t0 < 10000) setTimeout(tick, 80);
        else res(out);
      };
      tick();
    });
  });
  let pauses = 0, maxSpd = 0, moved = 0, loopWhileMoving = 0, loopWhilePaused = 0, maxStars = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 0.6) moved++;
    if (b.paused && !a.paused) pauses++;
    maxSpd = Math.max(maxSpd, b.spd);
    if (b.loop && b.spd > 40 && !b.paused) loopWhileMoving++;
    if (b.loop && (b.paused || b.spd < 20)) loopWhilePaused++;
    maxStars = Math.max(maxStars, b.stars);
  }
  check("10s 内出现停顿", pauses >= 1, "pauses=" + pauses);
  check("冲刺速度 ≥150px/s", maxSpd >= 150, "maxSpd=" + maxSpd.toFixed(0));
  check("走停交替有位移", moved > 20, "moved=" + moved);
  check("跑动时循环音在播（实拍咔哒声）", loopWhileMoving > 10, "loopWhileMoving=" + loopWhileMoving);
  check("停下时循环音停", loopWhilePaused === 0, "loopWhilePaused=" + loopWhilePaused);
  check("跑动时身后撒星星", maxStars >= 1, "maxStars=" + maxStars);
  // 兔子模式不叠那段共用的小虫移动音 firefly-move.wav，只用视频里的跑动声
  const sharedLoop = await page.evaluate(() => {
    const G = window.G, req = [];
    const orig = G.platform.loopSfx;
    G.platform.loopSfx = (src) => { req.push(src); return null; };
    G.stopFireflyMoveLoop();
    G.updateFireflyMoveLoop();
    G.platform.loopSfx = orig;
    return req;
  });
  check("兔子模式不叠共用移动音", sharedLoop.indexOf("assets/sfx/firefly-move.wav") < 0, "req=" + sharedLoop.join(","));

  // ③ 命中：大星星爆 + 暖光闪 + 计分 + 实录音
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
    const big = G.fx.droplets.filter(d => d.star && d.r >= 12).length;   // 星星随体型缩 0.6×，大星门槛同缩
    const warm = G.fx.shockwaves.filter(s => s.glow).length;
    return { hits: G.session.hits - before, stars, big, warm, played };
  });
  check("命中计分", hit.hits === 1, JSON.stringify(hit));
  check("命中炸出大簇彩色星星", hit.stars >= 20 && hit.big >= 8, "stars=" + hit.stars + " big=" + hit.big);
  check("命中带暖光闪光", hit.warm >= 1, "warm=" + hit.warm);
  check("命中播放兔子实录音", hit.played.indexOf("assets/sfx/rabbit1-hit.wav") >= 0,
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
      wood: !!(G.scene && G.scene.ffRabbit),
      mulch: !!(G.scene && G.scene.ffLadybug),
      species: G.preys[0] && G.preys[0].species,
      stage: G.stageName(1),
      loopActive: !!G.rabbitLoopActive
    };
  });
  check("切回暗夜荧光仍是石板地小虫", back.wood === false && back.mulch === false &&
    back.species === "dog" && back.stage === "阶段① 荧光初现" && !back.loopActive, JSON.stringify(back));

  check("运行期无 JS 报错", errs.length === 0, errs.join(" | "));
  console.log("\n" + pass + " passed, " + fail + " failed");
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
