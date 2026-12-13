# 内置模版：navy-report（藏青商务报告风）

`navy-report` 是 skill 的默认主题。`navy-brief` 保留为相同色值的兼容旧名称，不应再出现在新示例中。用户指定了参考图或风格描述时，可按其提取或生成新的 theme。

## 使用方式

```json
"theme": "navy-report"
```

或展开自定义（任一字段都可覆盖）：

```json
"theme": {
  "extends": "navy-report",
  "palette": ["#0C1B2E", "#F26B21", "#4A7BA6", "#8FA3D9", "#C9CFDA", "#667085"],
  "primary": "#0C1B2E",
  "accent": "#F26B21",
  "accentText": "#B83F08",
  "onAccent": "#FFFFFF",
  "background": "#F7F6F3",
  "text": "#17233B",
  "textSecondary": "#667085",
  "fontFamily": "Microsoft YaHei"
}
```

仓库的 `examples/` 目录包含三套主题样板。可分别查看咖啡试卖的图文配色、青瓷导览的明暗切换和风电月报的图表与表格。

## 设计令牌

| 角色 | 值 | 用法 |
| --- | --- | --- |
| 主色 primary | `#0C1B2E` 墨青 | 深色页背景、底部强调条、节标题文字、表格表头 |
| 强调 accent | `#F26B21` 机械橙 | 装饰线、序号圆、色块和图表当年系列；浅底文字不要直接使用 |
| 浅底强调文字 accentText | `#B83F08` 深橙 | 浅色页面上的关键数字、趋势和小标签 |
| 强调色块文字 onAccent | `#FFFFFF` | 位于 accent 填充之上的文字。navy-report 未显式定义该令牌，由回退补 `#FFFFFF`；要改需自行覆盖 |
| 页面背景 | `#F7F6F3` 米白 | 内容页底色（`$bg`） |
| 卡片 | `#FFFFFF` + 边框 `#E8E4DC` 1px + 圆角 14，无阴影 | 内容卡 |
| 深色页卡片 | `rgba(255,255,255,0.05)` + 边框 `rgba(255,255,255,0.12)`（源码写作 8 位 HEX `#FFFFFF10` / `#FFFFFF24`） | 封面/深色页数据卡 |
| 图表配色 | 当年 `#F26B21`、同期/次要 `#C9CFDA` | 两年对比图：橙色=当年，浅灰=上年 |

## 可选版式习惯

以下是该色板的一种用法，不是转换要求或固定母版；内容关系与用户参考优先。括号内为语义版式展开器的当前默认值，便于对照预览核对。

- **明暗交替节奏**：深色封面 → 浅色内容页 → 中间插一页深色"数据聚焦页"（超大数字）→ 浅色内容页 → 深色结尾页
- **节头**：橙色小方块（`x=pagePadding`, `y=48`, `6×44`，圆角 3）+ 英文小标签（11px，letterSpacing 2.6）+ 30px 粗体标题（`y=64`）
- **页脚**：细线 `y=684` + 左公司名 + 右页码（"ESTUN … · 0X / 10"，10px）
- **装饰**：细线、画布内轨道圆环、小色块；不要依赖对象越界裁切
- 卡片顶部可加 4px 橙色帽线区分层级

## 其他内置主题

以下主题来自原项目 PptxGenJS-Preview 的经典色板，直接使用 `"theme":"名称"` 即可；任一字段同样可用对象形式覆盖：

| 主题名 | 定位 | 主色 / 强调色 |
| --- | --- | --- |
| `default` | 内部兜底（通常不直接用） | `#4A90E2` / `#31AB78` |
| `business` | 商务/金融 | `#1E3A5F` / `#C9A96E` |
| `tech` | 科技/AI | `#0F172A` / `#06B6D4` |
| `health` | 医疗/健康 | `#166534` / `#10B981` |
| `education` | 教育/培训 | `#C2410C` / `#F97316` |
| `nature` | 环保/自然 | `#14532D` / `#D97706` |
| `creative` | 创意/设计 | `#581C87` / `#EC4899` |
| `minimal` | 极简/高级灰 | `#18181B` / `#52525B` |
| `warm` | 热情/暖色调 | `#7F1D1D` / `#DC2626` |
| `dark` | 深色/暗调 | `#0C0A09` / `#78716C` |

注意：`$1`…`$9` 的可用上限取决于当前主题 palette 长度（上述主题为 8–9 色，`navy-report` 为 6 色，`$7`~`$9` 对该主题无效，校验器会告警）。

## 从参考图 / 风格描述生成新模版

- **参考图**：使用当前环境可用的图像查看工具检查 → 按 `reference-image-analysis.md` 协议提取（`baseStyle` / `confidence` / `themeOverrides` / `typography` / `pageRules` / `recurringDecorations` / `renderStrategy`）→ 转成 theme 对象 + 布局决策
- **文字描述**：直接按下方速配公式生成 theme 对象：

```
1. background = 页面底色（深色底 → text 必须浅色）
2. primary = 出现频率最高的品牌/装饰色
3. accent = 与 primary 对比的点缀色（对比色或金属色）
4. palette = primary 起 + 同色系 3-5 色 + 灰阶 2 色，共 6-9 个
5. text / textSecondary = 主文字色 + 浅一阶灰
6. fontFamily：商务无衬线 Microsoft YaHei；人文衬线 SimSun/Georgia 放首位
```

复杂视觉风格（手绘/水墨/摄影/3D 纹理等没有稳定 PPT 等价物的）→ 默认只把复杂背景或插画局部栅格化，文字、数字、图表仍保持可编辑；见 `reference-image-analysis.md` 的 `hybrid` 模式。
