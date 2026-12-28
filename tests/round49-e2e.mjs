import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEY = "cyber_cultivation_agent_v0_1_0";

async function withPage(fn) {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const server = http.createServer((q, s) => { s.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); s.end(html); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + server.address().port + "/";
  const port = 9500 + Math.floor(Math.random() * 400);
  const chrome = spawn("/usr/bin/google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--user-data-dir=/tmp/cca-r49-" + port, "--remote-debugging-port=" + port, "about:blank"], { stdio: "ignore" });
  let page;
  for (let i = 0; i < 80 && !page; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    } catch {}
    if (!page) await new Promise((r) => setTimeout(r, 200));
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  const send = (method, params = {}) => new Promise((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expression) => {
    const res = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (res.result && res.result.exceptionDetails) throw new Error(res.result.exceptionDetails.text);
    return res.result && res.result.result ? res.result.result.value : undefined;
  };
  const open = async (confirmAnswer) => {
    await send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__confirms=[];window.confirm=(m)=>{window.__confirms.push(String(m));return " + (confirmAnswer ? "true" : "false") + ";};" });
    await send("Page.navigate", { url });
    await new Promise((r) => setTimeout(r, 600));
    await evalJs("localStorage.clear()");
    await send("Page.navigate", { url });
    await new Promise((r) => setTimeout(r, 600));
  };
  try {
    await send("Runtime.enable");
    await send("Page.enable");
    await fn({ evalJs, open });
  } finally {
    ws.close();
    chrome.kill("SIGKILL");
    server.close();
  }
}

const titles = (evalJs) => evalJs("JSON.parse(localStorage.getItem('" + KEY + "') || '{}').entries?.map(e=>e.title).join('|') || ''");

test("sample ledger asks before replacing existing records and keeps them when declined", async () => {
  await withPage(async ({ evalJs, open }) => {
    await open(false);
    await evalJs("document.getElementById('entry-title').value='我的真实记录A'; document.getElementById('manual-entry-form').requestSubmit();");
    assert.equal(await titles(evalJs), "我的真实记录A");
    await evalJs("document.getElementById('btn-load-sample').click()");
    assert.equal((await evalJs("window.__confirms.length")) >= 1, true, "loading the sample over existing records must ask for confirmation");
    assert.equal(await titles(evalJs), "我的真实记录A");
  });
});

test("sample ledger still loads when the user confirms, and on an empty ledger without asking", async () => {
  await withPage(async ({ evalJs, open }) => {
    await open(true);
    await evalJs("document.getElementById('btn-load-sample').click()");
    assert.equal(await evalJs("window.__confirms.length"), 0);
    const sampleCount = await evalJs("JSON.parse(localStorage.getItem('" + KEY + "')).entries.length");
    assert.equal(sampleCount, 8);

    await evalJs("document.getElementById('entry-title').value='我的真实记录B'; document.getElementById('manual-entry-form').requestSubmit();");
    await evalJs("document.getElementById('btn-load-sample').click()");
    assert.equal((await evalJs("window.__confirms.length")) >= 1, true);
    assert.equal(await evalJs("JSON.parse(localStorage.getItem('" + KEY + "')).entries.length"), 8);
    assert.equal((await titles(evalJs)).includes("我的真实记录B"), false);
  });
});

test("keyboard focus stays on a ledger control after deleting a record", async () => {
  await withPage(async ({ evalJs, open }) => {
    await open(true);
    await evalJs("document.getElementById('btn-load-sample').click()");
    const before = await evalJs("document.querySelectorAll('.btn-del-entry').length");
    assert.ok(before >= 3);
    await evalJs("(() => { const b = document.querySelectorAll('.btn-del-entry')[1]; b.focus(); b.click(); })()");
    const active = await evalJs("document.activeElement === document.body ? 'BODY' : (document.activeElement.className || document.activeElement.tagName)");
    assert.notEqual(active, "BODY");
    assert.equal(await evalJs("document.querySelectorAll('.btn-del-entry').length"), before - 1);
  });
});

test("keyboard focus does not fall back to the page after settling a bounty", async () => {
  await withPage(async ({ evalJs, open }) => {
    await open(true);
    await evalJs("document.getElementById('btn-load-sample').click()");
    const clicked = await evalJs("(() => { const b = document.querySelector('.btn-complete-bounty'); if (!b) return false; b.focus(); b.click(); return true; })()");
    assert.equal(clicked, true);
    const active = await evalJs("document.activeElement === document.body ? 'BODY' : (document.activeElement.className || document.activeElement.tagName)");
    assert.notEqual(active, "BODY");
  });
});
