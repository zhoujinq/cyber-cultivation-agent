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
  assert.ok(match, "index.html must contain <script id=\"core-logic\">");
  const sandbox = { globalThis: {}, console };
  sandbox.window = sandbox.globalThis;
  vm.runInNewContext(match[1], sandbox);
  return sandbox.globalThis.CyberCultivationCore;
}

const Core = loadCoreLogic();
const NOW = "2027-01-02T00:00:00.000Z";

function imported(text) {
  const result = Core.parseSessionLog(text, NOW);
  assert.equal(result.entries.length, 1, "expected one imported entry for " + JSON.stringify(text));
  const entry = result.entries[0];
  return { type: entry.type, delta: entry.delta, tag: entry.tag };
}

const DAILY = { type: "positive", delta: 20, tag: "日常修炼" };
const VALUE = { type: "positive", delta: 40, tag: "真价值" };
const AUTO = { type: "positive", delta: 35, tag: "自动化" };
const METHOD = { type: "positive", delta: 50, tag: "方法论" };
const CHECK = { type: "positive", delta: 40, tag: "硬验收" };
const CRIT = { type: "crit", delta: 90, tag: "奇遇暴击" };

test("ordinary English words that merely contain pr, fix, cli, hook or passed stay daily records", () => {
  const ordinary = [
    "整理 prefix 字段",
    "补充 suffix 说明",
    "process data",
    "spring 配置",
    "压缩图片 compress",
    "approach 讨论",
    "审批通过 approve",
    "整理 PRD 文档",
    "protest 记录",
    "fixture 数据准备",
    "affixed 标签",
    "client 端改动",
    "eclipse 配置",
    "clipboard 处理",
    "clip 片段",
    "shook 记录",
    "surpassed 记录",
    "encompassed 范围",
  ];
  for (const text of ordinary) {
    assert.deepEqual(imported(text), DAILY, text);
  }
});

test("JSONL records without delta use the same keyword boundaries", () => {
  const jsonl = [
    JSON.stringify({ summary: "整理 prefix 字段" }),
    JSON.stringify({ title: "client 端改动" }),
    JSON.stringify({ summary: "process data" }),
  ].join("\n");
  const entries = Core.parseSessionLog(jsonl, NOW).entries;
  assert.equal(entries.length, 3);
  for (const entry of entries) {
    assert.deepEqual({ type: entry.type, delta: entry.delta, tag: entry.tag }, DAILY, entry.title);
  }
});

test("standalone English keywords and their usual inflections still score as before", () => {
  const kept = [
    ["提交了 PR", VALUE],
    ["PR #12 已合并", VALUE],
    ["开了个pr", VALUE],
    ["合并 PRs", VALUE],
    ["fix login bug", VALUE],
    ["fixed the parser", VALUE],
    ["fixes and fixing", VALUE],
    ["bugfix for export", VALUE],
    ["hotfix released", VALUE],
    ["deploy to pages", VALUE],
    ["deployed the site", VALUE],
    ["deployment checklist", VALUE],
    ["redeploy after review", VALUE],
    ["cli 参数说明", AUTO],
    ["CLI 工具", AUTO],
    ["pipeline 调整", AUTO],
    ["pipelines 调整", AUTO],
    ["workflow 调整", AUTO],
    ["pre-commit hook", AUTO],
    ["hooks 调整", AUTO],
    ["skill 沉淀", METHOD],
    ["skills 沉淀", METHOD],
    ["unit tests", CHECK],
    ["passed.", CHECK],
    ["e2e 检查", CHECK],
    ["pytest.ini 配置", CHECK],
    ["SOTA 跃迁", CRIT],
    ["多 agent 协作", CRIT],
  ];
  for (const [text, expected] of kept) {
    assert.deepEqual(imported(text), expected, text);
  }
});

test("Chinese keywords keep their previous scores", () => {
  assert.deepEqual(imported("修复登录问题"), VALUE);
  assert.deepEqual(imported("整理自动化脚本"), AUTO);
  assert.deepEqual(imported("沉淀方法论"), METHOD);
  assert.deepEqual(imported("端到端验收"), CHECK);
});
