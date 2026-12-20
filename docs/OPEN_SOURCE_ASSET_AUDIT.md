# Lapis Frontend 开源素材核对

核对日期：2026-12-20

这份核对用于避免把第三方字体或美术内容误写成 MIT。根目录 `LICENSE` 是项目原创代码的 MIT 许可。字体和其他第三方素材按各自的许可处理。

## 已整理

- 22 个本地 WOFF2 字体已按家族归组，字体内嵌版权记录见 [FONT_INVENTORY.md](./FONT_INVENTORY.md)。公共许可说明见根目录 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
- `public/fonts-mirror.css` 中固定版本的远程字体包已记录。
- 据项目维护者说明，界面图片、图标、背景、宠物图、房间装饰图及相关 3D 视觉素材均由 AI 生成，生成时未使用他人的图片作为参考。
- 本轮重新运行 `npm run build` 成功，`npm run lint` 退出码为 0，仍有既有警告。此前高危级别的 `npm audit` 检查报告 0 个漏洞，本轮没有重复运行。

## 发布注意

本记录说明素材来源，未独立核验生成平台的使用条款。

Zhuque Fangsong 是目前标注为 technical preview 的字体。它已按 OFL 1.1 收录许可文本和版权说明，仍需留意上游版本状态及本地文件的来源版本。

## 当前结论

图片来源已统一记录。字体许可与图片来源分开列示，详见[第三方许可说明](../THIRD_PARTY_NOTICES.md)。