<div align="center">

# ASCII Ocean Home

**把搜索、天气、AI 帮搜收进一张新标签页**

多引擎搜索、快捷入口、本地历史、以图搜图、自己填 Key 的 AI 帮搜、天气卡、主题与备份，背景是一片会动的字符海

![version](https://img.shields.io/badge/version-0.4.232-2f63d0?style=flat-square)
![platform](https://img.shields.io/badge/platform-Edge%20%7C%20Chromium-1d1c1a?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-blue?style=flat-square)
![status](https://img.shields.io/badge/status-published-2f63d0?style=flat-square)

**简体中文** ｜ [English](README.en.md)

[快速开始](#快速开始) · [它能做什么](#它能做什么) · [界面](#界面) · [鱼群](#鱼群) · [键盘](#键盘) · [权限](#权限与网络请求) · [常见问题](#常见问题)

</div>

![新标签页](docs/assets/demo.gif)

## 它能做什么

一个 Manifest V3 新标签页扩展，把搜索、天气和 AI 放在同一页：

- **多引擎搜索**：Bing / 百度 / 谷歌随时切换，输入网址直接打开。
- **快捷入口**：自定义名称与地址的常用站点。图标读浏览器本地缓存，取不到时用首字母。
- **本地搜索历史**：自动记录，有上限，可逐条删除，也可清空；没有记录时显示空状态。
- **图片搜索**：选本地图片、把图片拖进页面或直接粘贴，走搜狗以图搜图；Yandex 需在设置里启用。
- **AI 帮搜**：填入自己的 Key（DeepSeek 或兼容 OpenAI 接口的服务，`thinking` 字段只发给 DeepSeek）。用一句话说明想找什么，它会先复述理解，再给出几组搜索关键词，并为每组推荐具体站点（B站、GitHub、小红书等）。结果可以停止、重新生成、复制，推荐的站点能一键加入「我的引擎」。没配 Key 时显示三步指引。
- **天气卡**：当前温度、未来数小时与未来几天。城市可固定，也可按 IP 自动定位；中英双语，结果缓存 30 分钟。
- **玻璃质感**：搜索框、角落按钮、菜单与面板共用一套配方，填色、颗粒、背景模糊。边缘另有一层透镜折射与高光，背景透过它时会被折开。强度可在设置里调（玻璃浓度 / 边缘扭曲），调到 0 就是平整的磨砂面。
- **主题与外观**：跟随系统或固定明暗；6 套色系加自定义强调色；中英文字体、动效、玻璃参数都可调。
- **数据与备份**：设置可导出 / 导入（不含 AI Key）。清除全部本地数据需要两次点击确认。
- **省电**：标签页切到后台时，渲染暂停。

**关于联网**：没有账号、没有云同步、没有统计；设置、历史与 AI Key 只保存在本机。只有下面几件事会发出数据：搜索词发给所选搜索引擎；IP 城市与坐标发给 ipip、Photon；天气取自 Open-Meteo；图片发给搜狗 / Yandex；提示词发给你自己配置的 AI 服务。

> 状态：已发布到 Microsoft Edge 加载项商店。版本记录见 [Releases](https://github.com/M-65535/ascii-ocean-home/releases)。

## 快速开始

### 环境要求

- Node.js 18+
- Python 3（仅 `npm run build:store` 打包 zip 时需要，可用环境变量 `PYTHON` 指定解释器）
- Edge 或任意 Chromium 浏览器（建议 105+：界面用到 CSS `:has()`，更老的版本可能显示异常）

### 本地加载

```bash
git clone https://github.com/M-65535/ascii-ocean-home.git
cd ascii-ocean-home
npm install
npm run build:extension
```

打开 `edge://extensions`（Chrome / Brave 为 `chrome://extensions`），启用**开发者模式**，点**加载解压缩的扩展**，选择 `dist-extension/`。

### 第一次使用

- 设置：点首页左上角的齿轮，或从扩展管理页进入「扩展选项」。
- AI 帮搜：点搜索框里的 **AI search** 芯片，或直接以 `?` 开头输入。
- 不要移动 `dist-extension/` 目录。扩展 ID 由路径推导，移动后会被视为另一个扩展，本地设置不会跟随。
- 重新构建之后，回扩展管理页点一次刷新。

### 直接下载

从 [Releases](https://github.com/M-65535/ascii-ocean-home/releases) 下载打包好的 zip。解压后在扩展页选「加载解压缩的扩展」，指向解压出来的目录。

### 商店安装

在 Edge 的扩展商店（扩展 → 获取扩展）里搜 `ASCII Ocean Home`。

新发布时商店索引存在延迟，可能暂时检索不到。此时可从 [Releases](https://github.com/M-65535/ascii-ocean-home/releases) 下载 zip 包侧载。

## 界面

<img src="docs/assets/screenshot-home.png" alt="首页静态帧">

<p align="center"><sub>首页静态帧（1280×800，点开可看原尺寸）</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshot-engines.png" alt="搜索引擎切换"></td>
<td width="50%"><img src="docs/assets/ai.gif" alt="AI 帮搜"></td>
</tr>
<tr>
<td align="center"><sub>引擎切换；拖动排序在设置页</sub></td>
<td align="center"><sub>AI 帮搜：拆关键词 + 推荐站点</sub></td>
</tr>
</table>

<img src="docs/assets/screenshot-settings.png" alt="设置页">

<p align="center"><sub>设置页：明暗、配色、字体、动效、鱼群、备份</sub></p>

<img src="docs/assets/screenshot-weather.png" alt="天气卡展开：实况、未来几小时与几天">

<p align="center"><sub>天气卡展开：当前实况、未来几小时与未来几天（示例城市：北京）</sub></p>

<img src="docs/assets/screenshot-theme-toggle.png" alt="明暗开关：白天河豚 / 夜里魔鬼鱼" width="560">

<p align="center"><sub>右下角开关：白天河豚 ⇄ 夜里魔鬼鱼；平时贴右收起，悬停或键盘聚焦才滑出</sub></p>

背景是一片实时演算的字符海，鱼群从边缘游入，鲨鱼穿行，水面有缓慢的暗流。它只作背景，不遮挡操作。

## 键盘

| 按键 | 作用 |
|---|---|
| `Enter` | 搜索；输入的是网址就直接打开。输入法正在组词时先确认候选词 |
| `Esc` | 清空输入框；搜索历史或引擎菜单开着时先关掉它们 |
| `↑` / `↓` | 搜索历史展开时上下选择 |
| `?` 或 `？` 开头 | 直接进入 AI 帮搜 |
| `Tab` | 键盘走到右下角的明暗开关时，它会自己滑出来 |

## 鱼群

<img src="docs/assets/fish-showcase.png" alt="鱼群一览：11 种鱼的成体">

<p align="center"><sub>11 种鱼的成体。每条鱼另有幼体、亚成体、老年与巨型（mega）几种体型；首页按体积预算随机搭配，巨型少见。</sub></p>

## 开发

```bash
npm run dev             # 只跑海洋演示（index.html + demo.ts）
npm run build:extension # 构建扩展产物到 dist-extension/
npm run typecheck       # TypeScript 类型检查
npm run build:store     # 干净构建 + 校验 + 打包 release/*.zip
```

设计靶场在 `lab/`，构建到 `dist-lab/`：

```bash
npx vite build --config vite.lab.config.ts
```

- `lab/mode-switch/rect.html`：明暗开关靶场（三档尺寸、明暗两种玻璃）
- `lab/mode-switch/shapes.html`：河豚 / 魔鬼鱼的形状稿
- `lab/mode-switch/showcase.html`：上面那张鱼群一览的生成页

### 目录结构

```
extension/            扩展源码（新标签页、设置页、明暗开关、AI、天气）
  public/             随包静态资源：manifest、字体、引导图、图标、隐私页
  newtab.ts/html      新标签页
  options.ts/html     设置页
src/                  字符海洋引擎（渲染、鱼群、鲨鱼、空间哈希）
lab/                  设计靶场
tools/                构建脚本（build:store 打包上架用）
docs/assets/          README 截图与 GIF
index.html + demo.ts  仅 npm run dev 用的演示页
```

## 权限与网络请求

| 权限 | 用途 |
|---|---|
| `favicon` | 快捷入口显示站点图标（读本地缓存，不发起请求） |
| `https://myip.ipip.net/*` | 天气卡的 IP 定位（精确到城市） |
| `https://photon.komoot.io/*` | 城市名转经纬度 |
| `https://geocoding-api.open-meteo.com/*` | 上一条不通时的备用地理编码 |
| `https://api.open-meteo.com/*` | 天气数据 |
| `https://pic.sogou.com/*`、`https://ris.sogou.com/*` | 以图搜图（用户主动选择图片时） |
| `https://yandex.ru/*` | 备用以图搜图（在设置里启用后） |
| `https://api.deepseek.com/*` | 内置 AI 服务商 |
| `https://*/*`（可选） | 用户自填的 OpenAI 兼容接口；运行时申请，默认不授予 |

**隐私**：没有分析、没有遥测；设置、历史与 Key 不离开本机。联网只发生在上面这些功能开启且被使用时，发送的内容见上表。完整政策随扩展提供：[`privacy.html`](extension/public/privacy.html)。

## 常见问题

<details>
<summary>会收集我的搜索记录吗？</summary>

不会。搜索历史只写在本机 `localStorage`，有上限，可逐条删除，设置页还有「清除全部本地数据」（两次点击确认）。
</details>

<details>
<summary>AI 帮搜必须配 Key 吗？</summary>

是。扩展不内置 Key，需要你在设置页填入自己的 DeepSeek 或兼容 OpenAI 接口的服务，Key 只存本机。不配置时 AI 模式会给出三步指引。
</details>

<details>
<summary>天气一直显示「—°」怎么办？</summary>

首次安装需依次完成 IP 定位、城市转换坐标与天气请求，冷启动通常需要数秒。成功后缓存 30 分钟，之后打开可直接读取。加载失败时点击天气卡可重试。
</details>

<details>
<summary>为什么右下角的明暗按钮平时看不见？</summary>

它贴在屏幕右缘，只露出一条边，鼠标移过去才滑出来。键盘 Tab 聚焦也会展开，移开或失焦后自动收回。
</details>

<details>
<summary>怎么加常用站点、调引擎顺序？</summary>

首页快捷入口行末有一个 `+` 磁贴，点击后填写名称与地址；拖动磁贴可调整顺序。搜索引擎的顺序在设置页「搜索引擎」中拖动调整，取消勾选即不在首页显示。
</details>

<details>
<summary>数据存在哪里？换电脑会跟过去吗？</summary>

都在浏览器本地的 `localStorage`，换电脑、换浏览器配置都不会跟着走。设置页「数据与备份」可以导出 / 导入设置（不含 AI Key），「清除全部本地数据」会把设置、历史、天气缓存、引导状态和 Key 一起删掉。
</details>

<details>
<summary>有什么已知限制？</summary>

巨型阶段少见（受体积预算限制）；鱿鱼和水母是漂游生物，暂不在首页出场；AI 帮搜给的是搜索关键词和推荐站点，不是成段答案；天气卡的城市名固定英文。
</details>

## 赞助

扩展免费、开源，赞助不解锁任何功能，也不会改变使用体验。觉得有用可以在这里请我喝杯咖啡：

<https://afdian.com/a/M-65535>

更多说明见 [SUPPORT.md](SUPPORT.md)。

## 致谢与许可

海洋与字符渲染引擎来自 [ascii-sharks](https://github.com/stackedlol/ascii-sharks)（MIT，© 2026 drewdi）。本项目在它的基础上做了新标签页、设置页、天气、AI 帮搜与明暗开关，并把鱼扩到 11 种、加上从幼体到巨型（mega）的成长阶段。二维码由 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（MIT）本地生成。随包字体采用 SIL Open Font License 1.1，逐份授权见 [`NOTICE.txt`](extension/public/NOTICE.txt)。

Copyright (c) 2026 M-65535 · 代码以 MIT 许可发布，见 [LICENSE](LICENSE)。

「ASCII Ocean Home」这个名称、图标与版权声明不随该许可授权。二次分发请使用你自己的名称和图标，避免让人误以为是官方版本。
