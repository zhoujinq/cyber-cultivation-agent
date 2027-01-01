# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.6] - 2027-01-02

### Fixed
- 日志导入时，英文关键词按完整单词匹配。prefix、process、client、clipboard、surpassed 等只是包含 pr、fix、cli、passed 的普通单词，不再被估成真价值、自动化或硬验收，按日常修炼 +20 记录。PR、PRs、fix、fixed、bugfix、hotfix、deploy、deployed、deployment、cli、skill、skills、hook、hooks、passed 等独立关键词及常见词形仍按原分值估算。

## [0.1.5] - 2027-01-01

### Fixed
- Markdown 列表项、引用块以及以不换行空格（U+00A0）缩进的多行美化 JSON 对象按一条记录导入，不再拆成键值碎片或错误计分。

## [0.1.4] - 2027-01-01

### Fixed
- 多行美化的 JSON 对象与其他日志混合时，围栏内外都按一条记录导入，不再拆成键值碎片，也不会在围栏内被静默漏掉。

## [0.1.3] - 2026-12-29

### Fixed
- 修复混合日志中含正指数（如 1e+2、3.5e+1）的 JSON 数组未导入的问题。
- 代码围栏内外的单行或多行 JSON 数组与其他日志混合时，按记录逐条导入，并保留同一区域的其他日志。
- 修复嵌套的无效 JSON 数组导致导入耗时平方级增长的问题。
- 统一页面、README 与 SKILL.md 的版本标识。

## [0.1.2] - 2026-12-29

### Fixed
- 代码围栏内的普通代码不再计分；保留围栏内带列表标记的日志和有效 JSON 日志。
- 表格分隔行、下划线及单行或多行 HTML 注释不计分。
- 围栏内美化 JSON 按记录导入。
- Markdown 战报中的多行标题、备注和悬赏内容合并为单行。
- 用示例账本覆盖现有进度前增加确认。
- 删除记录或结功后保留键盘焦点。
- 统一页面、README 与 SKILL.md 的版本标识。

## [0.1.1] - 2026-12-26

### Fixed
- 损坏存档里的 `completed: "false"` 不再被当成已结功。
- 重复 id 的账本记录和悬赏在读取时拆开，删除一条或结功一条不会连带另一条。
- 大小写或中文类型标签不再把心魔扣分翻成正功。
- 空白灵力变动改用该类型的默认值，不再记成 0。
- 零变动记录保留在流水中，但不计入渡劫所需的正功、奇遇或心魔次数。
- 悬赏结算在 entries 不是数组时仍能入账，并且重复 id 只结算当前这一条。
- 浏览器禁止访问 localStorage 时页面仍可打开；保存失败会提示。
- 其他标签页改写存档后，当前页会重新读取。
- 清空重置前先确认。
- JSONL 只写类型不写 delta 时，灵力符号跟随类型，心魔不再存成正数。
- 整段 JSON 数组或美化的多行 JSON 按记录导入，不再被拆成 Markdown 碎片。
- Markdown 代码围栏与分隔线不再被记成 +20 的日常修炼。
- 战报标题、流水日期和下载文件名按本地日期显示；无法解析的时间戳回退为导入时间。

### Added
- 键盘焦点描边、模块按钮的当前项标记与左右方向键切换、删除按钮的可读名称。
- 覆盖上述边界的离线回归测试，以及 1440×900 / 390×844 无头浏览器检查。

## [0.1.0] - 2026-12-22

### Added
- 核心纯函数修仙结算引擎（`<script id="core-logic">`）：9 重境界双门槛渡劫、正功 / 奇遇暴击 / 心魔扣分、灵力下限保护与防 `NaN` 护栏。
- 模块 A：道行面板、九重境界阶梯与近 10 次纯 SVG 灵力趋势图（含境界里程碑虚线）。
- 模块 B：手动记功台、通用 JSONL / Markdown 会话日志关键词估算导入器、虚构示例账本与损坏 `localStorage` 兜底。
- 模块 C：可筛选与自定义的奇遇悬赏池、一键结功入账（防重复领奖）及 Markdown 修炼战报复制/下载。
- 跨 Agent 标准技能文档 `SKILL.md`（自动结算口径、防刷分护栏与周结战报协议）。
- 完整自动化单元测试（`tests/unit.test.mjs`）与桌面/移动端无头 Chrome E2E 测试（`tests/e2e.mjs`）。
