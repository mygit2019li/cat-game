/* 冒烟测试：feedback.js 弹窗输入 → 截断 100 字 → wx.request 发送（Server酱）。
   跑法：node test/feedback_smoke.js */
const assert = require("assert");
const path = require("path");

function makeWx(overrides) {
  const calls = { modal: null, request: [], toasts: [] };
  const wx = {
    showModal(o) { calls.modal = o; o.success && o.success({ confirm: !!overrides.confirm, content: overrides.content }); },
    request(o) { calls.request.push(o); o.success && o.success({ statusCode: 200, data: { code: 0, error: "SUCCESS" } }); },
    showToast(o) { calls.toasts.push(o.title); }
  };
  return { wx, calls };
}

function runCase(name, overrides, verify) {
  const { wx, calls } = makeWx(overrides);
  global.wx = wx;
  const G = { result: { title: "大丰收" }, config: { feedbackSendKey: "SCTTESTKEY" } };
  require(path.join(__dirname, "..", "js", "feedback.js"))(G);
  assert(typeof G.openFeedback === "function", name + ": openFeedback 未挂载");
  G.openFeedback();
  verify(calls);
  delete global.wx;
  console.log("PASS:", name);
}

/* 1. 正常提交 → 截断 100 字、请求指向 sctapi.ftqq.com、带 title/desp */
runCase("正常提交", { confirm: true, content: "希望多几种玩法！" + "字".repeat(120) }, (calls) => {
  const req = calls.request[0];
  assert(req && req.url.startsWith("https://sctapi.ftqq.com/"), "请求域名不对");
  assert(req.data.desp.startsWith("希望多几种玩法！"), "正文开头不对");
  const body = req.data.desp.split("\n")[0];
  assert(body.length === 100, "应截断到 100 字，实际 " + body.length);
  assert(req.data.desp.includes("本局：大丰收"), "未带本局信息");
  assert(calls.toasts.some(t => t.includes("已收到")), "无成功 toast");
});

/* 2. 取消 → 不发请求 */
runCase("取消不发送", { confirm: false, content: "abc" }, (calls) => {
  assert(calls.request.length === 0, "取消后不应发请求");
});

/* 3. 空内容确认 → 不发请求、有提示 */
runCase("空内容", { confirm: true, content: "   " }, (calls) => {
  assert(calls.request.length === 0, "空内容不应发请求");
  assert(calls.toasts.some(t => t.includes("还没输入")), "无空内容提示");
});

/* 4. config 未覆盖 → 走模块内 SEND_KEY（现已填真实 Key）正常发送，不崩 */
(() => {
  const { wx } = makeWx({ confirm: true, content: "hi" });
  const reqs = [];
  wx.request = (o) => reqs.push(o);
  global.wx = wx;
  const G2 = {};   // 无 config.feedbackSendKey
  require(path.join(__dirname, "..", "js", "feedback.js"))(G2);
  G2.openFeedback();
  assert(reqs.length === 1, "模块内已配置 Key 时应正常发请求");
  assert(reqs[0].url.includes(".send"), "请求 URL 应指向 Server酱 send 接口");
  delete global.wx;
  console.log("PASS: 模块内Key直接发送");
})();

/* 5. Server酱业务失败（如每日超限）→ 提示上限，不误报"已收到" */
(() => {
  const { wx, calls } = makeWx({ confirm: true, content: "hi" });
  wx.request = (o) => o.success({ statusCode: 200, data: { code: 201, message: "超过今日发送5条" } });
  global.wx = wx;
  const G2 = { result: {} };
  require(path.join(__dirname, "..", "js", "feedback.js"))(G2);
  G2.openFeedback();
  assert(calls.toasts.some(t => t.includes("上限")), "无超限提示");
  delete global.wx;
  console.log("PASS: 业务失败提示");
})();

/* 6. 网络层失败（域名未配置）→ 给出配置域名的具体提示 */
(() => {
  const { wx } = makeWx({ confirm: true, content: "hi" });
  const toasts = [];
  wx.showToast = (o) => toasts.push(o.title);
  wx.request = (o) => o.fail({ errMsg: "request:fail url not in domain list" });
  global.wx = wx;
  const G2 = { result: {} };
  require(path.join(__dirname, "..", "js", "feedback.js"))(G2);
  G2.openFeedback();
  assert(toasts.some(t => t.includes("配置推送域名")), "无域名配置提示");
  delete global.wx;
  console.log("PASS: 域名失败提示");
})();

console.log("ALL PASS");
