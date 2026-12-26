import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === "/" || req.url === "/index.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(INDEX_HTML);
      } else if (req.url === "/favicon.ico") {
        res.writeHead(204);
        res.end();
      } else {
        res.writeHead(404);
        res.end("Not found");
      }
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function waitForCdp(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (resp.ok) {
        const targets = await resp.json();
        const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Timed out waiting for Chrome CDP");
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener("open", () => resolve());
      this.ws.addEventListener("error", reject);
      this.ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message));
          else resolve(msg.result);
        } else if (msg.method && this.listeners.has(msg.method)) {
          for (const fn of this.listeners.get(msg.method)) fn(msg.params);
        }
      });
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "Eval error");
    return res.result ? res.result.value : undefined;
  }
  close() { this.ws.close(); }
}

async function runViewportSuite(cdp, baseUrl, label, width, height, mobile) {
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const externalRequests = [];

  const onConsole = (p) => { if (p.type === "error") consoleErrors.push(JSON.stringify(p.args)); };
  const onException = (p) => { pageErrors.push(p.exceptionDetails?.text || "exception"); };
  const onReq = (p) => {
    const u = p.request?.url || "";
    if (u && !u.startsWith("http://127.0.0.1:") && !u.startsWith("data:") && !u.startsWith("blob:")) {
      externalRequests.push(u);
    }
  };
  const onFail = (p) => { failedRequests.push(p.errorText || "failed"); };

  cdp.on("Runtime.consoleAPICalled", onConsole);
  cdp.on("Runtime.exceptionThrown", onException);
  cdp.on("Network.requestWillBeSent", onReq);
  cdp.on("Network.loadingFailed", onFail);

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile
  });
  await cdp.send("Page.navigate", { url: baseUrl });
  await new Promise((r) => setTimeout(r, 400));

  // Clear storage for deterministic start
  await cdp.eval("localStorage.clear(); location.reload();");
  await new Promise((r) => setTimeout(r, 400));

  // 1. Check no horizontal overflow
  const overflow1 = await cdp.eval("document.documentElement.scrollWidth - window.innerWidth");
  assert.ok(overflow1 <= 0, `${label}: horizontal overflow detected (${overflow1}px)`);

  // 2. Load sample ledger and verify realm, Qi, SVG polyline
  await cdp.eval(`document.getElementById("btn-load-sample").click()`);
  const sampleState = await cdp.eval(`({
    realm: document.getElementById("realm-name-text").textContent,
    qi: Number(document.getElementById("hero-qi-value").textContent),
    hasPolyline: !!document.querySelector("#qi-svg-container svg polyline"),
    ladderCount: document.querySelectorAll("#realm-ladder .ladder-step").length
  })`);
  assert.equal(sampleState.realm, "筑基");
  assert.equal(sampleState.qi, 250);
  assert.equal(sampleState.hasPolyline, true);
  assert.equal(sampleState.ladderCount, 9);

  // 3. Manual entry with XSS payload must NOT execute and must update Qi
  const qiBefore = sampleState.qi;
  await cdp.eval(`(() => {
    document.getElementById("entry-type").value = "positive";
    document.getElementById("entry-title").value = "<img src=x onerror='window.__xss=1'>安全测试";
    document.getElementById("entry-delta").value = "40";
    document.getElementById("manual-entry-form").requestSubmit();
  })()`);
  const afterXss = await cdp.eval(`({
    xss: window.__xss,
    qi: Number(document.getElementById("hero-qi-value").textContent),
    firstTitle: document.querySelector("#ledger-list .entry-title").textContent
  })`);
  assert.equal(afterXss.xss, undefined, `${label}: XSS payload executed!`);
  assert.equal(afterXss.qi, qiBefore + 40);
  const realmAfterAdd = await cdp.eval(`document.getElementById("realm-name-text").textContent`);
  assert.equal(realmAfterAdd, "金丹", `${label}: adding +40 to 250 Qi should promote 筑基 -> 金丹`);
  assert.ok(afterXss.firstTitle.includes("<img src=x"));

  // 4. Session log importer (fill sample + parse + import)
  await cdp.eval(`document.getElementById("btn-fill-sample-log").click(); document.getElementById("btn-parse-log").click();`);
  const previewText = await cdp.eval(`document.getElementById("log-preview").textContent`);
  assert.ok(previewText.includes("预览 3 条"));
  await cdp.eval(`document.getElementById("btn-import-log").click()`);
  const qiAfterImport = await cdp.eval(`Number(document.getElementById("hero-qi-value").textContent)`);
  assert.ok(qiAfterImport > afterXss.qi, `${label}: Qi should increase after log import`);

  // 5. Complete a bounty and verify Qi increases
  await cdp.eval(`document.querySelector("#bounty-list .btn-complete-bounty").click()`);
  const qiAfterBounty = await cdp.eval(`Number(document.getElementById("hero-qi-value").textContent)`);
  assert.ok(qiAfterBounty > qiAfterImport, `${label}: Qi should increase after bounty completion`);

  // 6. Reload persistence check
  await cdp.send("Page.reload");
  await new Promise((r) => setTimeout(r, 350));
  const qiAfterReload = await cdp.eval(`Number(document.getElementById("hero-qi-value").textContent)`);
  assert.equal(qiAfterReload, qiAfterBounty, `${label}: state must persist across reload`);

  // 7. Re-check horizontal overflow after rich content loaded
  const overflow2 = await cdp.eval("document.documentElement.scrollWidth - window.innerWidth");
  assert.ok(overflow2 <= 0, `${label}: horizontal overflow after interactions (${overflow2}px)`);

  assert.equal(consoleErrors.length, 0, `${label}: console errors: ${consoleErrors.join("; ")}`);
  assert.equal(pageErrors.length, 0, `${label}: page errors: ${pageErrors.join("; ")}`);
  assert.equal(failedRequests.length, 0, `${label}: failed requests: ${failedRequests.join("; ")}`);
  // 8. Keyboard: module jump buttons expose current state and move with arrow keys
  await cdp.eval(`document.querySelector('.tab-btn[data-tab="panel-a"]').focus()`);
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  const keyboard = await cdp.eval(`({
    activeTab: document.activeElement && document.activeElement.getAttribute("data-tab"),
    current: document.querySelector('.tab-btn[data-tab="panel-b"]').getAttribute("aria-current"),
    deleteLabel: (document.querySelector(".btn-del-entry") || {}).getAttribute ? document.querySelector(".btn-del-entry").getAttribute("aria-label") : null
  })`);
  assert.equal(keyboard.activeTab, "panel-b", `${label}: ArrowRight should move focus to module B`);
  assert.equal(keyboard.current, "true", `${label}: active module button should expose aria-current`);
  assert.equal(keyboard.deleteLabel, "删除这条记录", `${label}: delete button needs an accessible name`);

  // 9. Corrupted localStorage must recover without throwing
  await cdp.eval(`localStorage.setItem("cyber_cultivation_agent_v0_1_0", "{broken"); location.reload();`);
  await new Promise((r) => setTimeout(r, 400));
  const recovered = await cdp.eval(`({
    realm: document.getElementById("realm-name-text").textContent,
    qi: Number(document.getElementById("hero-qi-value").textContent)
  })`);
  assert.equal(recovered.realm, "炼气", `${label}: corrupted storage should fall back to 炼气`);
  assert.equal(recovered.qi, 0, `${label}: corrupted storage should fall back to 0 Qi`);

  // 10. Stored XSS payload must render as text
  await cdp.eval(`localStorage.setItem("cyber_cultivation_agent_v0_1_0", JSON.stringify({
    entries: [{ id: "x1", title: "<img src=x onerror=window.__xssStored=1>", type: "positive", delta: 20, tag: "<svg onload=window.__xssStored=1>", note: "<script>window.__xssStored=1</script>" }],
    bounties: [{ id: "bx", title: "<img src=x onerror=window.__xssStored=1>", category: "工具链突破", type: "positive", reward: 30, criteria: "<script>window.__xssStored=1</script>", completed: "false" }]
  })); location.reload();`);
  await new Promise((r) => setTimeout(r, 400));
  const storedXss = await cdp.eval(`({
    xss: window.__xssStored,
    title: document.querySelector("#ledger-list .entry-title") && document.querySelector("#ledger-list .entry-title").textContent,
    bountyButtons: document.querySelectorAll(".btn-complete-bounty").length
  })`);
  assert.equal(storedXss.xss, undefined, `${label}: stored XSS executed`);
  assert.ok(storedXss.title && storedXss.title.includes("<img"), `${label}: stored title should remain text`);
  assert.ok(storedXss.bountyButtons >= 1, `${label}: completed string false should stay claimable`);

  const shotDir = process.env.QA_DIR;
  if (shotDir) {
    fs.mkdirSync(shotDir, { recursive: true });
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(shotDir, `${label}-${width}x${height}.png`), Buffer.from(shot.data, "base64"));
  }

  assert.equal(consoleErrors.length, 0, `${label}: console errors: ${consoleErrors.join("; ")}`);
  assert.equal(pageErrors.length, 0, `${label}: page errors: ${pageErrors.join("; ")}`);
  assert.equal(failedRequests.length, 0, `${label}: failed requests: ${failedRequests.join("; ")}`);
  assert.equal(externalRequests.length, 0, `${label}: external requests: ${externalRequests.join("; ")}`);
  console.log(`PASS [${label} ${width}x${height}]: Qi=${qiAfterReload}, 0 console/page/network/external errors, 0 overflow`);
}

async function main() {
  const { server, url } = await startStaticServer();
  const cdpPort = 9333 + Math.floor(Math.random() * 400);
  const chrome = spawn("/usr/bin/google-chrome", [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    `--remote-debugging-port=${cdpPort}`,
    "about:blank"
  ], { stdio: "ignore" });

  try {
    const wsUrl = await waitForCdp(cdpPort);
    const cdp = new CdpClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");

    await runViewportSuite(cdp, url, "Desktop", 1440, 900, false);
    await runViewportSuite(cdp, url, "Mobile", 390, 844, true);
    cdp.close();
  } finally {
    chrome.kill("SIGKILL");
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
