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
const F = "\u0060".repeat(3);
const A = { title: "完成自动化脚本", type: "positive", delta: 35 };
const B = { title: "无测试盲推代码", type: "demon", delta: -35 };
const LIST = "- 无测试盲推旧版本";

function parse(lines, eol = "\n") {
  return Array.from(Core.parseSessionLog(lines.join(eol), NOW).entries, (e) => [e.title, e.type, e.delta]);
}
const row = (e) => [e.title, e.type, e.delta];
const a = row(A);
const b = row(B);
const list = ["无测试盲推旧版本", "demon", -35];
const prettyA = JSON.stringify(A, null, 2).split("\n");
const prettyB = JSON.stringify(B, null, 2).split("\n");
const openKeyA = ['{"title": "完成自动化脚本",', '  "type": "positive",', '  "delta": 35', "}"];
const closeKeyA = ["{", '  "type": "positive",', '  "delta": 35,', '  "title": "完成自动化脚本"}'];
const shapes = [["brace alone", prettyA], ["key on opening line", openKeyA], ["brace on closing line", closeKeyA]];

function wrap(body, fence = F) {
  return [fence, ...body, fence.startsWith("~") ? "~~~" : F];
}

for (const [name, obj] of shapes) {
  test("50. Pretty JSON object mixed with other logs outside fences (" + name + ")", () => {
    assert.deepEqual(parse([...obj, LIST]), [a, list]);
    assert.deepEqual(parse([LIST, ...obj]), [list, a]);
    assert.deepEqual(parse([LIST, ...obj, "完成新功能交付"]), [list, a, ["完成新功能交付", "positive", 40]]);
    assert.deepEqual(parse([...obj, JSON.stringify(B)]), [a, b]);
    assert.deepEqual(parse([JSON.stringify(B), ...obj]), [b, a]);
    assert.deepEqual(parse(["# 今日", ...obj]), [a]);
  });

  test("51. Pretty JSON object mixed with other logs inside fences (" + name + ")", () => {
    assert.deepEqual(parse(wrap([...obj, LIST], F + "json")), [a, list]);
    assert.deepEqual(parse(wrap([LIST, ...obj, LIST])), [list, a, list]);
    assert.deepEqual(parse(wrap([...obj, LIST], "~~~markdown")), [a, list]);
    assert.deepEqual(parse(wrap([...obj, ...JSON.stringify([B]).split("\n")])), [a, b]);
  });

  test("52. CRLF keeps mixed pretty JSON objects (" + name + ")", () => {
    assert.deepEqual(parse([...obj, LIST], "\r\n"), [a, list]);
    assert.deepEqual(parse(wrap([...obj, LIST]), "\r\n"), [a, list]);
  });
}

test("53. Consecutive pretty JSON objects import once each, in order", () => {
  assert.deepEqual(parse([...prettyA, ...prettyB]), [a, b]);
  assert.deepEqual(parse(wrap([...prettyB, ...prettyA, LIST])), [b, a, list]);
  assert.deepEqual(parse([...prettyA, ...JSON.stringify([B], null, 2).split("\n"), LIST]), [a, b, list]);
});

test("54. Pretty JSON objects keep nested values, escaped braces and blank lines", () => {
  const nested = { title: '修复 {括号} 与 "引号"', type: "crit", delta: 90, meta: { list: [{ x: 1 }], note: "}" } };
  const lines = JSON.stringify(nested, null, 2).split("\n");
  assert.deepEqual(parse([...lines, LIST]), [[nested.title, "crit", 90], list]);
  assert.deepEqual(parse(wrap([...lines, LIST])), [[nested.title, "crit", 90], list]);
  assert.deepEqual(parse(["{", "", '  "title": "完成自动化脚本",', "", '  "type": "positive",', '  "delta": 35', "}", LIST]), [a, list]);
  assert.deepEqual(parse(["  {", '    "title": "完成自动化脚本",', '    "type": "positive",', '    "delta": 35', "  }", LIST]), [a, list]);
});

test("55. Standalone pretty JSON objects and single-line JSON objects are unchanged", () => {
  assert.deepEqual(parse(prettyA), [a]);
  assert.deepEqual(parse(wrap(prettyB, "~~~json")), [b]);
  assert.deepEqual(parse([JSON.stringify(A), LIST]), [a, list]);
  assert.deepEqual(parse(wrap([JSON.stringify(B), LIST])), [b, list]);
});

test("56. Pretty JSON objects without a record title do not become key fragments", () => {
  const res = Core.parseSessionLog(["{", '  "foo": "bar"', "}", LIST].join("\n"), NOW);
  assert.deepEqual(Array.from(res.entries, (e) => e.title), ["无测试盲推旧版本"]);
  const empty = Core.parseSessionLog(wrap(["{", "}", LIST]).join("\n"), NOW);
  assert.deepEqual(Array.from(empty.entries, (e) => e.title), ["无测试盲推旧版本"]);
});

test("57. HTML comments still hide pretty JSON objects", () => {
  assert.deepEqual(parse(["<!--", ...prettyA, "-->", LIST]), [list]);
  assert.deepEqual(parse(wrap(["<!--", ...prettyA, "-->", LIST])), [list]);
  assert.deepEqual(parse(["<!--", ...prettyA, "-->", ...prettyB, LIST]), [b, list]);
});

test("58. Invalid or unfinished objects keep the previous behavior and do not swallow later logs", () => {
  const code = Core.parseSessionLog(wrap(["{", "  foo: 1,", "  bar: 2", "}", LIST]).join("\n"), NOW);
  assert.deepEqual(Array.from(code.entries, (e) => e.title), ["无测试盲推旧版本"]);
  const trailing = Core.parseSessionLog(["{", '  "title": "完成自动化脚本",', "}", LIST].join("\n"), NOW);
  assert.deepEqual(Array.from(trailing.entries, (e) => e.title), ['"title": "完成自动化脚本",', "无测试盲推旧版本"]);
  const unfinished = Core.parseSessionLog([F, "{", '  "title": "完成自动化脚本",', F, "完成新功能交付"].join("\n"), NOW);
  assert.deepEqual(Array.from(unfinished.entries, (e) => e.title), ["完成新功能交付"]);
  const crossing = Core.parseSessionLog([F, "{", '  "title": "完成自动化脚本",', F, "}", LIST].join("\n"), NOW);
  assert.deepEqual(Array.from(crossing.entries, (e) => e.title), ["无测试盲推旧版本"]);
});

test("59. Many pretty JSON objects mixed with logs parse within the time limit", () => {
  const lines = [];
  for (let i = 0; i < 3000; i++) lines.push(...prettyA, LIST);
  for (let i = 0; i < 3000; i++) lines.push("{");
  const started = performance.now();
  const res = Core.parseSessionLog(lines.join("\n"), NOW);
  const elapsed = performance.now() - started;
  assert.equal(res.entries.length, 6000);
  assert.ok(elapsed < 3000, "elapsed " + elapsed.toFixed(1) + "ms");
});
