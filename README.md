# dsh-a2ui — Answer-first A2UI for DeepSeek Harness

> **让 AI 的数据型回答，更直观、更易理解。**
> 
> *Make data-heavy AI answers easier to understand with inline, on-demand A2UI visualizations.*

[![Version](https://img.shields.io/badge/version-0.7.3-blue.svg)](./CHANGELOG.md)
[![Protocol](https://img.shields.io/badge/A2UI-1.0-teal.svg)](https://google.github.io/a2ui/)
[![Tests](https://img.shields.io/badge/tests-283%20passed-brightgreen.svg)](./docs/TEST-REPORT.md)
[![React Tests](https://img.shields.io/badge/react%20tests-20%20passed-brightgreen.svg)](./docs/TEST-REPORT.md)
[![awesome · DSH plugin](https://awesome-dsh-plugin.com/badge.svg)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)

[English](./README.en.md) | [更新日志](./CHANGELOG.md) | [架构设计](./docs/ARCHITECTURE.md) | [测试报告](./docs/TEST-REPORT.md)

**dsh-a2ui** 是基于 Google A2UI 1.0 的 DeepSeek Harness（DSH）插件。Agent 可以在对话中按需生成交互图表、可排序表格和表单。图表支持流式显示，悬停、图例切换和滑块调参均在本地完成。

### v0.7.3 嵌套调用显示修复

在 DSH 的 Agent 模式下，模型通过 `run_code` 生成的交互界面也会在回答末尾出现，无需展开工具记录。同一轮的多张界面按调用树顺序展示。重新打开旧会话时，只要日志保留了有效的调用数据，就可以直接回放。

### v0.7.2 兼容性更新

支持 DSH **0.4 系列**，从 `0.4.0-alpha.2` 起涵盖后续预览版、正式版和 `0.4.x` 补丁版本，兼容声明以 `0.5.0-0` 为上界。同时保留原有 DSH 0.2.x 和 0.3.x 兼容范围。已有安装可原位更新，重启 DSH 后继续使用。

### v0.7.0 新功能

- **按需查目录**。按名称查询组件、函数和可运行示例，减少常驻说明占用的上下文。
- **紧凑数据**。表格支持数组行，散点和气泡支持坐标数组，仍可绑定、交互和导出。
- **生成偏好**。选择节省、智能或丰富模式，也可单独开关各项功能。

[查看 v0.7.0 发布说明](https://github.com/ChimeSky/dsh-a2ui/releases/tag/v0.7.0)

---

## 快速开始

- **在 DSH 安装 v0.7.3**。打开「插件」→「添加插件」，输入 `github:ChimeSky/dsh-a2ui#v0.7.3`。
- **命令行**。运行 `dsh plugin --profile desktop add github:ChimeSky/dsh-a2ui#v0.7.3`。Web 端可将 `desktop` 换成 `web`。
- **本地安装包**。下载 `dsh-a2ui.tgz`，在「添加插件」里输入文件的绝对路径。首次安装可能需要联网下载 Host 依赖。 [发布页与安装包](https://github.com/ChimeSky/dsh-a2ui/releases/tag/v0.7.3)

输入 `dsh-a2ui` 会安装所选 npm 源的 `latest` 版本。更新后重启 DSH。 [npm 包页面](https://www.npmjs.com/package/dsh-a2ui)

---

## 效果演示

[在 B 站观看 dsh-a2ui 介绍视频](https://www.bilibili.com/video/BV1SNsb6fERN/)

### 订阅业务月报

用同一张卡片查看订阅指标，在收入趋势与渠道构成之间切换。图中使用模拟数据。

![订阅业务月报的收入趋势，展示三项指标和 7 至 12 月收入](./docs/images/subscription-revenue-trend.png)

![订阅业务月报的渠道构成，悬停显示渠道收入与占比](./docs/images/subscription-channel-breakdown.png)

### 二次函数实验台

拖动滑块改变二次项系数和常数项，曲线在卡片内即时更新。

![两个滑块控制二次函数曲线的开口和高度](./docs/images/interactive-quadratic.png)

### 柱状图样式

在同一标签页里展示分组、堆叠和横向柱状图。

![依次展示分组柱状图、堆叠柱状图和横向柱状图](./docs/images/bar-chart-variants.png)

---

## 下载趋势

![npm 包下载量、GitHub Release 附件下载量和 GitHub Clones 的累计趋势](https://raw.githubusercontent.com/ChimeSky/dsh-a2ui/download-stats/trend.png)

npm 统计整个包，GitHub Release 统计插件 `.tgz` 附件，GitHub Clones 统计仓库克隆次数。图中标有各数据源的最新统计日期。 [原始数据](https://github.com/ChimeSky/dsh-a2ui/blob/download-stats/history.json)

---

## 它如何判断

提示词要求 Agent 从回答内容判断，而不是等用户点名：

| 回答内容 | 生成的界面 |
|---|---|
| 3 行及以上可比较数据（方案、版本、条目、前后对比） | `Table`；2–4 个关键数字用 `Row` + `Stat` |
| 随时间变化、分类对比或占比 | `BarChart` / `LineChart` / `PieChart` |
| 目标、进度、覆盖率 | `Progress` / `Stat`（带趋势） |
| 值得读者自己试的参数或公式 | `Slider` + `Plot`（绑定数据模型） |
| 离散步骤、排序过程、算法演示 | `FramePlayer` |
| 需要用户填写或审批 | 表单组件 + 一个提交/审批按钮 |

**不生成**：单个事实、定义、是非题、寒暄、一两句解释、代码、diff、日志、路径。界面里已经展示的数字，不再在正文里重复一遍。

常驻提示词只保留生成规则。遇到不熟悉的组件或函数时，可用 `a2ui_catalog` 查询指定名称，例如 `{"components":["Slider","Plot"],"functions":["compute"]}`。用 `{"detail":"index"}` 浏览目录，用 `{"recipes":["slider-plot"]}` 获取完整的组合示例。

## 设计取舍：一次调用，一个独立快照

**One tool call, one self-contained UI snapshot.**

每次 `a2ui` 调用生成一张独立的卡片，只包含本次调用的消息。**跨调用修改历史卡片是有意不支持的**——后续轮次不能原地改写上一轮已经出现的界面。这样界面自然融入聊天记录，不需要跨轮次状态管理，历史回放也更直接、更可预测。

这不妨碍 A2UI 的增量消息：**同一次调用内**的 `createSurface → updateComponents → updateDataModel`（包括删除后重建）都会正确累积。

如果确实需要让读者看到变更后的界面，发送一个完整的 `createSurface`（组件与 `dataModel` 一起给出）即可：旧卡片保持原样，新卡片呈现新状态。

代价是每次变更多一张卡片；换来的是可预测的回放和零跨轮状态。

## 交互：本地优先

| 交互 | 行为 |
|---|---|
| 图表悬停 | 柱状图 / 折线图 / 饼图：高亮当前数据点并显示图内浮动提示；折线图按类别显示所有系列的值 + 竖向参考线；饼图切片外移、中心显示该切片数值与占比 |
| 图例点击 | 显示/隐藏某个系列（本地重绘） |
| 表格表头 | 点击排序（升序/降序/取消），`aria-sort` 同步 |
| 标签页 / 滑块 / 动画 | 切换、拖动重绘、播放暂停单步调速，全部本地 |
| `action.event` 按钮 | **只有这类按钮会向当前会话发送一条消息并开启新一轮**，悬停提示会明确写出这一点；提示词要求仅在用户明确要求提交/审批/刷新时生成 |

> 设计原则：能在本地做完的事，绝不发消息。只有 `action.event` 按钮或表单提交会向当前会话发送一条普通用户消息，并带上按当前数据模型求值的 `context`。

所有组件跟随 DSH 的明暗主题（`--dsw-alias-*` 变量），支持键盘操作与 ARIA 标签；窄屏下表格横向滚动、图表等比缩放。

### 导出数据

卡片生成完毕后，表格和图表下方提供 **CSV** 和 **JSON** 下载。下载使用当前数据绑定的结果，保留源顺序、零值和原始数值精度。表格按声明的列导出全部供给的行，展开或排序不会改变导出内容。图例隐藏和坐标轴裁剪也不会删掉源数据。函数图按当前变量导出采样点，散点和气泡保留原始坐标与大小。

CSV 使用 UTF-8，缺失项留空。可能被表格软件当作公式的文本会加上文本前缀。需要保留这类文本原样、区分空字符串和缺失值，或保留嵌套对象时，选择 JSON。

## 组件

`catalogId` 默认 `dsh-a2ui/catalog/v1`（含下表全部组件）；也接受官方 basic catalog id（此时只允许前 18 个）。

### 官方 basic catalog（18）

`Text`、`Image`、`Icon`、`Video`、`AudioPlayer`、`Row`、`Column`、`List`、`Card`、`Tabs`、`Modal`、`Divider`、`Button`、`TextField`、`CheckBox`、`ChoicePicker`、`Slider`、`DateTimeInput`，以及 `checks` 校验规则（`required` / `regex` / `length` / `numeric` / `email`）：校验失败时按钮禁用并显示错误。

### 扩展 catalog（20）

| 组件 | 说明 |
|---|---|
| `Table` | 列声明 + 数据行；支持 `number` / `currency` / `percent` / `date` 格式化、对齐、横向滚动、40 行折叠、搜索与筛选 |
| `BarChart` | 分组 / 堆叠 / 横向柱状图，普通和分组竖向柱支持误差棒 |
| `ParetoChart` | 分类降序柱状图与累计占比折线 |
| `RadarChart` | 在同一评分刻度上比较多组维度分数 |
| `Diagram` | 流程图与关系图，支持分支、回路、节点高亮、缩放和 JSON 导出 |
| `SankeyChart` | 按流量比例展示分流、汇流和跨列连接，支持 CSV 与 JSON 导出 |
| `BoxPlot` | 从样本计算中位数、四分位数、须线和离群点，比较多组分布 |
| `Histogram` | 按连续数值区间统计频数，可指定分箱数 |
| `LineChart` | 折线、面积、平滑曲线、数据点 |
| `PieChart` | 饼图 / 环形图 + 图例百分比 |
| `Stat` | KPI 指标卡（值、单位、变化量、趋势色） |
| `Progress` | 进度条（`neutral` / `success` / `warning` / `danger`） |
| `Plot` | 函数图、散点图与气泡图，可选线性回归。函数图可通过 `variables` 绑定数据模型实现本地重绘 |
| `FramePlayer` | 分步动画播放器（播放 / 暂停 / 单步 / 重置 / 调速，全部本地） |
| `Heatmap` | 矩阵热力图，支持顺序与发散色阶、缺失值标记和双向滚动 |
| `Timeline` | 按输入顺序排列的纵向时间线，可附说明与状态 |
| `Section` | 带标题和可选说明的轻量内容分区 |
| `Box` / `Grid` | 主题化轻量容器与响应式网格 |
| `Conditional` | 按严格条件显示和隐藏子组件 |

`Plot` 的表达式由**自写解析器**求值：只接受数字、`x`、调用方变量、`+ - * / ^ %`、括号与固定数学函数（`sin`、`sqrt`、`max` 等）。白名单之外的标识符一律编译失败，**不使用 `eval` / `new Function`**。

`Plot` 的散点系列使用 `kind: "scatter"` 和 `points`。可用 `[x, y]` 或 `[x, y, size]` 简写，带自定义标签的点可继续用 `{x, y, label, size}`。点数组可通过 `@path` 绑定。点可带非负数值 `size`，以圆的面积表示第三个指标，`sizeLabel` 提供指标名和单位。极小的正值会保留可见大小，零值用空心圆表示，省略 `size` 时显示普通散点。

给散点系列加 `regression: "linear"`，插件会用该系列的原始 X/Y 数据拟合直线，并在有定义时显示 R²。线段只显示在样本 X 的范围和当前坐标轴范围内。点击图例会同时隐藏该系列和拟合线。

`ParetoChart` 接收 `items: [{ "label": "类别", "value": 30 }]` 或绑定的数组。插件按非负值降序排列，并在右轴显示累计占比，`valueSuffix` 可标注原值的单位。鼠标悬停或按方向键可查看完整类别、原值和累计占比。总值为零时会给出说明。

普通或分组竖向 `BarChart` 支持在系列里设置 `errorBars: [{ "lower": 8, "upper": 14 }, null]`，也可绑定数组。每个条目对应一个类别，`null` 表示该柱没有误差棒，上下界应包含柱值。`errorLabel` 可标明已有的区间含义，例如「95% 置信区间」，悬停可查看完整上下界。

`RadarChart` 使用 `axes: ["速度", "准确率", "稳定性"]` 和 `series: [{ "label": "方案 A", "values": [80, 90, null] }]`。支持 3–8 个维度，维度名称和系列分数数组都可绑定数据模型。所有维度共享 `min` 和 `max`，默认 0–100。用 `null` 表示缺失，图上会断开对应线段。悬停、触屏点按或方向键都可查看该维度的各组原始分数，点击图例可以显隐系列。长名称在窄栏里会通过编号对照完整展示。

`BoxPlot` 接收 `series: [{ "label": "方案 A", "values": [1, 2, 3, 4, 20] }]`，每组 `values` 也可以绑定数据。按 R-7 线性插值计算四分位数，须线端点取 1.5 倍四分位距范围内最外侧的实际样本，超出范围的点单独标记。

`Histogram` 接收 `values: [0, 1, 1, 2]` 或数据绑定，可设 `bins`（1–40）。省略 `bins` 时使用 Sturges 规则。区间左闭右开，最后一箱也包含右端点。常量样本显示为一个箱。

两类图都保留真实零值，跳过 `null` 进行统计，并分别提供原始样本与统计摘要的 CSV、JSON 导出。

`Diagram` 使用 `nodes: [{ "id": "a", "label": "开始", "kind": "start" }, { "id": "b", "label": "处理", "kind": "step" }]` 和 `edges: [{ "from": "a", "to": "b", "label": "下一步" }]`。数组可绑定数据模型。`mode` 可选 `flow` 或 `relationship`，`direction` 可选 `TB` 或 `LR`。关系图默认无箭头，可逐条设置 `directed`。

点击节点可高亮相邻关系，详情显示在缩放工具栏。点击同一节点或绘图区外可取消。图解支持键盘选择、缩放、适配视图和 JSON 导出。每张图最多 40 个节点、100 条边，同一对节点之间最多 4 条边。

### 实时计算、条件和布局

`compute` 在读取动态属性时计算有限标量。例如 `{"@call":"compute","args":{"expression":"n * rate","variables":{"n":{"@path":"/n"},"rate":0.02}}}` 可以传给 `Stat.value`、`Progress.value`、`Plot.variables`，或作为 `formatNumber` / `formatCurrency` 的 `value`。变量可以引用绑定或嵌套调用。输入暂不可用时显示占位，计算结果留在当前显示和显式 Action 取值链路里。

`Conditional` 的 `when` 支持布尔绑定、`{ "op": "gt", "left": ..., "right": ... }` 及 `and/or/not/includes`。仅结果为 `true` 时挂载 `children`，收起后仍保留绑定数据。

`Grid` 用 `columns: 1–4` 设置最多的列数，并按容器宽度自动减列。`Box` 默认透明，支持方向、对齐、间距及主题背景。组合指标时可用 `Stat.appearance: "plain"`。小型内容可搭配 Compact。

### 生成偏好

在 DSH 主页打开「插件 → 已安装插件 → dsh-a2ui」，点击详情页顶部的「生成偏好」跳到设置区，可选择 `economy`（节省）、`balanced`（智能）或 `rich`（丰富）。`default` 沿用旧配置中的 `autoRender`，此前未配置时使用智能模式。可单独关闭图表、流程图与时间线、实时计算与条件显示、表单、动画、表格筛选和导出，默认全部开启。

保存后，新调用和 Catalog 使用当前设置。关闭表单后仍可用 Slider 做本地交互。导出设置随新界面保存，历史界面按原记录回放。同一轮内，首次载荷校验失败会给出修正建议，一次修正仍失败时拒绝该轮后续 A2UI 调用并提示继续文字回答。

### 表格搜索和筛选

`Table` 默认接受按列键组织的对象行。设置 `rowFormat: "array"` 后可使用 `rows: [["基础版", 85], ["专业版", null]]`。每行按 `columns` 的声明顺序提供一个单元格，缺失值填 `null`。两种格式均支持绑定、排序、筛选及 CSV / JSON 导出。

设置 `search: true` 启用关键词搜索，或用 `filters: [{ "column": "score", "kind": "range" }]` 配置数值范围。分类筛选使用 `kind: "category"`。点击「搜索」后应用关键词和筛选条件。搜索、筛选和排序基于前 500 行，结果导出包含排序后的全部匹配行，完整导出仍按原顺序读取源数据。

### 桑基图

`SankeyChart` 使用 `nodes: [{ "id": "a", "label": "来源" }, { "id": "b", "label": "去向" }]` 和 `edges: [{ "from": "a", "to": "b", "value": 70 }]`。两个列表都可用 `@path` 绑定数据，`unit` 可指定流量单位。色带宽度按流量等比例绘制，支持分流、汇流和跨列直连。最多 32 个节点和 64 条连线，数值必须非负且连线不能成环。列数由最长正流量路径决定，最长支持 32 列。节点默认从 32 色中自动取色，也可用 `color` 指定 `#RGB` 或 `#RRGGBB`。

色带从起点颜色渐变到终点颜色。空间允许时，色带内显示其占起点总流出的百分比，细带和交叉处可悬停查看。点击节点高亮相邻流向，点图外取消。用方向键切换查看节点和色带，按 Esc 清除高亮。CSV 导出流向明细，JSON 导出原始节点和连线。零流量不画色带，仍保留在导出中。

### 数据绑定与函数

- 绑定：`{"@path": "/json/pointer"}`（模板子项内相对路径绑定到当前条目；`/` 开头为绝对路径）。
- 函数：`{"@call": "formatNumber", "args": {"value": {"@path": "/total"}, "decimals": 2}}`。
- 已实现官方函数：`required`、`regex`、`length`、`numeric`、`email`、`formatString`、`formatNumber`、`formatCurrency`、`formatDate`、`pluralize`、`openUrl`、`and`、`or`、`not`、`@index`。
- `formatString` 支持 `${/path}`、`${formatNumber(value:/total, decimals:0)}`、`${'字面量'}` 与 `\${` 转义。

## 需要时，把操作交回 Agent

点击带 `action.event` 的按钮或提交表单时，插件生成 A2UI 1.0 的 `action` 消息，并把一段以 `[A2UI action]` 开头的文本通过**当前会话的 Conversation 服务**作为一条普通用户消息入队。消息体包含 `name`、`surfaceId`、`sourceComponentId`、`timestamp`，以及按当前数据模型求值的 `context`。

- **走的是原生消息通道**：Host 的准入规则（会话是否运行中、队列上限、权限）与用户手动输入完全一致，界面无法绕过 DSH 权限。
- 只有 `action.event` 会打扰 Agent；`action.functionCall`（如 `openUrl`）只在浏览器本地执行。
- 历史回放不会自动重放任何 action：用户操作永远由一次真实点击触发。

## 兼容性与协议

| 项目 | 版本 |
|---|---|
| 实测 DSH | **0.4.1-alpha.2**、**0.4.0-alpha.2**、**0.3.0-rc.1**（Windows Desktop 随附 Host + Web 客户端）与 **0.2.2-rc.5**（Web 会话回归） |
| `engines.dsh` | `>=0.2.2-rc.1 <0.3.0-0 \|\| >=0.3.0-rc.1 <0.4.0-0 \|\| >=0.4.0-alpha.2 <0.5.0-0` |
| A2UI 协议 | **1.0**（`version: "1.0"`；v0.8 / v0.9 载荷会被明确拒绝并提示） |
| 规范来源 | `@a2ui/web_core@0.15.0`（Apache-2.0）中的 v1.0 zod schema 与 basic catalog 定义 |
| Node | ≥ 20（构建需要 `typescript`） |
| 浏览器侧 | 仅依赖 Harness 模块表提供的 `react` |

校验与渲染**依据 A2UI 1.0 官方 Schema 独立实现**，不是直接调用官方运行时校验器；消息类型、组件名、属性名与函数签名以官方定义为准，扩展组件通过标准 Catalog 机制声明（`catalogId`），不使用私有格式。

**为什么没有直接引用 `@a2ui/react`（0.15.0）**：它的 basic catalog 只有 18 个组件，没有 Table / Chart / Progress / Select，而本项目必须支持数据展示组件；它自带的 Material 风格组件与 `--dsw-alias-*` 主题体系冲突；它还依赖 `zod`、`markdown-it`，打进单文件客户端会显著增大体积。因此协议层、校验层与动作回传层均为独立实现，若要换用官方 Renderer，只需替换 `src/client/surface.tsx` 的组件分派层。

## 安全边界

| 风险 | 处理 |
|---|---|
| 模型输出 HTML / 脚本 | 文本一律走 React 文本节点；`md` 只生成 `<strong>/<em>/<code>/<br>`；bundle 中不存在 `dangerouslySetInnerHTML` |
| 任意代码执行 | 无 `eval` / `new Function`；`Plot` 使用白名单算术表达式解析器 |
| 恶意 URL | `safeMediaUrl` 只放行 `http(s)`（图片另加 `data:image/*;base64`）；`javascript:`、`file:`、`data:text/html` 全部拒绝；`openUrl` 需要用户手势 |
| 未知组件 / 属性 | 校验阶段拒绝并给出路径；渲染阶段再降级为可读占位符，不抛异常 |
| 超大 / 深层 / 环状图 | 消息数 32、单条组件 300、单表面 400、深度 64、字符串 16K、序列点数 500、帧数 400、载荷 384K；环检测 + 重复 ID 检测 |
| 展开后过大的界面 | 渲染前估算实际展开节点数与数据单元：单表面 > 4000 节点或 > 5000 数据单元、或一次调用跨表面合计 > 6000 / 6000，直接拒绝；Host 与客户端共用同一估算器 |
| 灾难性正则 | `regex` 按官方 §regex-safety-check 静态检查，拒绝反向引用 / 后向断言 / 命名组 / `\p{...}` / `\cX` / 内联旗标；输入上限 4096 码点；匹配由有界求值器执行 |
| 深层 JSON | `isJsonValue` 为迭代实现并限制 128 层，序列化前判定；11,000 层数组被拒绝而不是栈溢出 |
| 恶意 JSON Pointer | 路径长度 ≤ 1024、段数 ≤ 64、数组下标 ≤ 10000，禁止原型链段与稀疏写入，支持 `-` 追加；被拒绝的写入在 `updateDataModel.path` 上报关 |
| 越权操作 | 界面只能通过普通用户消息请求后续动作；文件、命令、网络等副作用仍由 Agent 走原有工具与审批 |
| 插件隔离 | 所有注册都通过 `ctx.effect` 归位；停用即移除视图 / 样式 / 词典 / 工具 / 提示词段 |

已知取舍：`Image` 允许 `https://` 外链，渲染时会向该地址发起请求（不发送任何凭据，`referrerPolicy="no-referrer"`）。完全离线时请只使用 `data:` 图片或本地文件引用。

## 设计边界与已知限制

### 有意不支持

- **跨调用原地更新历史卡片**：见[设计取舍](#设计取舍一次调用一个独立快照)。
- **`callRendererFunction` / `agentFunctionResponse`**：A2UI 1.0 的双向函数调用，需要 Agent 在两次工具调用之间回包，当前工具模型不提供该通道；发送会得到明确错误。

### 已知限制

- **流式预览是中间态**：`preparing` 阶段只画已闭合的组件，不校验整图、不可交互；调用进入 `start` / `result` 后换成校验后的快照。语法中途坏掉时预览退回骨架，最终错误仍由 Host 给出。
- **PTC / Code mode**：`run_code` 内的子调用会渲染为嵌套子行，未针对该形态做专门样式。
- **媒体依赖网络**（除 `data:` 图片外），离线环境下会显示加载失败占位。
- **模板子项内的相对绑定不可写**：编辑需要绝对路径（`/...`）。
- **`regex` 的匹配步数上限**：单次匹配上限 100,000 步；命中上限时返回 `valid: false`，极端长的非匹配输入可能被判为不合法（常见形状不受影响）。

## 架构

```text
DeepSeek Agent
   │  a2ui({ messages, title })
   ▼
Host  ──  依据 A2UI 1.0 Schema 校验（表面/组件/属性/绑定/深度/配额）
   │      工具结果：{ ok, surfaces, warnings }；meta 中留存可回放副本
   ▼
Session log（tool/call + tool/result.meta | tool/ptc-dispatch）  ← 唯一事实来源
   │
   ▼
Client ── tool.call.toolview(key="a2ui") + conversation.chat.turnTail
   │      1. 读取参数或 meta
   │      2. 再次校验 + applyMessageBatch 折叠出 SurfaceState
   │      3. 渲染组件树（本地数据模型状态）
   ▼
聊天界面（卡片内多 Surface）
   │  用户点击 / 提交
   ▼
conversation.send("[A2UI action] …")  →  当前会话 → Agent
```

三条实现约束：

1. **界面即日志**：一条工具调用 = 一次界面快照，渲染器只折叠这条调用自身的消息；无需插件私有存储，会话恢复就是重新渲染日志。
2. **两处校验，一份实现**：`src/shared` 同时被 Host 与浏览器引用，杜绝「服务端放过、前端崩溃」。
3. **轻量运行时**。浏览器侧使用 DSH 提供的 React 和手写 SVG，图表可离线渲染。Host 使用 Schemastery 声明原生设置。安装 v0.7 的包时，未缓存的 Host 依赖由所选软件源下载。

渐进式流式渲染的分片恢复、缓存上限、卡片宿主与副本认领等实现细节，见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 开发与测试

```bash
npm install --ignore-scripts     # 原生配置依赖及开发、测试工具
npm run typecheck                # tsc --noEmit
npm run build                    # tsc + 模块链接器 → index.js, lib/**, client.js（写回仓库根目录）
npm test                         # 全部用例（node:test，进程内运行；含 jsdom DOM 用例）
npm run verify                   # 安装前的 bundle 不变量检查
npm run render                   # 真实 React 渲染校验（仓库内 fixture，不联网）
npm run pack:vendor              # 重新生成 vendor/dsh-a2ui-<version>.tgz
npm run all                      # 以上全部
```

v0.7.3 通过 283 个自动化用例、20 个 React 渲染用例和 32 项 bundle 检查。验证范围见 [测试报告](docs/TEST-REPORT.md)，逐版本变更见 [CHANGELOG.md](CHANGELOG.md)。

`index.js`、`lib/**`、`client.js` 是构建产物，随仓库提交，便于 `dsh plugin add github:` 直接安装；改源码后重新执行 `npm run build` 再提交。构建不会删除任何文件，也不会使用 esbuild（受限沙箱禁止其原生服务所需的管道）。

## 许可与归属

- 本插件代码：MIT（见 [LICENSE](LICENSE)）。
- A2UI 协议规范、catalog 标识与组件/函数命名来自 A2UI 项目（Copyright 2024 Google LLC，Apache-2.0）。本包未复制其源代码，只按官方 Schema 重新实现校验与渲染，归属声明见 [NOTICE](NOTICE)。
- DSH 侧仅使用公开扩展点，未修改或内联 Harness 源码。
