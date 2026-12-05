(async () => {
  try {
    const theme = await magpie.ready;
    const options = await magpie.options.get();
    const port = Number.isInteger(options?.panelPort) ? options.panelPort : 3498;
    let service = magpie.service;
    if (!service) {
      const host = location.hostname.toLowerCase();
      if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) {
        document.getElementById("status").textContent = "远程窗口请从侧栏打开「星驰会话轮次」页面。";
        return;
      }
      service = `http://127.0.0.1:${port}/`;
    }
    const address = new URL(service);
    address.searchParams.set("theme", theme?.dark ? "dark" : "light");
    address.searchParams.set("embedded", magpie.context?.provider ? "provider" : "1");
    setTimeout(() => {
      document.getElementById("status").textContent = "本地面板服务未连接，请检查插件是否启用或端口是否被占用。";
      document.getElementById("retry").hidden = false;
    }, 6000);
    location.replace(address.href);
  } catch {
    document.getElementById("status").textContent = "面板初始化失败，请重新打开或检查 Magpie 插件日志。";
    document.getElementById("retry").hidden = false;
  }
})();
