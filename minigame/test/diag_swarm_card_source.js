/* diag_swarm_card_source.js — 诊断：群鼠卡片老鼠 与 局内各渲染路径 的造型来源对比
   A 卡片现状(fake prey)  B 传 mouseVar 的 run 态  C LUT 着色后的 sit 坐姿(等预热完成)
   跑法：node test/diag_swarm_card_source.js */
const fs = require("fs");
const path = require("path");
const pc = (function () {
  for (const p of ["/Users/lipeng/node_modules/playwright-core", "/tmp/ffshot/node_modules/playwright-core"]) {
    try { return require(p); } catch (e) { /* 试下一个 */ }
  }
  throw new Error("找不到 playwright-core");
})();
const ROOT = "/Users/lipeng/www/weixin/cat-game/minigame";
const OUT = path.join(ROOT, "screenshots");
const MODS = ["./js/platform.js", "./js/config.js", "./js/rank.js", "./js/audio.js", "./js/draw.js",
  "./js/scenery.js", "./js/prey.js", "./js/ui.js", "./js/sharecard.js",
  "./js/ad.js", "./js/feedback.js", "./js/feeder.js", "./game.js"];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await pc.chromium.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 560 } });
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  const mods = {};
  for (const n of MODS) mods[n] = fs.readFileSync(path.join(ROOT, n), "utf8");
  await page.goto("file://" + path.join(ROOT, "test/harness.html"));
  await page.evaluate(m => { Object.assign(window.__MODULES__, m); }, mods);
  await page.evaluate(() => window.require("./game.js"));
  await page.waitForFunction(() => {
    const D = window.G && window.G.draw;
    const v = D && D.MICEHD && D.MICEHD.video;
    return v && v.house && v.house[0] && v.house[0].ok;
  }, { timeout: 20000 }).catch(() => {});
  // 触发一次 sit vseq 构建进预热队列，然后等 LUT 画布就绪
  await page.evaluate(() => {
    const G = window.G;
    const cv = document.createElement("canvas"); cv.width = 8; cv.height = 8;
    G.draw.mouseTop(cv.getContext("2d"), { phase: 0, mouseVar: G.MOUSE_VARIANTS[0], state: "pause", _visAng: 0, fade: 1 }, 1.2);
  });
  await page.waitForFunction(() => {
    const HD = window.G.draw.MICEHD;
    return !!(HD.vseq && HD.vseq.sit && HD.vseq.sit.canv && HD.vseq.sit.canv.house);
  }, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => {
    const G = window.G, D = G.draw, HD = D.MICEHD;
    const rep = {
      sit_canv_house: !!(HD.vseq.sit.canv.house),
      video_house_ok: !!(HD.video.house[0] && HD.video.house[0].ok)
    };
    const cv = document.createElement("canvas");
    cv.width = 1440; cv.height = 560;
    cv.style.cssText = "position:fixed;left:0;top:0;z-index:9999;background:#fff";
    document.body.appendChild(cv);
    const c = cv.getContext("2d");
    c.fillStyle = "#22301f"; c.fillRect(0, 0, 1440, 560);
    const drawAt = (mx, my, ms, rot, prey) => {
      c.save(); c.translate(mx, my); c.rotate(rot || 0); c.scale(ms, ms);
      c.translate(-60, -50);
      D.mouseTop(c, prey, 1.2);
      c.restore();
    };
    c.fillStyle = "#fff"; c.font = "18px sans-serif";
    c.fillText("A 卡片现状(fake prey→house run帧)", 30, 30);
    drawAt(170, 320, 2.4, 0.2, { phase: 0.3 });
    c.fillText("B 局内 run 态(house)", 530, 30);
    drawAt(660, 320, 2.4, 0.2, { phase: 0.3, mouseVar: G.MOUSE_VARIANTS[0], state: "scurry", _visAng: 0, _moveSp: 140 });
    c.fillText("C 局内 pause 坐姿(house, LUT着色)", 990, 30);
    drawAt(1180, 320, 2.4, 0.2, { phase: 0.3, mouseVar: G.MOUSE_VARIANTS[0], state: "pause", _visAng: 0, fade: 1 });
    return rep;
  });
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, "diag-swarm-card-source.png"), clip: { x: 0, y: 0, width: 1440, height: 560 } });
  console.log(JSON.stringify(info), "| errors:", errors.length ? errors.join(" | ") : "none");
  await browser.close();
})();
