import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function loadCoreLogic() {
  const match = html.match(/<script id="core-logic">([\s\S]*?)<\/script>/);
  assert.ok(match, "core-logic script present");
  const sandbox = { globalThis: {}, console };
  vm.runInNewContext(match[1], sandbox);
  return sandbox.globalThis.CyberCultivationCore;
}

const Core = loadCoreLogic();
const NOW = "2026-12-22T00:00:00.000Z";
const F = "\u0060\u0060\u0060";
const titles = (res) => Array.from(res.entries, (e) => e.title);

test("24. JSONL records inside a code fence keep their explicit type and delta", () => {
  const res = Core.parseSessionLog([
    F + "jsonl",
    '{"title":"无测试盲推代码","type":"demon","delta":-35}',
    '{"title":"自动化脚本落盘","type":"positive","delta":35}',
    F
  ].join("\n"), NOW);
  assert.equal(res.entries.length, 2);
  assert.equal(res.entries[0].type, "demon");
  assert.equal(res.entries[0].delta, -35);
  assert.equal(res.entries[1].delta, 35);
});

test("25. Pretty-printed JSON inside a code fence imports as records, not key fragments", () => {
  const arr = Core.parseSessionLog([
    F + "json",
    "[",
    "  {",
    '    "title": "无测试盲推代码",',
    '    "type": "demon"',
    "  },",
    "  {",
    '    "title": "自动化脚本落盘"',
    "  }",
    "]",
    F
  ].join("\n"), NOW);
  assert.deepEqual(titles(arr), ["无测试盲推代码", "自动化脚本落盘"]);
  assert.equal(arr.entries[0].type, "demon");
  assert.ok(arr.entries[0].delta < 0);

  const obj = Core.parseSessionLog([
    "~~~json",
    "{",
    '  "title": "无测试盲推代码",',
    '  "type": "demon"',
    "}",
    "~~~"
  ].join("\n"), NOW);
  assert.deepEqual(titles(obj), ["无测试盲推代码"]);
  assert.equal(obj.entries[0].type, "demon");
});

test("27. Markdown report keeps multi-line titles, notes and bounty text on one line", () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v))
  };
  store.set(Core.STORAGE_KEY, JSON.stringify({
    entries: [{ id: "a", title: "第一行\n- 第二行", note: "n1\r\n## n2", type: "positive", delta: 10, tag: "正\n功" }],
    bounties: [{ id: "x", title: "悬赏\n- [ ] 假悬赏", criteria: "标准\n换行", category: "工程闭环", reward: 20 }]
  }));
  const state = Core.loadStateFromStorage(storage);
  const md = Core.generateMarkdownReport(state, "2026-12-22");
  const lines = md.split("\n");
  const ledger = lines.filter((l) => l.startsWith("- [正"));
  assert.equal(ledger.length, 1, md);
  assert.ok(ledger[0].includes("第一行 - 第二行"), ledger[0]);
  assert.ok(ledger[0].includes("n1 ## n2"), ledger[0]);
  assert.equal(lines.some((l) => l.startsWith("- 第二行") || l.startsWith("## n2")), false, md);
  const bounty = lines.filter((l) => l.startsWith("- [ ] ["));
  assert.equal(bounty.length, 1, md);
  assert.ok(bounty[0].includes("悬赏 - [ ] 假悬赏"), bounty[0]);
  assert.ok(bounty[0].includes("标准 换行"), bounty[0]);

  const imported = Core.parseSessionLog(JSON.stringify([{ title: "导入\n换行标题", note: "备注\n行" }]), NOW);
  const st2 = Core.createDefaultState();
  st2.entries = imported.entries;
  const md2 = Core.generateMarkdownReport(st2, "2026-12-22");
  assert.equal(md2.split("\n").some((l) => l.startsWith("换行标题")), false, md2);
});

test("28. Single-line report text is unchanged", () => {
  const md = Core.generateMarkdownReport(Core.createSampleLedger(), "2026-12-22T12:00:00.000Z");
  assert.ok(md.includes("- [自动化] 编写自动巡检脚本并完成离线落盘（+35 灵力） — 示例：CLI 一键执行，耗时 2s"));
});
