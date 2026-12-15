# 命令与预览编辑

需要单步构建、调整参数或继续修改预览时读取。命令在技能目录执行；图片相对路径默认以源 deck 所在目录为基准。

## 常用命令

```bash
node tools/doctor.mjs --json
node tools/doctor.mjs --require-svg --require-browser
node tools/check_deck.mjs deck.json --json
node tools/make_preview.mjs deck.json -o preview.html
node tools/build_pptx.mjs deck.json -o out.pptx --report out.report.json
node tools/check_preview.mjs preview.html --json --screenshots output/slides
```

常规交付优先 `node tools/build_all.mjs deck.json -o output`；它总是先校验，并在全部成功后更新整套产物。

| 参数 | 作用 |
| --- | --- |
| `--base-dir <目录>` | 单步预览/构建的资源路径基准；`build_all` 自动使用原 deck 目录 |
| `--scale 0.75` | 预览显示比例，不改变画布或导出 |
| `make_preview --no-edit` | 纯审阅预览 |
| `make_preview --no-embed-images` | 预览不内嵌图片，依赖原路径可访问 |
| `build_all --check-browser` | 把真实浏览器预览检查纳入严格构建 |
| `html_to_deck --theme <名称>` | 提取主题；未指定且页面也未声明时使用 `clean-minimal` |
| `--browser <路径>` / 环境变量 `PPT_BROWSER` | 为 doctor、HTML 提取、预览检查指定 Chrome/Edge；`build_all` 使用环境变量 |
| `build_pptx --skip-images` | 跳过图片预取，仅调试，缺图记为失败 |
| `build_pptx --no-validate` | 仅定位构建问题；不能当作修复，`build_all` 不提供此参数 |

`--allow-partial` 仅限用户明确接受的不完整调试输出。

## 整套设计建议

运行 `node tools/check_deck.mjs deck.json --json` 或查看 `*.report.json` 的 `design.suggestions`。每条建议带有从 1 开始的 `page`、规则 `code`、说明 `message`，能定位到元素时还带 `elementId`。网页的「排版检查」也会单列这些建议，点击即可跳页，编辑后重新检查。

[六项复核规则](design-library.md)涉及重复布局、圆角框、图标、视觉重点、图表解读和过渡页节奏。它们供人工判断，不影响校验结果、告警数量和导出。

## 对照网页和 PowerPoint

在具备 Chrome 或 Edge 以及桌面版 PowerPoint 的 Windows 环境下，可对同一次本地构建生成的可信文件执行以下命令。普通构建无需安装 Office。

```powershell
./tools/check_powerpoint.ps1 -Pptx output/deck.pptx -Preview output/deck.preview.html -OutputDir output/review
```

脚本以只读副本打开 PPTX，在 `web/` 与 `powerpoint/` 各生成一组 1280 × 720 截图。页数不符、文本框缺失或文字不同会导致检查失败。换行数差异和可能的文本溢出记为告警。核对 `comparison.json` 与两组同页图片，特别留意图表标签、表格、图片裁切与字体替换。自动比对范围为独立文本框，不含图表和表格内部文字。

只要浏览器侧数据时，可运行 `node tools/check_preview.mjs output/deck.preview.html --layout output/web.json`，保存逐页文本框名称、文字、行数和告警。

## 网页编辑与恢复

- 用左侧缩略图或跳页菜单定位。窄屏可点左上角按钮展开缩略图。单击文字调整字号（px）、颜色、粗斜体、下划线和水平对齐，双击修改可回写的内容。Shift + Enter 确认，Esc 取消。
- 单击普通图片可选择完整显示、裁满或裁切。裁切时拖动取景或使用滑杆，再点「应用裁切」。双击可换成本机 PNG 或 JPEG。换图保留图框与圆角，原来的手动选区会重置。幻灯片背景和 SVG 不在此编辑范围内。
- 确认编辑后，整套源稿重新校验。点「排版检查」查看文字溢出、对比度等提示，点具体问题回到该页。排版告警不阻止导出。检查无法判断手写文字与图表数字是否一致。
- 工具栏支持最近 40 步撤销和重做，快捷键为 Ctrl/Cmd + Z、Ctrl/Cmd + Shift + Z 或 Ctrl + Y。在输入框内优先使用系统的文字撤销。
- 草稿自动保存已确认的修改与逐页意见。使用同一浏览器、同一路径和相同源稿再次打开时，可恢复或放弃。常规稿存入本机 localStorage，较大图片稿会尝试 IndexedDB。隐私模式、存储空间或浏览器权限可能影响保存。请留意工具栏状态，重要修改请下载源稿，意见另行复制。共享电脑上用完可重开预览并放弃草稿。
- `--no-edit` 只提供审阅、意见复制和原稿 PPTX 导出，关闭文字与图片编辑、草稿存取及源稿下载。

## 源稿回写

1. 打开 `*.preview.html`，双击可回写文字修改，导出 PPTX 或下载新 `deck.json`。
2. 源字段类型不变；数字、布尔值必须合法。重新编译会刷新依赖该字段的文字和几何，失败则回滚。
3. `repeat` 中直接绑定 `{{field}}`、`{{value}}` 的文字可以回写；序号、固定模板文字和混合插值没有唯一源字段，只读。
4. 普通图片仅改变显示尺寸时沿用已内嵌资源；SVG 栅格缓存按源与尺寸校验。
5. 下载稿保留原始主题令牌、版式和宏，但不会连同外部资源打包。继续构建时替换原位置源文件，或使用有效 `--base-dir`；需要跨目录携带时同时复制图片资源。
6. 浏览器不会静默覆盖原文件。继续迭代使用下载稿，不把生成的 HTML 重新喂给模型，也不直接改编译稿。

## 逐页提出改稿意见

用工具栏的「跳到页面」定位幻灯片，展开该页下方的「写改稿意见」。写完点击「复制改稿清单」，将含页码和标题的意见发回对话。剪贴板访问受限时，预览会打开已选中文本的清单供手动复制。

意见与演示文稿内容分开保存，不进入下载的 JSON 或 PPTX。纯审阅模式下请在关闭前复制意见。
