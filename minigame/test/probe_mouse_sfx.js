/* probe_mouse_sfx.js — 老鼠「命中 / 跑动」音效体检
   验五件事：
     ① 命中（含追击 double）走 mouse-scurry.wav 单声短吱（原移动音挪到命中）
     ② 跑动走用户提供的 mouse-run.mp3，单路循环；有鼠在动才响
     ③ 进入玩法时只预取命中短吱；跑动 mp3 走独立 InnerAudioContext，不进 sfxPool
     ④ 老鼠停下 / 声音关闭 / 暂停后循环立刻停
     ⑤ 静态核对：文件存在、mp3 约 28.7s
   用法：NODE_PATH=/Users/lipeng/.workbuddy/binaries/node/workspace/node_modules node test/probe_mouse_sfx.js
*/
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const MODS = ["./js/platform.js", "./js/config.js", "./js/rank.js", "./js/audio.js", "./js/draw.js",
  "./js/scenery.js", "./js/prey.js", "./js/ui.js", "./js/sharecard.js", "./js/ad.js", "./js/feedback.js", "./js/feeder.js", "./game.js"];
const modules = {};
for (const n of MODS) modules[n] = fs.readFileSync(path.join(ROOT, n), "utf8");

function findChrome() {
  for (const p of ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", process.env.CHROME_PATH || ""])
    if (p && fs.existsSync(p)) return p;
  throw new Error("no chrome found");
}

const A = [];
const ok = (cond, msg, extra) => { A.push((cond ? "✅ " : "❌ ") + msg + (extra != null ? "  → " + extra : "")); return cond; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  await page.goto("file://" + path.join(ROOT, "test/harness.html"));
  await page.evaluate(s => { window.__sysInfo = s; },
    { windowWidth: 844, windowHeight: 390, pixelRatio: 2, safeArea: { left: 47, top: 0, right: 797, bottom: 369 } });
  await page.evaluate(m => Object.assign(window.__MODULES__, m), modules);
  await page.evaluate(() => window.require("./game.js"));
  await sleep(300);

  // 记录 sfx / preloadSfx / loopSfx 调用；sfx 返回 true 走「有音效」分支
  await page.evaluate(() => {
    const G = window.G;
    window.__sfxLog = []; window.__preloadLog = []; window.__loopLog = [];
    G.platform.sfx = (src, vol) => { window.__sfxLog.push({ src, vol }); return true; };
    G.platform.preloadSfx = (src) => { window.__preloadLog.push(src); };
    G.platform.loopSfx = (src, vol) => {
      window.__loopLog.push({ src, vol, stopped: false });
      const row = window.__loopLog[window.__loopLog.length - 1];
      return { stop() { row.stopped = true; }, setVolume() {} };
    };
    G.config.sound = true;
  });

  /* ---- ① 命中音：改用原来的单声短吱 ---- */
  await page.evaluate(() => { window.__sfxLog = []; G.playSqueak(false); G.playSqueak(true); });
  const hit = await page.evaluate(() => window.__sfxLog.slice());
  const SHORT = "assets/sfx/mouse-scurry.wav";
  ok(hit.length === 2, "命中：触发 2 次音效（普通 / 追击）", JSON.stringify(hit));
  ok(hit.every(r => r.src === SHORT), "命中：两次都走 mouse-scurry.wav（单声短吱）", hit.map(r => r.src).join(","));
  ok(hit[1].vol > hit[0].vol, "命中：追击播得更响", hit.map(r => r.vol).join(" < "));

  /* ---- ② 预加载：只预取命中音，跑动 mp3 不走 sfxPool ---- */
  const pre = await page.evaluate(() => { G.preloadMouseSfx(); return window.__preloadLog.slice(); });
  ok(pre.includes(SHORT), "预加载：命中短吱已预取", JSON.stringify(pre));
  ok(!pre.some(s => s.indexOf("mouse-run") >= 0), "预加载：跑动音不进 sfxPool（避免 mp3 转同名 wav 失败）", JSON.stringify(pre));

  /* ---- ③ 跑动循环：3 只鼠在动 → 一条实录循环 ---- */
  const RUN = "assets/audio/mouse-run.mp3";
  const move = await page.evaluate(() => {
    const G = window.G;
    G.screen = "playing";
    G.session = { running: true, paused: false, counting: false };
    G.preys = [0, 1, 2].map(() => ({ type: "mouse", state: "peek", fade: 1,
      update() {}, hittable() { return false; }, draw() {} }));
    window.__loopLog = [];
    G.updateMouseSqueak();
    return { log: window.__loopLog.slice(), active: G.mouseSqueakActive(), n: G.mouseSqueakCount() };
  });
  ok(move.log.length === 1 && move.log[0].src === RUN,
    "跑动：单路循环走 mouse-run.mp3（用户素材）", JSON.stringify(move.log));
  ok(move.active && move.n === 3, "跑动：3 只在动的老鼠 → 循环声启动", JSON.stringify(move));

  /* ---- ④ 循环次数不随鼠数增加；鼠停 / 静音 / 暂停即停 ---- */
  const steady = await page.evaluate(() => {
    const G = window.G;
    for (let i = 0; i < 20; i++) G.updateMouseSqueak();
    return window.__loopLog.length;
  });
  ok(steady === 1, "多只鼠共用一个循环声部（20 帧不重复创建）", "loops=" + steady);

  const stopped = await page.evaluate(() => {
    const G = window.G;
    G.preys.forEach(p => { p.state = "hole"; });
    G.updateMouseSqueak();
    return { active: G.mouseSqueakActive(), stopped: window.__loopLog[0].stopped };
  });
  ok(!stopped.active && stopped.stopped, "老鼠停动后循环立刻 stop", JSON.stringify(stopped));

  const paused = await page.evaluate(() => {
    const G = window.G;
    G.preys.forEach(p => { p.state = "dart"; });
    G.updateMouseSqueak();
    G.session.paused = true;
    G.updateMouseSqueak();
    const out = { active: G.mouseSqueakActive(), loops: window.__loopLog.length };
    G.stopMouseSqueak();
    return out;
  });
  ok(!paused.active && paused.loops === 2, "暂停后循环 stop，恢复时重新起一段", JSON.stringify(paused));

  /* ---- ⑤ 静态核对 ---- */
  const ui = fs.readFileSync(path.join(ROOT, "js/audio.js"), "utf8");
  ok(/MOUSE_SCURRY\s*=\s*"assets\/sfx\/mouse-scurry\.wav"/.test(ui) &&
     /MOUSE_RUN\s*=\s*"assets\/audio\/mouse-run\.mp3"/.test(ui),
    "源码：命中短吱 / 新跑动音常量就位");
  const wav = fs.readFileSync(path.join(ROOT, "assets/sfx/mouse-scurry.wav"));
  ok(wav.length > 8000 && wav.subarray(0, 4).toString() === "RIFF", "命中素材：mouse-scurry.wav 有效", wav.length + " bytes");
  const mp3 = fs.readFileSync(path.join(ROOT, "assets/audio/mouse-run.mp3"));
  ok(mp3.length > 200000, "跑动素材：mouse-run.mp3 已就位（约 28.7s）", mp3.length + " bytes");

  ok(errs.length === 0, "无页面异常", errs.join("; "));
  await browser.close();
  console.log(A.join("\n"));
  const bad = A.filter(x => x.startsWith("❌"));
  console.log(bad.length ? `\n${bad.length} 项失败` : "\n✅ 全部通过");
  process.exit(bad.length ? 1 : 0);
})();
