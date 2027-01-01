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
const titles = (res) => Array.from(res.entries, (e) => e.title);function parse(lines) { return Core.parseSessionLog(lines.join("\n"), NOW); }
function score(res) { return Array.from(res.entries).reduce((n, e) => n + Math.abs(e.delta), 0); }

test("29. Ordinary code inside backtick and tilde fences scores zero", () => {
  for (const fence of [F, F + "python", "~~~js"]) {
    const close = fence.startsWith("~") ? "~~~" : F;
    const res = parse([fence, "const result = deploy();", "print('修复脚本')", "pytest passed", "if (ok) {", "}", "-->", close]);
    assert.equal(res.entries.length, 0, fence);
    assert.equal(score(res), 0);
  }
  assert.equal(parse([F, "console.log('deploy');"]).entries.length, 0, "unclosed fence");
});

test("30. Fenced lists and JSON logs remain valid and parsing resumes after closing", () => {
  const res = parse([
    "围栏前的普通日志",
    F + "markdown",
    "- 自动化脚本落盘",
    "* 补齐核心结算测试",
    "+ [x] 完成新功能交付",
    "1. 整理本周复盘记录",
    '{"title":"无测试盲推代码","type":"demon","delta":-35}',
    '{"title":"修复 <!-- 注释显示","type":"positive","delta":10}',
    "普通代码输出内容",
    F,
    "围栏后的普通日志"
  ]);
  assert.deepEqual(titles(res), [
    "围栏前的普通日志", "自动化脚本落盘", "补齐核心结算测试", "完成新功能交付",
    "整理本周复盘记录", "无测试盲推代码", "修复 <!-- 注释显示", "围栏后的普通日志"
  ]);
  assert.equal(res.entries[5].delta, -35);
  assert.equal(res.entries[6].delta, 10);
});

test("31. Table separators, underlines and HTML comments score zero inside and outside fences", () => {
  const formatting = [
    "| --- | :---: | ---: |",
    "|---|---|",
    "--- | ---",
    "| --- |",
    "=======",
    "___",
    "----",
    "- - -",
    "<!-- 部署完成 -->",
    "<!--",
    "- 被注释掉的日志",
    '{"title":"被注释掉的 JSON"}',
    F,
    "-->",
    "<!-- 第一条 --><!-- 第二条 -->"
  ];
  for (const lines of [formatting, ["~~~~", ...formatting, "~~~~"]]) {
    const res = parse(lines);
    assert.equal(res.entries.length, 0, JSON.stringify(titles(res)));
  }
  const kept = parse(["- 交付新功能 <!-- 备注 -->", "<!-- 备注 --> 完成脚本编写", "| 交付项目 | 已完成 |"]);
  assert.deepEqual(titles(kept), ["交付新功能", "完成脚本编写", "| 交付项目 | 已完成 |"]);
});

test("32. A different fence marker inside a fence does not end it", () => {
  const res = parse([F + "text", "~~~", "console.log('hello');", F, "围栏外正常日志"]);
  assert.deepEqual(titles(res), ["围栏外正常日志"]);
  const crlf = Core.parseSessionLog(["~~~", "let value = 123;", "- 完成日志整理", "~~~"].join("\r\n"), NOW);
  assert.deepEqual(titles(crlf), ["完成日志整理"]);
});

test("33. Published version matches changelog", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.1.4");
  for (const name of ["README.md", "SKILL.md", "CHANGELOG.md", "index.html"]) {
    assert.ok(fs.readFileSync(path.join(ROOT, name), "utf8").includes(pkg.version), name);
  }
});

test("34. Closing a fence ends an unfinished HTML comment inside it; empty tasks score zero", () => {
  const res = parse(["~~~html", "<!-- unfinished", "~~~", "围栏外的正常日志", "- [x]", "~~~", "- [ ]", "~~~"]);
  assert.deepEqual(titles(res), ["围栏外的正常日志"]);
});
