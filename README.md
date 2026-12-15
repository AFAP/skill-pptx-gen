# AI PPT 生成器

`ppt-gen` 从主题、文档、数据或参考图开始创作。用一份 `deck.json` 生成可改字的网页预览和可编辑的 PowerPoint 文件，改稿后还能重新构建并核对两端效果。

## 管线

```text
Creative DSL ───┐
Compact DSL ────┼─> canonical primitive scene ─> Konva 预览
WebSlide HTML ──┘                           └─> PptxGenJS ─> PPTX + 转换报告
```

- Creative DSL 是重要页面的默认创作方式；`styleClass/group/repeat/anchor` 让自由构图保持低 token。
- WebSlide 适合网页式构图：Flex/Grid 负责布局，只有带 `data-ppt` 的节点进入 PPTX。
- Compact 语义版式适合目录、章节、普通列表和快速交付，不再承担整套 deck 的创作上限。
- primitive scene 是两端共用的唯一稳定中间层。
- 默认严格构建；不支持的元素、缺失图片和转换异常不会被静默丢弃。
- 文本、形状、图表、表格保持可编辑；图片与 SVG 会在报告中标为 `rasterized`。
- 创作时可发现并调用当前 agent 本地可用的生图技能，为适合的页面生成局部插画、场景或背景；没有该能力时继续正常制作，详见 [按需生图](references/image-generation.md)。

## 快速开始

需要 Node.js **20.9.0 或更高版本**（与可选 SVG 转换依赖 sharp 的最低要求一致）。

```bash
npm ci
node tools/doctor.mjs

# 从海上风电月报源稿生成网页预览、可编辑 PPTX 和转换报告
node tools/build_all.mjs examples/wind.deck.json -o output
```

生成物包括 `*.preview.html`、`*.pptx`、`*.report.json` 和记录源文件/产物 SHA-256 的 `*.build.json`。各步骤使用同一源快照，全部成功才发布；构建失败会保留上一套完整产物。最终交付要求报告的 `failed`、`skipped` 均为 0。

## 在网页里改稿

- 左侧缩略图可以跳页。单击文字即可调整字号、颜色、粗斜体、下划线与对齐。双击文字改内容，双击普通图片换图，也可拖动裁切。
- 「排版检查」汇总源稿校验和浏览器实测结果。按页定位溢出、越界和低对比度等问题，修改后自动复查。
- 用 Ctrl/Cmd + Z 撤销，Ctrl/Cmd + Shift + Z 重做。已确认的修改和逐页意见自动保存到本机浏览器，重开同一份预览时可选恢复。
- 用「下载源稿」保留后续编辑能力，用「导出 PPTX」交付。批注意见可另行复制。纯审阅预览可用 `make_preview --no-edit`。

详细操作和本地存储限制见 [网页编辑与恢复](references/cli.md)。会场汇报和传阅版的设计差异见 [起稿与试排](references/brief-to-design.md)。

首次使用或环境变化后运行 `npm run doctor`。SVG 任务加 `--require-svg`，WebSlide 或浏览器实测任务加 `--require-browser`；两者可同时使用，如 `npm run doctor -- --require-svg --require-browser`。默认缺少可选能力只提示；显式要求的能力不可用时返回非零退出码。`--json` 提供结构化诊断。

## 市场发布包

```bash
npm run release:pack -- -o dist/ppt-gen.zip
npm run release:verify -- dist/ppt-gen.zip --check-browser
```

第一条命令生成白名单 ZIP，逐文件 SHA-256 清单位于 ZIP 内的 `package-manifest.json`，ZIP 自身的校验值另存为 `*.zip.sha256`。第二条在系统临时目录解压，重新 `npm ci`，实测 SVG、严格构建及可选的 Chrome/Edge 检查，并在 ZIP 旁生成 `*.verify.json`。重新打包会清除同名旧验收报告；只上传通过最新验收的 ZIP。不指定 `-o` 时默认包名包含当前版本号。完整流程和打包范围见 [发布说明](docs/releasing.md)。

仓库与市场 ZIP 都采用低层级结构（`根目录/资源目录/文件`）：工具平铺在 `tools/`，测试及输入平铺在 `tests/`，示例及图片平铺在 `examples/`。`npm run check:layout` 防止维护目录重新嵌套，测试和打包也会执行该检查；ZIP 另查目录深度与相对 import 完整性，本地验收后还需通过平台解析。

## 八种设计参考

[设计参考库](references/design-library.md) 展示极简商务、咨询分析、科技发布会、杂志编辑、东方美学、创意插画、工业工程和学术答辩八种方向。下图来自桌面 PowerPoint，每页的讲者备注解释了构图选择。[八页源稿](references/design-samples.deck.json)和四张配图随技能发布，示例数据为模拟数据。

[![八种演示风格的 PowerPoint 实际效果](screenshot/design-samples.png)](screenshot/design-samples.png)

```bash
node tools/build_all.mjs references/design-samples.deck.json -o output/design
```

在网页「排版检查」里可以查看整套设计建议。连续多页构图雷同、圆角框或图标过多、主次不明显、图表缺解读、过渡页接近正文时，点击建议可跳到对应页。转换报告的 `design.suggestions` 记录相同建议，供人工取舍，不阻止导出。

## 三套可编辑样板

| 早八咖啡 · 车站店早餐试卖 | 青瓷小展 · 釉里的天光 | 岬湾海上风电场 · 6 月运维月报 |
| --- | --- | --- |
| [![咖啡试卖四页总览](examples/coffee.png)](examples/coffee.png) | [![青瓷小展四页总览](examples/kiln.png)](examples/kiln.png) | [![运维月报四页总览](examples/wind.png)](examples/wind.png) |
| 复古插画、分时段柱状图与盈亏测算 | 器物、釉面与制陶过程的近景导览 | 海上作业摄影、趋势折线图与运维表格 |
| [PPTX](examples/coffee.deck.pptx) · [网页](examples/coffee.deck.preview.html) · [源稿](examples/coffee.deck.json) · [报告](examples/coffee.deck.report.json) | [PPTX](examples/kiln.deck.pptx) · [网页](examples/kiln.deck.preview.html) · [源稿](examples/kiln.deck.json) · [报告](examples/kiln.deck.report.json) | [PPTX](examples/wind.deck.pptx) · [网页](examples/wind.deck.preview.html) · [源稿](examples/wind.deck.json) · [报告](examples/wind.deck.report.json) |

点击缩略图查看 PowerPoint 实际渲染的四页总览。网页请下载到本地打开，可双击修改文字。重新构建时请将源稿与对应 JPG 放在同一目录。样板使用微软雅黑，青瓷标题使用华文宋体（STSong）。经营与运维数据均为模拟数据，[七张配图及生成提示词](docs/example-assets.md) 可供复用。

## 核对网页和 PowerPoint

在[网页改稿界面截图](screenshot/coffee-review.png)里，咖啡封面的“试卖计划”已改为“试卖方案”，下方还填写了一条改稿意见。可以直接导出修改后的源稿和 PPTX，也可以复制整套改稿清单。

下面三组截图取自同一批样板。左侧是 Chrome 渲染的网页画布，右侧是桌面版 PowerPoint 打开 PPTX 后导出的同一页。点击图片可查看原尺寸。

| Chrome 网页预览 | PowerPoint 实际效果 |
| --- | --- |
| [![咖啡第 2 页，柱状图与时间标签](screenshot/coffee-chart-web.png)](screenshot/coffee-chart-web.png) | [![咖啡第 2 页，原生柱状图](screenshot/coffee-chart-powerpoint.png)](screenshot/coffee-chart-powerpoint.png) |
| [![青瓷第 3 页，釉面特写与标题换行](screenshot/kiln-glaze-web.png)](screenshot/kiln-glaze-web.png) | [![青瓷第 3 页，图片裁切与标题换行](screenshot/kiln-glaze-powerpoint.png)](screenshot/kiln-glaze-powerpoint.png) |
| [![风电第 3 页，停机时间明细](screenshot/wind-table-web.png)](screenshot/wind-table-web.png) | [![风电第 3 页，原生表格](screenshot/wind-table-powerpoint.png)](screenshot/wind-table-powerpoint.png) |

在装有 Chrome 或 Edge 以及桌面版 PowerPoint 的 Windows 上，运行快速开始的构建命令后，可继续执行以下检查。

```powershell
./tools/check_powerpoint.ps1 -Pptx output/wind.deck.pptx -Preview output/wind.deck.preview.html -OutputDir output/review
```

检查结果见 `output/review/comparison.json`。脚本比较页数、文本框内容和行数，提示可能的文字溢出。对照 `web/` 与 `powerpoint/` 下的同页截图，检查图片裁切、表格、图表标签和字体。详见 [命令与编辑](references/cli.md)。

## 输入方式

长文档、研究报告或多章节材料不要直接逐段塞进幻灯片。先按 [长文档拆页工作流](references/content-to-deck.md) 形成页面计划，再按 [AI 自由创作工作流](references/creative-authoring.md) 逐页选择 Creative DSL、WebSlide、Compact 或 Hybrid。

### Creative DSL

Creative DSL 直接组合可编辑 primitive，并在源文件中支持样式类、相对分组、数据重复器和锚点定位。它们在构建前统一展开，不会让 Konva 与 PPTX 产生两套实现。完整语法见 [PPT-DSL primitive 规范](references/dsl-schema.md)。

### 紧凑语义版式

```json
{
  "dslVersion": 3,
  "style": "clean-minimal",
  "slides": [
    {
      "layout": "cards",
      "title": "核心能力",
      "items": [
        { "title": "可编辑", "body": "文字、形状、图表和表格保留为 PPT 对象" },
        { "title": "可追踪", "body": "每个元素都有转换状态" }
      ]
    }
  ]
}
```

内置版式和字段见 [紧凑语义版式](references/layout-dsl.md)。

### 形状库

标准图形（流程、层级、对比、汇聚、星形、扇形、括号…）用形状库而不是手拼路径：

```json
{ "elType": "shape-preset", "shape": "hexagon", "x": 80, "y": 160, "width": 200, "height": 110, "fill": "$primary" }
```

91 个形状对应 OOXML preset，PowerPoint 按原生公式绘制，预览端由 `core/shape-geometry.mjs`
用**同一套几何构造**画出等价路径——两端不各写一份形状公式。形状分三级可信度：

- `preset`（62 个）：两端几何严格一致，不告警；
- `aspect`（11 个，星形族与 pentagon）：非等比包围盒下 PowerPoint 有额外轴向缩放，会告警；
- `approximate`（18 个）：曲线控制点或内部细节为等价构造，会告警。

完整清单与参数见 [形状库](references/shape-library.md)。

### WebSlide

```html
<section class="ppt-slide" data-ppt-slide>
  <article data-ppt="shape">
    <h2 data-ppt="text">可编辑标题</h2>
  </article>
</section>
```

WebSlide 只提取显式标记的节点。支持范围与降级规则见 [WebSlide 协议](references/webslide.md)。

## 默认样式

[默认样式](references/styles.md) 提供九个常用预设。用 `theme` 选择配色、字体和留白等默认值，按每页内容安排构图。

未指定样式时默认使用 `navy-report`；`navy-brief` 仅作为旧名称兼容。

## 常用命令

```bash
node tools/check_deck.mjs deck.json --json
node tools/make_preview.mjs deck.json -o preview.html
node tools/build_pptx.mjs deck.json -o out.pptx --report out.report.json
node tools/check_preview.mjs preview.html --json --screenshots output/slides
npm test
npm run test:browser
```

`--allow-partial` 只用于用户明确接受不完整调试输出的情况。`build_pptx --no-validate` 会跳过校验直接构建，只用于定位构建阶段问题，不得用来掩盖转换错误；`build_all` 没有该参数，它总是先做严格校验。

常用可选参数：`--base-dir <目录>`（图片相对路径基准，`build_all` 自动传入原 deck 目录）、`--scale 0.75`（预览显示比例）、`make_preview --no-edit`（纯审阅预览）、`make_preview --no-embed-images`（不内嵌图片）、`build_pptx --skip-images`（跳过图片预取，仅调试）、`html_to_deck --theme <名称>`（提取时使用的主题）。

`npm test` 不依赖浏览器；`test:browser` 使用本机 Chrome/Edge 实测提取、改字、重编译和浏览器导出。给 `build_all` 加 `--check-browser` 可把真实预览检查纳入构建，包含运行错误与实测文字溢出。Chrome/Edge 路径可由 `PPT_BROWSER` 指定。

## 一致性边界

两端使用相同的排版数据。浏览器、PowerPoint 和 WPS 的字体度量与图表布局仍可能不同。校验器根据 `core/capabilities.mjs` 提示单端能力与近似效果，详细范围见 [转换一致性契约](references/parity-contract.md)。

- **图片** 按原始宽高比计算居中裁切或完整显示，支持指定裁切区域。圆角和椭圆裁切保留为可替换的 PowerPoint 图片。
- **文字** 按字号和行高计算固定行距，保留负字距和小数字距。浏览器会检查实测文字溢出。
- **图表** 两端按标题、图例和坐标轴字号预留空间。堆叠柱形图分别累计正负值，百分比图按 PowerPoint 的数值单位导出。
- **表格** 统一默认边框色、底色和单元格左右留白。导出后可在 PowerPoint 中编辑单元格。

默认字号换算已校正为 `px × 0.75 = pt`，避免导出后文字整体缩小。旧稿需要保持原字号时，在主题对象中显式设置 `fontScale: 0.6666666667`。文字换行和原生图表仍需实际打开 PPTX 核对。

参考截图默认采用“可编辑元素 + 局部无文字图片”的混合策略；不会把含中文和关键数据的整页生图作为常规方案。见 [参考图分析协议](references/reference-image-analysis.md)。
- 图片版 PPT 或截图还原为可编辑 PPTX：见 [图片版 PPT 还原指南](references/image-to-editable-deck.md)。

构建报错、缺少浏览器或可选 SVG 能力时，先查 [故障排查](references/troubleshooting.md)。复杂 primitive 构图按需查 [设计系统与版式配方](references/design-system.md)，不要在普通语义版式任务中整份加载。

## 目录

- `core/compile-deck.mjs`：所有创作入口到统一 primitive scene 的编译入口。
- `core/capabilities.mjs`：两端一致性能力注册表（唯一真相源），校验器据此自动生成单向渲染告警。
- `core/shape-geometry.mjs`：形状库——OOXML preset 与同一套几何构造的双端对齐，含三级可信度。
- `core/style-map.mjs`：虚线族/箭头/换行/默认线色的共享映射，编译期解析。
- `references/shape-library.md`：91 个可用形状的清单、参数与可信度分级。
- `core/shape-path.mjs`：shape-path 的坐标模式校验与自动归一化。
- `core/dsl-validate.mjs`：严格校验器（结构、边界、文本溢出估算、对比度、图表/表格形态、能力告警）。
- `core/creative-expand.mjs`：样式类、分组、重复器与锚点展开。
- `core/layouts.mjs`：紧凑语义版式。
- `core/webslide-extract.js`：浏览器计算后的 HTML/CSS 提取。
- `core/dsl-to-pptx.mjs`：primitive DSL 到 PptxGenJS（Node/浏览器共用）。
- `core/ppt-preview-core.js`：primitive DSL 到 Konva。
- `core/ppt-core.mjs`：Node 专有适配层（图片预取、SVG 栅格化、构建编排）。
- `core/pptx-sanitize.mjs`：Node/浏览器共用 OOXML 修复。
- `core/source-edit.mjs`：保留类型的源数据修改与重新编译。
- `core/presentation.mjs`：Node/浏览器共用 PPTX 构建与转换报告。
- `core/connectors.mjs`：`connector-s`、`connector-elbow`、`arc-segment` 宏。
- `tools/build_all.mjs`：推荐的一键管线。
- `tools/doctor.mjs`：基础依赖、SVG 和浏览器能力预检。
- `tools/repo-layout.mjs`：仓库低层级结构检查，排除依赖、隐藏目录和构建产物。
- `tools/package_skill.mjs` / `tools/verify_package.mjs`：白名单打包与独立解压安装验收。
- `tests/tooling.mjs`：环境诊断、跨平台 npm 定位、归档完整性与失败报告回归。
- `docs/releasing.md`：市场发布流程与包内文件范围。
- `tests/shapes.mjs`：91 个形状的几何自检与形状文档防漂移。
- `tests/parity.mjs`：选项映射 + 能力注册表 + 真实 OOXML 断言（preset/adj/srcRect/strike/wrap/对象名/虚线/箭头）。
- `tools/check_preview.mjs`：真实浏览器渲染诊断与逐页截图。
- `tests/fixture-deck.mjs` / `tests/fixture-webslide.html`：独立的版式、图表和 HTML 工程输入，不依赖公开示例的命名或页数。
- `tools/check_powerpoint.ps1` 在 Windows 上生成网页和 PowerPoint 对照截图，检查文本差异。
- `examples/` 收录咖啡试卖、青瓷导览和风电运维三套源稿、配图与可编辑成品。
- `screenshot/` 收录网页改稿界面、三套样板的 Chrome 与 PowerPoint 逐页对照图，以及历史实测截图。
