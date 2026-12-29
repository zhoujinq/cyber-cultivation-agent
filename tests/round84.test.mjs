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

const exponentFormats = [
  ["single-line", (x, y) => ['[{"title":"完成自动化脚本","type":"positive","delta":' + x + '},{"title":"无测试盲推代码","type":"demon","delta":' + y + '}]']],
  ["pretty-printed", (x, y) => ["[", "  {", '    "title": "完成自动化脚本",', '    "type": "positive",', '    "delta": ' + x, "  },", "  {", '    "title": "无测试盲推代码",', '    "type": "demon",', '    "delta": ' + y, "  }", "]"]],
  ["one record per line", (x, y) => ["[", '  {"title":"完成自动化脚本","type":"positive","delta":' + x + "},", '  {"title":"无测试盲推代码","type":"demon","delta":' + y + "}", "]"]]
];
const exponentContexts = [
  ["inside a backtick fence", (arr) => wrap([...arr, LIST], F + "text"), true],
  ["inside a backtick fence after a list", (arr) => wrap([LIST, ...arr, LIST]), false],
  ["inside a tilde fence", (arr) => wrap([LIST, ...arr, LIST], "~~~text"), false],
  ["outside fences", (arr) => [...arr, LIST], true],
  ["outside fences after a list", (arr) => [LIST, ...arr, LIST], false]
];

for (const [format, make] of exponentFormats) {
  for (const [context, arrange, startsWithArray] of exponentContexts) {
    test("47. Mixed JSON arrays with numeric exponents: " + format + ", " + context, () => {
      const cases = [
        ["1e+2", "-35", 100],
        ["3.5e+1", "-3.5e+1", 35],
        ["3500e-2", "-350E-1", 35],
        ["3.5E+1", "-3.5E1", 35],
        ["35e0", "-0.35e+2", 35],
        ["350E-1", "-3500e-2", 35]
      ];
      for (const [x, y, expected] of cases) {
        for (const eol of ["\n", "\r\n"]) {
          const records = [[A.title, "positive", expected], b];
          assert.deepEqual(
            parse(arrange(make(x, y)), eol),
            startsWithArray ? [...records, list] : [list, ...records, list],
            x + " / " + y
          );
        }
      }
    });
  }
}

function loadIndexer() {
  const code = html.match(/<script id="core-logic">([\s\S]*?)<\/script>/)[1]
    .replace("function parseSessionLog", "globalThis.__indexJsonArrays = indexJsonArrays;\n      function parseSessionLog");
  const sandbox = { globalThis: {}, console };
  vm.runInNewContext(code, sandbox);
  return sandbox.globalThis.__indexJsonArrays;
}

test("48. JSON array indexing agrees with JSON.parse for numbers, strings, escapes, and whitespace", () => {
  const index = loadIndexer();
  const cases = [];
  for (const token of [
    "0", "-0", "1", "1e+2", "3.5e+1", "-3.5E+1", "1e-2", "1E2", "1e+999", "0.0e-0",
    "+1", "1+", "+1e2", "1e+", "1e-", "1e", "1e+-2", "1e++2", "01", "-01", ".1", "1.",
    "1+2", "--1", "NaN", "Infinity", "true", "false", "null", "0x10"
  ]) {
    cases.push("[" + token + "]", "[\n" + token + "\n]", '[{"value":' + token + "}]");
  }
  for (let code = 0; code < 256; code++) {
    const ch = String.fromCharCode(code);
    cases.push(
      "[" + JSON.stringify(ch) + "]",
      JSON.stringify([{ key: [ch] }]),
      '["' + ch + '"]',
      "[1" + ch + "2]",
      "[1e" + ch + "2]",
      "[1," + ch + "2]",
      ch + "[1]",
      "[1]" + ch,
      "[\n" + ch + "\n1]"
    );
  }
  for (const cp of [0x2028, 0x2029, 0x3000, 0xfeff, 0xd800, 0xfffd]) {
    const ch = String.fromCharCode(cp);
    cases.push("[" + JSON.stringify(ch) + "]", "[1," + ch + "2]", ch + "[1]");
  }
  const escaped = [
    String.raw`["\/\b\f\n\r\t\"\\\u0041\uabcd\uD83D\uDE00"]`,
    String.raw`["\x41"]`,
    String.raw`["\u12G4"]`,
    String.raw`["\u123"]`,
    String.raw`["\u+123"]`,
    JSON.stringify(["完成 + 自动化 [ ] { } \\" , "😀", "\n"])
  ];
  cases.push(...escaped);

  let seed = 84;
  const rnd = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 4294967296 * n);
  };
  const pick = (values) => values[rnd(values.length)];
  const atoms = ["[", "]", "{", "}", ",", ":", '"', "\\", "+", "-", ".", "0", "1e+2", "e", "true", "null", " ", "\n", "\t", "\u00a0"];
  function generate(depth = 0) {
    const kind = rnd(depth < 3 ? 5 : 3);
    if (kind === 0) return JSON.stringify(Array.from({ length: rnd(4) }, () => pick(atoms)).join(""));
    if (kind === 1) return pick(["0", "-0", "12", "1.5", "1e+2", "3.5E+1", "-2e-3", "+1", "01"]);
    if (kind === 2) return pick(["true", "false", "null"]);
    const n = rnd(3);
    const items = Array.from({ length: n }, () => kind === 3 ? generate(depth + 1) : JSON.stringify(pick(atoms)) + ":" + generate(depth + 1));
    const sep = pick([",", ", ", ",\n"]);
    return kind === 3 ? "[" + items.join(sep) + "]" : "{" + items.join(sep) + "}";
  }
  for (let i = 0; i < 2000; i++) {
    let s = "[" + Array.from({ length: rnd(3) }, () => generate()).join(pick([",", ",\n  "])) + "]";
    if (i % 2 === 1) {
      const p = rnd(s.length + 1);
      s = rnd(2) ? s.slice(0, p) + pick(atoms) + s.slice(p) : s.slice(0, p) + s.slice(p + 1);
    }
    cases.push(s);
  }

  const isArray = (lines) => {
    try { return Array.isArray(JSON.parse(lines.join("\n"))); } catch { return false; }
  };
  for (const s of cases) {
    const lines = s.split(/\r?\n/);
    let last = lines.length - 1;
    while (last > 0 && !lines[last].trim()) last -= 1;
    const ends = index(lines);
    if (lines[0].trim().startsWith("[")) {
      assert.equal(ends.get(0) === last, isArray(lines), JSON.stringify(s));
    }
    for (const [start, end] of ends) {
      assert.ok(isArray(lines.slice(start, end + 1)), "indexed invalid JSON: " + JSON.stringify(s));
    }
  }
});

test("49. Mixed arrays preserve escaped strings and skip invalid exponent syntax", () => {
  const special = '完成自动化脚本 + [ ] { } "引号" \\ / \n\t \u0000 😀\u2028';
  const record = { ...A, note: special };
  for (const body of [
    ['[{"title":"完成自动化脚本","type":"positive","delta":1e+2,"note":' + JSON.stringify(special) + "}]"],
    ["[", '{"title":"完成自动化脚本","type":"positive","delta":1e+2,', ' "note":' + JSON.stringify(record.note) + "}", "]"]
  ]) {
    for (const input of [wrap([...body, LIST]), [...body, LIST]]) {
      assert.deepEqual(parse(input), [[A.title, "positive", 100], list]);
    }
  }
  for (const bad of ["+1", "1e+", "1e+-2", "1e++2", "1+2", "01e+2", "1.e+2"]) {
    const badRecord = '{"title":"完成自动化脚本","type":"positive","delta":' + bad + "}";
    for (const body of [["[" + badRecord + "]"], ["[", badRecord, "]"]]) {
      assert.deepEqual(parse(wrap([...body, LIST])), [list], bad);
      assert.deepEqual(parse(wrap(["[", ...body, "]", compact.replace('"delta":35', '"delta":3.5e+1'), LIST])), [[A.title, "positive", 35], b, list], bad);
    }
  }
});
