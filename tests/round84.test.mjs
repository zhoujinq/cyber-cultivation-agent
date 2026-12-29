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
const a = [A.title, "positive", 35];
const b = [B.title, "demon", -35];
const list = ["无测试盲推旧版本", "demon", -35];
const compact = JSON.stringify([A, B]);
const pretty = JSON.stringify([A, B], null, 2).split("\n");
const perRecord = ["[", JSON.stringify(A) + ",", JSON.stringify(B), "]"];
const formats = [["single-line", [compact]], ["pretty-printed", pretty], ["one record per line", perRecord]];

function wrap(body, fence = F) {
  return [fence, ...body, fence.startsWith("~") ? "~~~" : F];
}

for (const [name, arr] of formats) {
  test("35. Fenced " + name + " JSON array followed by a list imports every record once", () => {
    assert.deepEqual(parse(wrap([...arr, LIST], F + "text")), [a, b, list]);
    assert.deepEqual(parse(wrap([LIST, ...arr, LIST])), [list, a, b, list]);
  });

  test("36. Tilde fences and CRLF support " + name + " JSON arrays", () => {
    const input = wrap([...arr, LIST], "~~~markdown");
    assert.deepEqual(parse(input), [a, b, list]);
    assert.deepEqual(parse(input, "\r\n"), [a, b, list]);
    assert.deepEqual(parse(wrap([...arr, LIST]), "\r\n"), [a, b, list]);
  });

  test("37. JSON arrays mixed with logs outside fences: " + name, () => {
    assert.deepEqual(parse([...arr, LIST]), [a, b, list]);
    assert.deepEqual(parse([LIST, ...arr, "完成新功能交付"]), [list, a, b, ["完成新功能交付", "positive", 40]]);
    assert.deepEqual(parse([LIST, ...arr], "\r\n"), [list, a, b]);
  });
}

test("38. Mixed JSON arrays ignore non-record elements", () => {
  const values = [null, 12, true, "修复脚本的普通字符串", [A], {}, A, ["修复脚本"], B];
  for (const arr of [[JSON.stringify(values)], JSON.stringify(values, null, 2).split("\n")]) {
    assert.deepEqual(parse(wrap([...arr, LIST])), [a, b, list]);
    assert.deepEqual(parse([...arr, LIST]), [a, b, list]);
  }
});

test("39. Code following a JSON array scores zero inside fences", () => {
  const code = ["const result = deploy();", "pytest passed", "[1, 2, 3]", "[]"];
  for (const [, arr] of formats) {
    assert.deepEqual(parse(wrap([...arr, ...code])), [a, b]);
    assert.deepEqual(parse(wrap([...code, ...arr, ...code, LIST])), [a, b, list]);
  }
  const invalid = [
    "[1, 2, 3]",
    '["修复脚本", null, false]',
    "[修复脚本]",
    "[{title: '修复脚本'}]",
    JSON.stringify([A]) + ".forEach(deploy)",
    "[",
    JSON.stringify(A) + ",",
    "]"
  ];
  const res = Core.parseSessionLog(wrap(invalid).join("\n"), NOW);
  assert.equal(res.entries.length, 0);
});

test("40. Multiple arrays and escaped brackets preserve order and record boundaries", () => {
  const special = { title: '修复 [括号] "引号" \\ 路径', type: "crit", delta: 90, note: "<!-- 未结束\n下一行" };
  assert.deepEqual(
    parse([F + "text", compact, JSON.stringify([special]), ...JSON.stringify([B], null, 2).split("\n"), LIST, F, "完成新功能交付"]),
    [a, b, [special.title, "crit", 90], b, list, ["完成新功能交付", "positive", 40]]
  );
  assert.deepEqual(parse([F, compact, LIST]), [a, b, list], "unclosed fence");
});

test("41. Standalone arrays and fenced lists retain existing behavior", () => {
  for (const [, arr] of formats) {
    assert.deepEqual(parse(arr), [a, b]);
    assert.deepEqual(parse(wrap(arr)), [a, b]);
    assert.deepEqual(parse(wrap(arr, "~~~json"), "\r\n"), [a, b]);
  }
  assert.deepEqual(parse(wrap([LIST, "* 完成新功能交付", JSON.stringify(A)])), [list, ["完成新功能交付", "positive", 40], a]);
  assert.deepEqual(parse(["[参考文档](docs)"]), [["[参考文档](docs)", "positive", 20]]);
});

test("42. Ordinary fenced code scores zero", () => {
  for (const fence of [F, "~~~"]) {
    const res = Core.parseSessionLog(wrap(["const items = [1, 2];", "print('修复脚本')", "[1, 2, 3]", "[", "  4,", "  5", "]", "pytest passed"], fence).join("\n"), NOW);
    assert.equal(res.entries.length, 0);
  }
});

test("43. HTML comments hide JSON arrays and unfinished comments do not consume later logs", () => {
  for (const fence of [F, "~~~"]) {
    assert.deepEqual(parse(wrap(["<!--", compact, ...pretty, "-->", compact, LIST], fence)), [a, b, list]);
    assert.deepEqual(parse([fence, "<!-- unfinished", compact, fence, compact, LIST]), [a, b, list]);
    assert.deepEqual(parse([fence, "<!-- unfinished", fence, ...wrap([compact, LIST])]), [a, b, list]);
  }
  assert.deepEqual(parse(["<!--", compact, ...perRecord, "-->", LIST, compact]), [list, a, b]);
});

test("44. An unfinished array does not cross a closing fence", () => {
  assert.deepEqual(parse([F, "[", JSON.stringify(A) + ",", "unfinished code", F, "完成新功能交付"]), [["完成新功能交付", "positive", 40]]);
});

test("45. Valid arrays nested inside an invalid fenced array are still imported", () => {
  assert.deepEqual(parse(wrap(["[", compact, "x", ...pretty, "]", LIST])), [a, b, a, b, list]);
});

test("46. Pathological nested and unclosed arrays are parsed within the time limit", () => {
  const n = 8000;
  const opens = Array(n).fill("[");
  const closes = Array(n).fill("]");
  const cases = [
    { body: [...opens, "x", ...closes, JSON.stringify([A])], expected: [a] },
    { body: [...opens, JSON.stringify([A])], expected: [a] },
    { body: Array(n).fill("[x]"), expected: [] },
    { body: [...opens, "]".repeat(n) + " x"], expected: [] },
    { body: [...opens, '{"title": }', ...closes], expected: [] }
  ];
  for (const { body, expected } of cases) {
    const start = performance.now();
    const result = parse(wrap(body));
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 500, "解析耗时 " + elapsed.toFixed(1) + "ms，应小于 500ms");
    assert.deepEqual(result, expected);
  }
});
