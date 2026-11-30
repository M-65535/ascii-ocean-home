# 第三方组件与来源声明

本扩展（ASCII Ocean Home）是以下开源项目的衍生作品。按 MIT 许可的要求，版权声明与
许可全文随本文件保留；打包时同样会拷贝进扩展包（`LICENSE.txt` / `NOTICE.txt`）。

## 1. ascii-sharks —— 海洋与字符渲染引擎

- 仓库：<https://github.com/stackedlol/ascii-sharks>
- 版权：Copyright (c) 2026 drewdi
- 许可：MIT

原始项目只有「canvas 上用 ASCII 画出鱼群和鲨鱼」这一层。本扩展在此基础上做了
大量修改与新增：新标签页框架、设置页、主题与字体体系、天气 / 搜索引擎 / AI 帮搜 /
历史记录、使用引导，以及设置页两侧鲨鱼 ⇄ 二维码的变形效果。

## 2. qrcode-generator —— 本地二维码编码

- 仓库：<https://github.com/kazuhikoarase/qrcode-generator>
- 版权：Copyright (c) 2009 Kazuhiko Arase
- 许可：MIT
- 说明：二维码生成完全在本地完成，不经过任何服务器

> 「QR Code」是 DENSO WAVE INCORPORATED 的注册商标。
> <http://www.denso-wave.com/qrcode/faqpatent-e.html>

## 3. 随包字体 —— SIL Open Font License 1.1

以下字体文件随包分发（`fonts/`），每份都附带原始授权文本（`fonts/OFL-*.txt`），未做任何修改：

| 字体 | 版权 | 授权文件 |
|---|---|---|
| Geist / Geist Mono | Copyright 2024 The Geist Project Authors | `OFL-Geist.txt` |
| Instrument Sans | Copyright 2022 The Instrument Sans Project Authors | `OFL-InstrumentSans.txt` |
| Inter | Copyright 2020 The Inter Project Authors | `OFL-Inter.txt` |
| Literata | Copyright 2017 The Literata Project Authors | `OFL-Literata.txt` |
| Newsreader | Copyright 2020 The Newsreader Project Authors | `OFL-Newsreader.txt` |
| Public Sans | Copyright 2015 The Public Sans Project Authors | `OFL-PublicSans.txt` |
| Source Serif 4 | Copyright 2014 The Source Serif 4 Project Authors | `OFL-SourceSerif4.txt` |

SIL Open Font License 允许随软件打包与再分发，条件是不单独销售字体本身、并遵守保留字体名的约定。

## 4. 名称与标识不随 MIT 许可授权

「ASCII Ocean Home」这个名称、配套的版权声明与图标（`icons/`）**不在 MIT 许可的授权范围内**。

- 你可以自由地使用、修改、分发本项目的**代码**
- 但二次分发时，请使用**你自己的名称和图标**，不要让人误以为你的衍生作品是官方版本

这条不改变代码的 MIT 许可，只是把名称与标识的边界写清楚。

## MIT 许可全文

两份组件使用同一份 MIT 许可，内容见仓库根目录的 [`LICENSE`](LICENSE)
与打包产物里的 `LICENSE.txt`。
