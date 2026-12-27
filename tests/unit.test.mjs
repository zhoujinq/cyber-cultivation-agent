import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_PATH = path.join(ROOT, "index.html");
const html = fs.readFileSync(INDEX_PATH, "utf8");

function loadCoreLogic() {
  const match = html.match(/<script id="core-logic">([\s\S]*?)<\/script>/);
  assert.ok(match, "index.html must contain <script id=\"core-logic\">");
  const sandbox = { globalThis: {}, console };
  sandbox.window = sandbox.globalThis;
  vm.runInNewContext(match[1], sandbox);
  assert.ok(sandbox.globalThis.CyberCultivationCore, "CyberCultivationCore must be exported");
  return sandbox.globalThis.CyberCultivationCore;
}

const Core = loadCoreLogic();

test("1. Nine-realm ladder boundaries and dual-condition bottleneck", () => {
  assert.equal(Core.REALMS.length, 9);
  assert.deepEqual(
    Array.from(Core.REALMS, (r) => r.name),
    ["炼气", "筑基", "金丹", "元婴", "化神", "炼虚", "合体", "大乘", "飞升"]
  );

  // Qi >= 100 with only 1 positive deed -> bottleneck at 炼气 (needs >= 3 positive)
  const bottlenecked = Core.calculateCultivation([
    { title: "单次高分正功", type: "positive", delta: 120 }
  ]);
  assert.equal(bottlenecked.qi, 120);
  assert.equal(bottlenecked.currentRealm.name, "炼气");
  assert.equal(bottlenecked.nextRealm.name, "筑基");
  assert.ok(bottlenecked.bottleneckReason && bottlenecked.bottleneckReason.includes("正功还差 2 次"));

  // Exactly meets 筑基: Qi=100, positive=3
  const foundation = Core.calculateCultivation([
    { title: "功1", type: "positive", delta: 35 },
    { title: "功2", type: "positive", delta: 35 },
    { title: "功3", type: "positive", delta: 30 }
  ]);
  assert.equal(foundation.qi, 100);
  assert.equal(foundation.currentRealm.name, "筑基");
  assert.equal(foundation.bottleneckReason, null);

  // Meets 金丹: Qi >= 260, positive >= 6, crit >= 1
  const goldenCore = Core.calculateCultivation([
    { title: "功1", type: "positive", delta: 40 },
    { title: "功2", type: "positive", delta: 40 },
    { title: "功3", type: "positive", delta: 40 },
    { title: "功4", type: "positive", delta: 40 },
    { title: "功5", type: "positive", delta: 30 },
    { title: "奇遇1", type: "crit", delta: 90 }
  ]);
  assert.equal(goldenCore.qi, 280);
  assert.equal(goldenCore.currentRealm.name, "金丹");

  // Max realm 飞升
  const ascensionEntries = [];
  for (let i = 0; i < 15; i++) ascensionEntries.push({ title: "奇遇" + i, type: "crit", delta: 100 });
  for (let i = 0; i < 35; i++) ascensionEntries.push({ title: "正功" + i, type: "positive", delta: 50 });
  const ascension = Core.calculateCultivation(ascensionEntries);
  assert.equal(ascension.currentRealm.name, "飞升");
  assert.equal(ascension.nextRealm, null);
  assert.equal(ascension.progressPercent, 100);
});

test("2. Demon penalty lower-bound protection (no negative Qi, no NaN, no Infinity)", () => {
  const res = Core.calculateCultivation([
    { title: "初始正功", type: "positive", delta: 20 },
    { title: "巨大心魔", type: "demon", delta: -9999 },
    { title: "非法 NaN 心魔", type: "demon", delta: "not-a-number" },
    { title: "非法 Infinity", type: "positive", delta: Infinity },
    { title: "再扣心魔", type: "demon", delta: -500 }
  ]);
  assert.equal(Number.isFinite(res.qi), true);
  assert.equal(Number.isNaN(res.qi), false);
  assert.ok(res.qi >= 0, "Qi must never drop below 0");
  for (const pt of res.series) {
    assert.ok(pt.qi >= 0 && Number.isFinite(pt.qi), "Every series point must be finite and >= 0");
  }
});

test("3. Positive/Demon ratio edge cases", () => {
  const empty = Core.calculateCultivation([]);
  assert.equal(empty.ratioText, "0 : 0");

  const onlyPos = Core.calculateCultivation([{ title: "正功", type: "positive", delta: 30 }]);
  assert.equal(onlyPos.ratioText, "∞");

  const mixed = Core.calculateCultivation([
    { title: "正1", type: "positive", delta: 30 },
    { title: "正2", type: "positive", delta: 30 },
    { title: "正3", type: "crit", delta: 80 },
    { title: "魔1", type: "demon", delta: -25 }
  ]);
  assert.equal(mixed.positiveToDemonRatio, 3);
  assert.equal(mixed.ratioText, "3.00 : 1");
});

test("4. Session log parser handles JSONL, malformed JSONL, and Markdown", () => {
  const raw = [
    '{"summary":"跨工具链打通 SOTA 自动流水线"}',
    '{broken json line',
    '{"empty":true}',
    "# 今日复盘",
    "- [x] 补齐端到端 E2E 测试全部全绿",
    "- [ ] 又囤了一堆教程没动手输出",
    "1. 无测试盲推代码导致回归"
  ].join("\n");
  const parsed = Core.parseSessionLog(raw, "2026-12-22T10:00:00.000Z");
  assert.equal(parsed.entries.length, 4);
  assert.equal(parsed.skippedLines, 2);
  assert.equal(parsed.entries[0].type, "crit");
  assert.equal(parsed.entries[1].type, "positive");
  assert.equal(parsed.entries[2].type, "demon");
  assert.equal(parsed.entries[3].type, "demon");
  assert.ok(parsed.entries[2].delta < 0);
  assert.ok(parsed.entries[3].delta < 0);
});

test("5. Bounty completion settles Qi once and blocks double-claiming", () => {
  const initial = Core.createDefaultState();
  const targetId = initial.bounties[0].id;
  const first = Core.completeBounty(initial, targetId, "2026-12-22T12:00:00.000Z");
  assert.ok(first.addedEntry);
  assert.equal(first.alreadyCompleted, false);
  assert.equal(first.state.entries.length, 1);
  assert.equal(first.state.bounties[0].completed, true);

  const second = Core.completeBounty(first.state, targetId, "2026-12-22T12:05:00.000Z");
  assert.equal(second.addedEntry, null);
  assert.equal(second.alreadyCompleted, true);
  assert.equal(second.state.entries.length, 1);
});

test("6. Markdown report export contains realm, Qi, ratio, entries, and bounties", () => {
  const sample = Core.createSampleLedger();
  const md = Core.generateMarkdownReport(sample, "2026-12-22T12:00:00.000Z");
  assert.ok(md.includes("# 赛博修仙 · 修炼战报 (2026-12-22)"));
  assert.ok(md.includes("累计灵力"));
  assert.ok(md.includes("正功 / 心魔比"));
  assert.ok(md.includes("## 三、下一阶段奇遇悬赏"));
});

test("7. XSS protection in escapeHtml and SVG renderer", () => {
  const payload = '<script>alert("xss")</script><img src=x onerror=\'hack()\'>&"';
  const escaped = Core.escapeHtml(payload);
  assert.equal(escaped.includes("<script>"), false);
  assert.equal(escaped.includes("<img"), false);
  assert.ok(escaped.includes("&lt;script&gt;"));
  assert.ok(escaped.includes("&quot;"));
  assert.ok(escaped.includes("&#39;"));

  const summary = Core.calculateCultivation([{ title: payload, type: "positive", delta: 35 }]);
  const svg = Core.renderQiTrendSvg(summary);
  assert.equal(svg.includes("<script>"), false);
  assert.ok(svg.includes("&lt;script&gt;"));
});

test("8. Corrupted localStorage fallback recovers cleanly", () => {
  const badStores = [
    { getItem: () => "{broken-json" },
    { getItem: () => "null" },
    { getItem: () => "[]" },
    { getItem: () => JSON.stringify({ entries: [null, { title: "", delta: NaN }, { title: "有效", delta: "abc" }], bounties: "bad" }) },
    { getItem: () => '{"__proto__":{"polluted":true},"entries":[]}' }
  ];
  for (const store of badStores) {
    const loaded = Core.loadStateFromStorage(store);
    assert.ok(Array.isArray(loaded.entries));
    assert.ok(Array.isArray(loaded.bounties) && loaded.bounties.length >= 1);
    assert.equal(({}).polluted, undefined);
  }
});

test("9. Zero external CDN dependencies in index.html", () => {
  assert.equal(/<script[^>]+src=/i.test(html), false, "No external <script src>");
  assert.equal(/<link[^>]+href=["']https?:/i.test(html), false, "No external <link href>");
  assert.equal(/@import\s+url\(/i.test(html), false, "No external CSS @import");
  assert.equal(/https?:\/\//i.test(html), false, "index.html must contain zero external URLs");
});

test("10. Strict zero-privacy scan across repository files", () => {
  const files = ["index.html", "SKILL.md", "README.md", "CHANGELOG.md", "package.json"];
  const forbidden = [
    /D:\\私人资料/i,
    /C:\\Users\\/i,
    /星尘智能|TP-Link|阿里云|Panny/i,
    /[a-zA-Z0-9._%+-]+@(gmail|qq|163|outlook)\.com/i,
    /\b1[3-9]\d{9}\b/
  ];
  for (const f of files) {
    const content = fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const re of forbidden) {
      assert.equal(re.test(content), false, `Privacy pattern ${re} matched in ${f}`);
    }
  }
});

test("11. Blank delta uses type default instead of becoming zero", () => {
  assert.equal(Core.sanitizeDelta("", "demon"), -20);
  assert.equal(Core.sanitizeDelta("   ", "positive"), 25);
  assert.equal(Core.sanitizeDelta(null, "crit"), 75);
  assert.equal(Core.sanitizeDelta(0, "demon"), 0);
});

test("12. Damaged type labels keep demon penalties negative", () => {
  const upper = Core.normalizeEntry({ title: "大写心魔", type: "DEMON", delta: -30 });
  assert.equal(upper.type, "demon");
  assert.equal(upper.delta, -30);
  const zh = Core.normalizeEntry({ title: "中文心魔", type: "心魔", delta: 30 });
  assert.equal(zh.type, "demon");
  assert.equal(zh.delta, -30);
  const parsed = Core.parseSessionLog('{"title":"无测试盲推","type":"DEMON","delta":-35}', "2026-12-26T00:00:00.000Z");
  assert.equal(parsed.entries[0].type, "demon");
  assert.equal(parsed.entries[0].delta, -35);
  const unknown = Core.parseSessionLog('{"title":"收藏教程但没动手输出","type":"mystery"}', "2026-12-26T00:00:00.000Z");
  assert.equal(unknown.entries[0].type, "demon");
});

test("13. String false in damaged save does not mark bounty completed", () => {
  const loaded = Core.loadStateFromStorage({
    getItem: () => JSON.stringify({
      entries: [],
      bounties: [{ id: "b1", title: "未完成悬赏", completed: "false", reward: 40 }]
    })
  });
  assert.equal(loaded.bounties[0].completed, false);
  const settled = Core.completeBounty(loaded, "b1", "2026-12-26T00:00:00.000Z");
  assert.equal(settled.alreadyCompleted, false);
  assert.ok(settled.addedEntry);
});

test("14. Duplicate ids are split so one delete or one settlement cannot hit two records", () => {
  const loaded = Core.loadStateFromStorage({
    getItem: () => JSON.stringify({
      entries: [
        { id: "same", title: "第一条", type: "positive", delta: 10 },
        { id: "same", title: "第二条", type: "positive", delta: 20 }
      ],
      bounties: [
        { id: "dup", title: "悬赏甲", reward: 40, completed: false },
        { id: "dup", title: "悬赏乙", reward: 80, completed: false }
      ]
    })
  });
  assert.equal(new Set(loaded.entries.map((e) => e.id)).size, 2);
  assert.equal(new Set(loaded.bounties.map((b) => b.id)).size, 2);
  const firstId = loaded.bounties[0].id;
  const settled = Core.completeBounty(loaded, firstId, "2026-12-26T00:00:00.000Z");
  assert.equal(settled.state.bounties.filter((b) => b.completed).length, 1);
  assert.equal(settled.state.entries.length, 3);
  const second = Core.completeBounty(settled.state, settled.state.bounties[1].id, "2026-12-26T00:01:00.000Z");
  assert.ok(second.addedEntry);
  assert.equal(second.state.bounties.filter((b) => b.completed).length, 2);
});

test("15. Zero-delta rows stay in the ledger but do not satisfy realm counts", () => {
  const res = Core.calculateCultivation([
    { title: "零1", type: "positive", delta: 0 },
    { title: "零2", type: "positive", delta: 0 },
    { title: "零3", type: "positive", delta: 0 },
    { title: "高分", type: "positive", delta: 100 }
  ]);
  assert.equal(res.qi, 100);
  assert.equal(res.positiveCount, 1);
  assert.equal(res.currentRealm.name, "炼气");
  assert.equal(res.series.length, 4);
});

test("16. completeBounty survives non-array entries and repeated settlement", () => {
  const broken = {
    bounties: [{ id: "bounty-cli-script", title: "脚本", type: "positive", reward: 45, category: "工具链突破", criteria: "落盘", completed: false }],
    entries: "broken"
  };
  const first = Core.completeBounty(broken, "bounty-cli-script", "2026-12-26T00:00:00.000Z");
  assert.ok(Array.isArray(first.state.entries));
  assert.equal(first.state.entries.length, 1);
  const second = Core.completeBounty(first.state, "bounty-cli-script", "2026-12-26T00:02:00.000Z");
  assert.equal(second.alreadyCompleted, true);
  assert.equal(second.state.entries.length, 1);
});

test("17. Storage getter failure falls back to default state", () => {
  const loaded = Core.loadStateFromStorage({
    getItem() { throw new Error("denied"); }
  });
  assert.equal(loaded.entries.length, 0);
  assert.ok(loaded.bounties.length >= 1);
  assert.equal(Core.saveStateToStorage(null, loaded), false);
});

test("18. JSONL explicit type without delta keeps the sign of that type", () => {
  const parsed = Core.parseSessionLog([
    '{"title":"写了自动化脚本","type":"demon"}',
    '{"title":"囤了一批教程没动手","type":"positive"}',
    '{"title":"打通跨工具链 SOTA","type":"demon","delta":90}'
  ].join("\n"), "2026-12-22T00:00:00.000Z");
  assert.equal(parsed.entries.length, 3);
  assert.equal(parsed.entries[0].type, "demon");
  assert.ok(parsed.entries[0].delta < 0, "demon import must store a negative delta");
  assert.equal(parsed.entries[1].type, "positive");
  assert.ok(parsed.entries[1].delta > 0, "positive import must store a positive delta");
  assert.ok(parsed.entries[2].delta < 0);
  const summary = Core.calculateCultivation(parsed.entries);
  assert.equal(summary.demonCount, 2);
  assert.equal(summary.positiveCount, 1);
});

test("19. Whole JSON array or pretty-printed JSON imports as records, not Markdown fragments", () => {
  const arr = Core.parseSessionLog('[{"title":"自动化脚本落盘"},{"title":"无测试盲推代码"}]', "2026-12-22T00:00:00.000Z");
  assert.equal(arr.entries.length, 2);
  assert.equal(arr.entries[0].type, "positive");
  assert.equal(arr.entries[1].type, "demon");

  const prettyArr = Core.parseSessionLog('[\n  {"title":"自动化脚本落盘"},\n  {"title":"无测试盲推代码"}\n]', "2026-12-22T00:00:00.000Z");
  assert.equal(prettyArr.entries.length, 2);

  const prettyObj = Core.parseSessionLog('{\n  "title": "自动化脚本落盘",\n  "type": "demon"\n}', "2026-12-22T00:00:00.000Z");
  assert.equal(prettyObj.entries.length, 1);
  assert.equal(prettyObj.entries[0].title, "自动化脚本落盘");
  assert.equal(prettyObj.entries[0].type, "demon");
  assert.ok(prettyObj.entries[0].delta < 0);

  // 普通 JSONL 仍按行解析
  const jsonl = Core.parseSessionLog('{"title":"自动化脚本落盘"}\n{"title":"无测试盲推代码"}', "2026-12-22T00:00:00.000Z");
  assert.equal(jsonl.entries.length, 2);
});

test("20. Markdown code fences and horizontal rules are not scored as entries", () => {
  const parsed = Core.parseSessionLog(["\u0060\u0060\u0060markdown", "- 自动化脚本落盘", "\u0060\u0060\u0060", "***", "___", "- 无测试盲推代码"].join("\n"), "2026-12-22T00:00:00.000Z");
  assert.equal(parsed.entries.map((e) => e.title).join("|"), "自动化脚本落盘|无测试盲推代码");
});

test("21. Report and ledger dates follow the local calendar, invalid timestamps are dropped", () => {
  const prevTz = process.env.TZ;
  process.env.TZ = "Asia/Shanghai";
  try {
    const md = Core.generateMarkdownReport(Core.createDefaultState(), "2026-12-26T17:30:00.000Z");
    assert.ok(md.includes("# 赛博修仙 · 修炼战报 (2026-12-27)"), md.split("\n")[0]);
    const sameDay = Core.generateMarkdownReport(Core.createDefaultState(), "2026-12-22T12:00:00.000Z");
    assert.ok(sameDay.includes("(2026-12-22)"));
    const dateOnly = Core.generateMarkdownReport(Core.createDefaultState(), "2026-12-22");
    assert.ok(dateOnly.includes("(2026-12-22)"));
    assert.equal(Core.formatLocalDate("2026-12-26T17:30:00.000Z"), "2026-12-27");
    assert.equal(Core.formatLocalDate("2026-12-10"), "2026-12-10");
  } finally {
    if (prevTz === undefined) delete process.env.TZ; else process.env.TZ = prevTz;
  }
  assert.equal(Core.formatLocalDate("garbage"), "");
  const bad = Core.normalizeEntry({ title: "坏时间", timestamp: "garbage" });
  assert.notEqual(bad.timestamp, "garbage");
  assert.ok(Number.isFinite(Date.parse(bad.timestamp)));
  const imported = Core.parseSessionLog('{"title":"自动化","timestamp":"yesterday"}', "2026-12-22T00:00:00.000Z");
  assert.equal(imported.entries[0].timestamp, "2026-12-22T00:00:00.000Z");
  assert.ok(html.includes("Core.formatLocalDate(e.timestamp)"), "ledger should show local date");
});
