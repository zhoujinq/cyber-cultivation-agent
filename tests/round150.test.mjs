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
const N = "\u00a0";
function wrap(body, fence = F) {
  return [fence, ...body, fence.startsWith("~") ? "~~~" : F];
}
const formats = [
  ["dash list", (lines) => ["- " + lines[0], ...lines.slice(1)]],
  ["star list", (lines) => ["* " + lines[0], ...lines.slice(1).map((l) => l ? "  " + l : l)]],
  ["plus list", (lines) => ["+ " + lines[0], ...lines.slice(1).map((l) => l ? "  " + l : l)]],
  ["ordered list", (lines) => ["1. " + lines[0], ...lines.slice(1).map((l) => l ? "   " + l : l)]],
  ["blockquote", (lines) => lines.map((l) => l ? "> " + l : ">")],
  ["NBSP", (lines) => lines.map((l) => N + N + l)],
];

test("60. The reported multiline JSON object in a list imports as one record", () => {
  const input = [
    "- {",
    '  "title": "完成自动化脚本",',
    '  "type": "positive",',
    '  "delta": 35',
    "}",
    "- 无测试盲推旧版本",
  ];
  assert.deepEqual(parse(input), [a, list]);
  const result = Core.parseSessionLog(input.join("\n"), NOW);
  assert.match(result.entries[0].id, /^imp-jsonl-/);
});

for (const [name, format] of formats) {
  test("61. Multiline object preserves surrounding logs outside and inside fences: " + name, () => {
    const obj = format(prettyA);
    assert.deepEqual(parse([...obj, LIST]), [a, list]);
    assert.deepEqual(parse([LIST, ...obj]), [list, a]);
    assert.deepEqual(parse([LIST, ...obj, "完成新功能交付"]), [list, a, ["完成新功能交付", "positive", 40]]);
    assert.deepEqual(parse([LIST, ...obj, LIST], "\r\n"), [list, a, list]);
    assert.deepEqual(parse(wrap([...obj, LIST], F + "markdown")), [a, list]);
    assert.deepEqual(parse(wrap([LIST, ...obj, LIST], "~~~")), [list, a, list]);
  });

  test("62. Nested values, escaped braces and alternate line splits: " + name, () => {
    const nested = {
      title: '修复 {括号} 与 "引号"\u00a0末尾',
      type: "crit",
      delta: 90,
      note: "> 保留引用符号\n- 保留列表符号",
      meta: { list: [{ x: 1 }], text: "}" },
    };
    const expected = [nested.title, "crit", 90];
    assert.deepEqual(parse([...format(JSON.stringify(nested, null, 2).split("\n")), LIST]), [expected, list]);
    const openKey = ['{"title": "完成自动化脚本",', "", '  "type": "positive",', '  "delta": 35}'];
    assert.deepEqual(parse([LIST, ...format(openKey), LIST]), [list, a, list]);
  });

  test("63. HTML comments hide contained multiline objects: " + name, () => {
    const obj = format(prettyA);
    assert.deepEqual(parse(["<!--", ...obj, "-->", LIST]), [list]);
    assert.deepEqual(parse(wrap(["<!--", ...obj, "-->", LIST])), [list]);
    assert.deepEqual(parse(["<!--", ...obj, "-->", ...format(prettyB), LIST]), [b, list]);
  });

  test("64. Multiline objects without a record title are skipped as a whole: " + name, () => {
    const res = Core.parseSessionLog([...format(["{", '  "foo": "bar"', "}"]), LIST].join("\n"), NOW);
    assert.deepEqual(Array.from(res.entries, (e) => [e.title, e.type, e.delta]), [list]);
  });
}

test("65. Consecutive list, quote, NBSP and existing JSON records keep their order", () => {
  const lines = [];
  for (const [, format] of formats) lines.push(...format(prettyA));
  lines.push(...prettyB, ...JSON.stringify([A, B], null, 2).split("\n"), LIST);
  const expected = [...formats.map(() => a), b, a, b, list];
  assert.deepEqual(parse(lines), expected);
  assert.deepEqual(parse(wrap(lines)), expected);
});

test("66. Nested blockquotes and mixed NBSP indentation are restored", () => {
  assert.deepEqual(parse([...prettyA.map((l) => "> > " + l), LIST]), [a, list]);
  assert.deepEqual(parse([...prettyA.map((l) => ">" + l), LIST]), [a, list]);
  const inner = prettyA.map((l, i) => i > 0 ? N + l.trimStart() : l);
  assert.deepEqual(parse([LIST, ...inner, LIST]), [list, a, list]);
  assert.deepEqual(parse(["- {", ...inner.slice(1), LIST]), [a, list]);
  assert.deepEqual(parse([...prettyA.map((l) => N + "> " + l), LIST]), [a, list]);
});

test("67. Unclosed containers do not consume a following valid container", () => {
  const unfinished = prettyB.slice(0, -1);
  const fragments = [
    ['"title": "无测试盲推代码",', "demon", -35],
    ['"type": "demon",', "positive", 20],
    ['"delta": -35', "positive", 20],
  ];
  assert.deepEqual(parse(["- {", ...unfinished.slice(1), "- {", ...prettyA.slice(1), LIST]), [...fragments, a, list]);
  assert.deepEqual(parse(["> {", "", ...prettyA, LIST]), [["> {", "positive", 20], a, list]);
  for (const [, format] of formats) {
    assert.deepEqual(parse([F, ...format(unfinished), F, ...format(prettyA), LIST]), [a, list]);
  }
});

test("68. Fenced code remains unscored beside contained JSON objects", () => {
  const code = ["const result = deploy();", "pytest passed", "<!--", ...formats[0][1](prettyB), "-->"];
  assert.deepEqual(parse(wrap([...code, ...formats[0][1](prettyA), ...code.slice(0, 2)])), [a]);
});

const invalidCases = [
  {"name":"dash ordinary","lines":["- 无测试盲推旧版本","- 完成新功能交付","  修复文档","  再次整理","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["完成新功能交付","positive",40],["修复文档","positive",40],["再次整理","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash ordinary fenced","lines":["```","- 完成新功能交付","  修复文档","  再次整理","- 无测试盲推旧版本","```"],"expected":[["完成新功能交付","positive",40],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash proseBraces","lines":["- 无测试盲推旧版本","- {这是普通文字","  完成新功能交付","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["{这是普通文字","positive",20],["完成新功能交付","positive",40],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash proseBraces fenced","lines":["```","- {这是普通文字","  完成新功能交付","  }","- 无测试盲推旧版本","```"],"expected":[["{这是普通文字","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash unquoted","lines":["- 无测试盲推旧版本","- {","    title: 完成自动化脚本","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["title: 完成自动化脚本","positive",35],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash unquoted fenced","lines":["```","- {","    title: 完成自动化脚本","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"dash trailing","lines":["- 无测试盲推旧版本","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35,","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35,","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash trailing fenced","lines":["```","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35,","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"dash unfinished","lines":["- 无测试盲推旧版本","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash unfinished fenced","lines":["```","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"dash suffix","lines":["- 无测试盲推旧版本","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  } 后面还有文字","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35","positive",20],["} 后面还有文字","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash suffix fenced","lines":["```","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  } 后面还有文字","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"dash mismatch","lines":["- 无测试盲推旧版本","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  ]","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash mismatch fenced","lines":["```","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  ]","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"dash internalNbsp","lines":["- 无测试盲推旧版本","- {","    \"title\":  \"完成自动化脚本\",","    \"type\": \"positive\"","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\":  \"完成自动化脚本\",","positive",35],["\"type\": \"positive\"","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash internalNbsp fenced","lines":["```","- {","    \"title\":  \"完成自动化脚本\",","    \"type\": \"positive\"","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"dash singleQuotes","lines":["- 无测试盲推旧版本","- {","    'title': '完成自动化脚本'","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["'title': '完成自动化脚本'","positive",35],["无测试盲推旧版本","demon",-35]]},
  {"name":"dash singleQuotes fenced","lines":["```","- {","    'title': '完成自动化脚本'","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"star ordinary","lines":["- 无测试盲推旧版本","* 完成新功能交付","  修复文档","  再次整理","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["完成新功能交付","positive",40],["修复文档","positive",40],["再次整理","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"star trailing","lines":["- 无测试盲推旧版本","* {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35,","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35,","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"star unfinished","lines":["- 无测试盲推旧版本","* {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"plus ordinary","lines":["- 无测试盲推旧版本","+ 完成新功能交付","  修复文档","  再次整理","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["完成新功能交付","positive",40],["修复文档","positive",40],["再次整理","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"plus trailing","lines":["- 无测试盲推旧版本","+ {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35,","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35,","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"plus unfinished","lines":["- 无测试盲推旧版本","+ {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"ordered ordinary","lines":["- 无测试盲推旧版本","1. 完成新功能交付","   修复文档","   再次整理","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["完成新功能交付","positive",40],["修复文档","positive",40],["再次整理","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"ordered trailing","lines":["- 无测试盲推旧版本","1. {","     \"title\": \"完成自动化脚本\",","     \"type\": \"positive\",","     \"delta\": 35,","   }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35,","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"ordered unfinished","lines":["- 无测试盲推旧版本","1. {","     \"title\": \"完成自动化脚本\",","     \"type\": \"positive\",","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote ordinary","lines":["- 无测试盲推旧版本","> 完成新功能交付","> 修复文档","> 再次整理","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> 完成新功能交付","positive",40],["> 修复文档","positive",40],["> 再次整理","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote ordinary fenced","lines":["```","> 完成新功能交付","> 修复文档","> 再次整理","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote proseBraces","lines":["- 无测试盲推旧版本","> {这是普通文字","> 完成新功能交付","> }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {这是普通文字","positive",20],["> 完成新功能交付","positive",40],["> }","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote proseBraces fenced","lines":["```","> {这是普通文字","> 完成新功能交付","> }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote unquoted","lines":["- 无测试盲推旧版本","> {",">   title: 完成自动化脚本","> }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   title: 完成自动化脚本","positive",35],["> }","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote unquoted fenced","lines":["```","> {",">   title: 完成自动化脚本","> }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote trailing","lines":["- 无测试盲推旧版本","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35,","> }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   \"title\": \"完成自动化脚本\",","positive",35],[">   \"type\": \"positive\",","positive",20],[">   \"delta\": 35,","positive",20],["> }","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote trailing fenced","lines":["```","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35,","> }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote unfinished","lines":["- 无测试盲推旧版本","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   \"title\": \"完成自动化脚本\",","positive",35],[">   \"type\": \"positive\",","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote unfinished fenced","lines":["```","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote suffix","lines":["- 无测试盲推旧版本","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35","> } 后面还有文字","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   \"title\": \"完成自动化脚本\",","positive",35],[">   \"type\": \"positive\",","positive",20],[">   \"delta\": 35","positive",20],["> } 后面还有文字","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote suffix fenced","lines":["```","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35","> } 后面还有文字","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote mismatch","lines":["- 无测试盲推旧版本","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35","> ]","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   \"title\": \"完成自动化脚本\",","positive",35],[">   \"type\": \"positive\",","positive",20],[">   \"delta\": 35","positive",20],["> ]","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote mismatch fenced","lines":["```","> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35","> ]","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote internalNbsp","lines":["- 无测试盲推旧版本","> {",">   \"title\":  \"完成自动化脚本\",",">   \"type\": \"positive\"","> }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   \"title\":  \"完成自动化脚本\",","positive",35],[">   \"type\": \"positive\"","positive",20],["> }","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote internalNbsp fenced","lines":["```","> {",">   \"title\":  \"完成自动化脚本\",",">   \"type\": \"positive\"","> }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"quote singleQuotes","lines":["- 无测试盲推旧版本","> {",">   'title': '完成自动化脚本'","> }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["> {","positive",20],[">   'title': '完成自动化脚本'","positive",35],["> }","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"quote singleQuotes fenced","lines":["```","> {",">   'title': '完成自动化脚本'","> }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp ordinary","lines":["- 无测试盲推旧版本","  完成新功能交付","  修复文档","  再次整理","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["完成新功能交付","positive",40],["修复文档","positive",40],["再次整理","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp ordinary fenced","lines":["```","  完成新功能交付","  修复文档","  再次整理","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp proseBraces","lines":["- 无测试盲推旧版本","  {这是普通文字","  完成新功能交付","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["完成新功能交付","positive",40],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp proseBraces fenced","lines":["```","  {这是普通文字","  完成新功能交付","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp unquoted","lines":["- 无测试盲推旧版本","  {","    title: 完成自动化脚本","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["title: 完成自动化脚本","positive",35],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp unquoted fenced","lines":["```","  {","    title: 完成自动化脚本","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp trailing","lines":["- 无测试盲推旧版本","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35,","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35,","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp trailing fenced","lines":["```","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35,","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp unfinished","lines":["- 无测试盲推旧版本","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp unfinished fenced","lines":["```","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp suffix","lines":["- 无测试盲推旧版本","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  } 后面还有文字","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35","positive",20],["} 后面还有文字","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp suffix fenced","lines":["```","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  } 后面还有文字","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp mismatch","lines":["- 无测试盲推旧版本","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  ]","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp mismatch fenced","lines":["```","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","  ]","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp internalNbsp","lines":["- 无测试盲推旧版本","  {","    \"title\":  \"完成自动化脚本\",","    \"type\": \"positive\"","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["\"title\":  \"完成自动化脚本\",","positive",35],["\"type\": \"positive\"","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp internalNbsp fenced","lines":["```","  {","    \"title\":  \"完成自动化脚本\",","    \"type\": \"positive\"","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp singleQuotes","lines":["- 无测试盲推旧版本","  {","    'title': '完成自动化脚本'","  }","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35],["'title': '完成自动化脚本'","positive",35],["无测试盲推旧版本","demon",-35]]},
  {"name":"nbsp singleQuotes fenced","lines":["```","  {","    'title': '完成自动化脚本'","  }","- 无测试盲推旧版本","```"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"unclosed list before fence","lines":["```","- {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","```","}","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"unclosed quote leaves container","lines":["> {",">   \"title\": \"完成自动化脚本\",",">   \"type\": \"positive\",",">   \"delta\": 35","}","- 无测试盲推旧版本"],"expected":[["> {","positive",20],[">   \"title\": \"完成自动化脚本\",","positive",35],[">   \"type\": \"positive\",","positive",20],[">   \"delta\": 35","positive",20],["无测试盲推旧版本","demon",-35]]},
  {"name":"unclosed nbsp before fence","lines":["```","  {","    \"title\": \"完成自动化脚本\",","    \"type\": \"positive\",","    \"delta\": 35","```","}","- 无测试盲推旧版本"],"expected":[["无测试盲推旧版本","demon",-35]]},
  {"name":"missing list separator","lines":["-{","  \"title\": \"完成自动化脚本\",","  \"type\": \"positive\",","  \"delta\": 35","}","- 无测试盲推旧版本"],"expected":[["\"title\": \"完成自动化脚本\",","positive",35],["\"type\": \"positive\",","positive",20],["\"delta\": 35","positive",20],["无测试盲推旧版本","demon",-35]]}
];

test("69. Ordinary lists and invalid, unfinished or trailing-comma objects retain baseline output", () => {
  for (const c of invalidCases) {
    assert.deepEqual(parse(c.lines), c.expected, c.name);
  }
});

test("70. Many contained objects and unfinished containers parse within the time limit", () => {
  for (const [name, format] of formats) {
    const lines = [];
    for (let i = 0; i < 1500; i++) lines.push(...format(prettyA), LIST);
    for (let i = 0; i < 1500; i++) lines.push(...format(["{"]));
    const started = performance.now();
    const res = Core.parseSessionLog(lines.join("\n"), NOW);
    const elapsed = performance.now() - started;
    assert.equal(res.entries.length, 3000 + (name === "blockquote" ? 1500 : 0));
    assert.ok(elapsed < 3000, "elapsed " + elapsed.toFixed(1) + "ms");
  }
});
