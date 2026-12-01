/* feedback.js — 结算页「意见反馈」：弹窗收集文字（≤100字）→ 推送到开发者微信。
   走 Server酱（sct.ftqq.com）：玩家提交后，你的微信「服务通知」会立刻收到消息，
   相当于"发邮件给我"，但不需要服务器和 SMTP，配置只有一个 SendKey。

   配置步骤（一次性）：
   1. 浏览器打开 https://sct.ftqq.com ，微信扫码登录；
   2. 首页「SendKey」一栏复制你的 Key（形如 SCT123456XXXXXXXXXX）；
   3. 填到下面 SEND_KEY；
   4. 开发者工具里 urlCheck 关着可以直接测；正式版需在小程序管理后台
      「开发管理 → 开发设置 → 服务器域名」把 https://sctapi.ftqq.com
      加入 request 合法域名。 */
module.exports = (G) => {
  const SEND_KEY = "SCT487878TpaYYT0OqCeeZnp0wuNUsdRw5";   // ← 你的 Server酱 SendKey（也可在 config.js 里配 feedbackSendKey）

  const toast = (title, icon, dur) => {
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      try { wx.showToast({ title, icon: icon || "none", duration: dur || 2200 }); } catch (e) {}
    }
  };

  /* 提交：POST 到 Server酱，标题固定、正文带上玩家原话 + 本局信息，方便对上下文 */
  const send = (text) => {
    if (!SEND_KEY) { toast("感谢反馈！（推送Key未配置）", "none", 2400); return; }
    if (typeof wx === "undefined" || typeof wx.request !== "function") return;
    const R = G.result || {};
    const desp = text + "\n\n—— 来自结算页意见反馈"
      + (R.title ? "\n本局：" + R.title : "");
    try {
      wx.request({
        url: "https://sctapi.ftqq.com/" + SEND_KEY + ".send",
        method: "POST",
        header: { "content-type": "application/x-www-form-urlencoded" },
        data: { title: "猫咪小游戏 · 意见反馈", desp },
        success: () => toast("已收到，谢谢反馈！", "success"),
        fail: () => toast("发送失败，请再试一次", "none")
      });
    } catch (e) {}
  };

  /* 入口：原生弹窗带输入框（canvas 里做文字输入不现实，原生键盘体验也更好）。
     showModal 的输入框不限字数，提交时截断到 100 字。 */
  G.openFeedback = () => {
    if (typeof wx === "undefined" || typeof wx.showModal !== "function") return;
    try {
      wx.showModal({
        title: "意见反馈",
        editable: true,
        placeholderText: "欢迎提出您宝贵意见，我会及时更新",
        confirmText: "提交",
        cancelText: "取消",
        success: (res) => {
          if (!res.confirm) return;
          const t = String(res.content || "").trim().slice(0, 100);
          if (!t) { toast("还没输入内容哦", "none"); return; }
          send(t);
        }
      });
    } catch (e) {}
  };
};
