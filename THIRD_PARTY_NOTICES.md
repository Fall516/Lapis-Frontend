# Lapis Frontend 第三方许可说明

根目录的 `LICENSE` 适用于本项目原创代码。字体、其他第三方组件和媒体素材继续适用各自的许可。

## 本地字体

`public/abyssal/_shared_assets/` 内的 22 个 WOFF2 文件按字体家族合并记录在 [字体清单](./docs/FONT_INVENTORY.md)。文件中的版权字段已经读取并保留。相关字体家族的上游项目采用 SIL Open Font License 1.1，许可全文见 [licenses/OFL-1.1.txt](./licenses/OFL-1.1.txt)。

| 字体家族 | 本地文件 | 上游项目 |
| --- | --- | --- |
| ChillHuoSong / ChillHuoFangSong | `font_15fb38e921f9.woff2`, `font_20b220e87e4b.woff2` | [ChillMovableType](https://github.com/Warren2060/ChillMovableType) |
| Chill JinshuSong | `font_2393ae3cee23.woff2`, `font_4f351ac3eab0.woff2`, `font_efd4f0c3dc4d.woff2` | [ChillJinshuSong](https://github.com/Warren2060/ChillJinshuSong) |
| Zhuque Fangsong | `font_24eb18ef40d5.woff2` | [Zhuque](https://github.com/TrionesType/zhuque) |
| Noto Serif SC / Source Han Serif | `font_32619df5dcdc.woff2`, `font_5b6e048b9108.woff2` | [Source Han Serif](https://github.com/adobe-fonts/source-han-serif) |
| Yozai | `font_37fa9e8ec733.woff2` | [Yozai](https://github.com/lxgw/yozai-font) |
| LXGW WenKai | `font_3b2d78e6bf5b.woff2`, `font_3e462e4e8c7d.woff2` | [LXGW WenKai](https://github.com/lxgw/LxgwWenKai) |
| Pinyon Script | `font_3e1f69a20157.woff2` | [Pinyon Script](https://github.com/google/fonts/tree/main/ofl/pinyonscript) |
| Jost | `font_4755701d1a52.woff2`, `font_98dce4f076fe.woff2`, `font_f94cffda1651.woff2` | [Jost](https://github.com/indestructible-type/Jost) |
| Cormorant Garamond | `font_4fb55a7a6d56.woff2`, `font_b931f0a45f9d.woff2`, `font_e48e58027030.woff2` | [Cormorant](https://github.com/CatharsisFonts/Cormorant) |
| ChillHuoKai | `font_a6956132746d.woff2` | [Chillkai](https://github.com/Warren2060/Chillkai) |
| Imperial Script | `font_a7efc19b6f51.woff2` | [Imperial Script](https://github.com/google/fonts/tree/main/ofl/imperialscript) |
| Monsieur La Doulaise | `font_bd48779d8c89.woff2` | [Monsieur La Doulaise](https://github.com/google/fonts/tree/main/ofl/monsieurladoulaise) |
| Chill ZhuoKai | `font_cbe65223e6d2.woff2` | [ChillZhuoKai](https://github.com/Warren2060/ChillZhuoKai) |

These are family-level upstream matches from the WOFF2 metadata. The exact upstream build and any conversion history were not recorded in this checkout, so the table does not claim byte-for-byte provenance. Several fonts declare Reserved Font Names in their metadata. The project keeps the supplied names and includes their copyright records in `docs/FONT_INVENTORY.md`.

`font_24eb18ef40d5.woff2` identifies itself as a Zhuque Fangsong technical preview. The upstream release page still marks v0.212 as a prerelease. This file is used by the Classic stage pages. Its preview status is called out here so it is not mistaken for a final font release.

## 远程字体

`public/fonts-mirror.css` 从固定版本的字体包加载 LXGW WenKai、Noto Serif SC、Cormorant Garamond、Inter 和 DM Mono。它们由外部字体镜像提供，不是本仓库中的本地字体文件。包名和版本记录在该 CSS 文件中。

## 项目图片与 3D 内容

据项目维护者说明，界面图片、图标、背景、宠物图、房间装饰图及相关 3D 视觉素材均由 AI 生成，生成时未使用他人的图片作为参考。这些素材不在根目录 MIT 代码许可的范围内。