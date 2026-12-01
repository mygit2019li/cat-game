/* probe_mix.js — 暗夜荧光「三兽轮巡」（ff-mix）探针
  ① 开局只有 1 只小虫，在屏内
  ② 点掉后瓢虫从屏幕外进来；再点掉后兔子从屏幕外进来（第一轮同屏始终 1 只）
  ③ 第三只点掉后一轮走完：同屏 3 只、三种各一，都从屏幕外进来，之后全部进入屏内，彼此不重叠
  ④ 同台阶段点掉一只，补回来的还是同一种、同样从屏幕外进来，仍是 3 只
  ⑤ 三段移动音按物种各自开关；旧存档 ff-walk 迁到 ff-mix；运行期无报错
   用法：NODE_PATH=/Users/lipeng/node_modules node test/probe_mix.js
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
const land = { windowWidth: 844, windowHeight: 390, pixelRatio: 2, safeArea: { left: 47, top: 0, right: 797, bottom: 369 } };

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log("PASS " + name); }
  else { fail++; console.log("FAIL " + name + (extra ? " :: " + extra : "")); }
};

// 点掉 victim，然后每 16ms 看一次，直到 expect 物种亮起；记录它第一次被看到时是否在屏外
const step = async (page, victim, expect) => {
  const hit = await page.evaluate((victim) => {
    const G = window.G;
    const p = G.preys.find(q => q.species === victim && !(q.darkT > 0) && !(q.vanishT > 0) && q.fade > 0.3);
    if (!p) return false;
    G.onHit(p.x, p.y, p);
    return true;
  }, victim);
  const seen = await page.evaluate(async (expect) => {
    const G = window.G, b = G.bounds();
    const t0 = performance.now();
    return new Promise(res => {
      const tick = () => {
        const p = G.preys.find(q => q.species === expect && !(q.darkT > 0) && !(q.vanishT > 0) && q.fade > 0.3);
        if (p) {
          const outside = p.x < b.x || p.x > b.x + b.w || p.y < b.y || p.y > b.y + b.h;
          return res({ found: true, outside, n: G.preys.length, dt: (performance.now() - t0) / 1000, round: G.session.ffMix.round });
        }
        if (performance.now() - t0 > 4000) return res({ found: false, n: G.preys.length });
        setTimeout(tick, 16);
      };
      tick();
    });
  }, expect);
  return Object.assign({ hit }, seen);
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

  // 模拟旧存档：ffMode 还是 ff-walk → 读档后应迁到 ff-mix
  const migrated = await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyConfig", JSON.stringify({ ffMode: "ff-walk", targetType: "pool" }));
    G.loadConfig && G.loadConfig();
    return { after: G.config.ffMode, cards: G.MODE_GROUPS.pool.cards.map(c => c.key).join(",") };
  });
  check("旧存档 ff-walk 迁移到 ff-mix，暗夜荧光组只剩一张三兽轮巡卡",
    migrated.after === "ff-mix" && migrated.cards === "ff-mix", JSON.stringify(migrated));
  const migrated2 = await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyConfig", JSON.stringify({ ffMode: "ff-rabbit" }));
    G.loadConfig && G.loadConfig();
    const r = G.config.ffMode;
    G.platform.storage.set("catToyConfig", JSON.stringify({ ffMode: "ff-ladybug" }));
    G.loadConfig && G.loadConfig();
    return [r, G.config.ffMode];
  });
  check("旧存档 ff-rabbit / ff-ladybug 也迁到 ff-mix", migrated2.join(",") === "ff-mix,ff-mix", JSON.stringify(migrated2));

  // ① 开局：走真实选卡流程
  const start = await page.evaluate(() => {
    const G = window.G;
    G.platform.storage.set("catToyAntiShown", "1");
    G.config.targetType = "pool";
    G.openModePick("pool");
    G.bgPick.idx = 0;
    G.confirmBgPick();
    G.session.counting = false; G.session.running = true; G.switchScreen("playing");
    const b = G.bounds(), p = G.preys[0];
    return { ffMode: G.config.ffMode, n: G.preys.length, sp: p && p.species,
      inBounds: !!p && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h,
      stage1: G.stageName(1), stone: !(G.scene.ffLadybug || G.scene.ffRabbit), countMode: G.countModeFor("pool", "ff-mix") };
  });
  await page.waitForTimeout(400);
  check("开局：ff-mix、石板地、阶段名「依次登场」、数量控件为自动",
    start.ffMode === "ff-mix" && start.stone && start.stage1 === "阶段① 依次登场" && start.countMode === "auto", JSON.stringify(start));
  check("开局：只有 1 只小虫且在屏内", start.n === 1 && start.sp === "firefly" && start.inBounds, JSON.stringify(start));

  // ② 依次登场
  const s1 = await step(page, "firefly", "ladybug");
  check("点掉小虫 → 瓢虫从屏幕外进来（第一轮仍只 1 只）", s1.hit && s1.found && s1.outside && s1.n === 1, JSON.stringify(s1));
  const s2 = await step(page, "ladybug", "rabbit");
  check("点掉瓢虫 → 兔子从屏幕外进来（第一轮仍只 1 只）", s2.hit && s2.found && s2.outside && s2.n === 1, JSON.stringify(s2));

  // ③ 第三只点掉 → 一轮走完：三只同台
  const s3 = await step(page, "rabbit", "firefly");
  const trio = await page.evaluate(async () => {
    const G = window.G, b = G.bounds();
    const t0 = performance.now();
    let minPair = 9999, allInAt = null;
    const outsideSeen = {}, speciesSet = {};
    return new Promise(res => {
      const tick = () => {
        const alive = G.preys.filter(q => !(q.darkT > 0) && !(q.vanishT > 0) && q.fade > 0.3);
        alive.forEach(q => {
          speciesSet[q.species] = 1;
          if (q.x < b.x || q.x > b.x + b.w || q.y < b.y || q.y > b.y + b.h) outsideSeen[q.species] = true;
        });
        for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++)
          minPair = Math.min(minPair, Math.hypot(alive[i].x - alive[j].x, alive[i].y - alive[j].y));
        if (allInAt == null && alive.length === 3 && alive.every(q => q.x > b.x + 10 && q.x < b.x + b.w - 10 && q.y > b.y + 10 && q.y < b.y + b.h - 10)) allInAt = (performance.now() - t0) / 1000;
        if (performance.now() - t0 < 5000) setTimeout(tick, 25);
        else res({ n: G.preys.length, minPair, outsideSeen, allInAt, species: Object.keys(speciesSet), round: G.session.ffMix.round });
      };
      tick();
    });
  });
  check("一轮走完：同屏 3 只、三种各一", s3.found && trio.n === 3 && trio.species.length === 3 && trio.round === 1, JSON.stringify(trio));
  check("三只都从屏幕外进来", ["firefly", "ladybug", "rabbit"].every(k => trio.outsideSeen[k]), JSON.stringify(trio.outsideSeen));
  check("三只最终全部进入屏内（≤4s）", trio.allInAt != null && trio.allInAt < 4, "allInAt=" + trio.allInAt);
  check("三只同台 5s 内始终不重叠（最小间距 > 40px）", trio.minPair > 40, "minPair=" + trio.minPair.toFixed(1));

  // ④ 同台阶段点掉瓢虫 → 补回瓢虫、从屏外进来、仍 3 只
  const s4 = await step(page, "ladybug", "ladybug");
  await page.waitForTimeout(2500);
  const after = await page.evaluate(() => {
    const G = window.G;
    return { alive: G.preys.filter(q => !(q.darkT > 0) && q.fade > 0.3).map(q => q.species).sort(), n: G.preys.length };
  });
  check("同台阶段点掉瓢虫 → 补回的仍是瓢虫且从屏外进来", s4.hit && s4.found && s4.outside && s4.n === 3, JSON.stringify(s4));
  check("补回后仍是三种各一", after.n === 3 && after.alive.join(",") === "firefly,ladybug,rabbit", JSON.stringify(after));

  // ⑤ 三段移动音按物种开关
  const loops = await page.evaluate(() => {
    const G = window.G, req = [];
    const orig = G.platform.loopSfx;
    G.platform.loopSfx = (src) => { req.push(src); return null; };
    G.stopFireflyMoveLoop(); G.stopLadybugLoop(); G.stopRabbitLoop();
    G.updateFireflyMoveLoop(); G.updateLadybugLoop(); G.updateRabbitLoop();
    G.platform.loopSfx = orig;
    return req;
  });
  check("三只同台：小虫嗡声 + 瓢虫沙沙声各自循环（兔子咔哒声只在跑动时）",
    loops.indexOf("assets/sfx/firefly-move.wav") >= 0 && loops.indexOf("assets/sfx/ladybug-appear.wav") >= 0, JSON.stringify(loops));
  // ⑥ 音量压制：用假播放器记录 setVolume，三路同响时每路 ×0.55，两路 ×0.75，单路 ×1.0
  const duck = await page.evaluate(() => {
    const G = window.G, made = [];
    const orig = G.platform.loopSfx;
    G.platform.loopSfx = (src, vol) => { const o = { src, vol, v: vol, setVolume(x) { this.v = x; }, stop() { this.dead = true; } }; made.push(o); return o; };
    G.stopFireflyMoveLoop(); G.stopLadybugLoop(); G.stopRabbitLoop();
    const snap = () => made.filter(o => !o.dead).map(o => o.src.split("/").pop() + ":" + o.v.toFixed(3)).sort();
    // 主循环每帧三路都会刷一遍：这里同样跑两遍，让后创建的那路把先创建的音量压下来
    const tickAll = () => { G.updateFireflyMoveLoop(); G.updateLadybugLoop(); G.updateRabbitLoop(); G.updateFireflyMoveLoop(); G.updateLadybugLoop(); G.updateRabbitLoop(); };
    // 先让兔子停着（两路）
    G.preys.forEach(p => { if (p.species === "rabbit") { p.pauseT = 1; p.spd = 0; } });
    tickAll();
    const two = snap();
    // 让兔子跑起来：清停顿、给速度
    G.preys.forEach(p => { if (p.species === "rabbit") { p.pauseT = 0; p.spd = 200; } });
    tickAll();
    const three = snap();
    G.preys.forEach(p => { if (p.species === "rabbit") p.pauseT = 1; });
    tickAll();
    const backTwo = snap();
    G.platform.loopSfx = orig;
    return { two, three, backTwo };
  });
  check("两路同响各 ×0.75（小虫 0.315 / 瓢虫 0.045）",
    duck.two.join(" ") === "firefly-move.wav:0.315 ladybug-appear.wav:0.045", JSON.stringify(duck.two));
  check("三路同响各 ×0.55（兔子加入后 0.231 / 0.033 / 0.055）",
    duck.three.join(" ") === "firefly-move.wav:0.231 ladybug-appear.wav:0.033 rabbit1-run.wav:0.055", JSON.stringify(duck.three));
  check("兔子停下后回到两路 ×0.75", duck.backTwo.join(" ") === "firefly-move.wav:0.315 ladybug-appear.wav:0.045", JSON.stringify(duck.backTwo));
  check("运行期无 JS 报错", errs.length === 0, errs.join(" | "));

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
