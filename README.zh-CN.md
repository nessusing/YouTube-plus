# YouTube+

[English](README.md) | 简体中文

**点开之前先知道视频讲了什么；评论在它说到的那一刻，以弹幕飞过画面。** 一个 YouTube 的 Chrome 扩展。

**免费，不需要 API key。** 总结用的是网页版 Gemini 和 Gemini Notebook（NotebookLM），直接用浏览器里已经登录的 Google 账号。免费账号就能用，用量以 Google 的限制为准。

<p align="center"><img src="docs/images/danmaku-demo.webp" alt="带时间戳的评论以弹幕飞过视频" width="720"></p>

<table>
  <tr>
    <td><img src="docs/images/danmaku.png" alt="评论分三行飞过视频" width="380"></td>
    <td><img src="docs/images/miniplayer-scroll.png" alt="向下滚动时播放器缩到角落" width="380"></td>
  </tr>
</table>

## 功能

- **TL;DR**：每个缩略图上有个图标，点开是 Gemini 总结的要点，以及标题是否属实。
- **评论弹幕**：评论在它谈到的时刻出现在画面上，可选字幕卡、飞行弹幕或侧栏。默认关闭。
- **发弹幕**：在弹幕开关旁的输入框里打字，会用你的账号发成一条公开的 YouTube 评论，开头带上你开始打字的时间（点时间上的 × 可以不带）。默认每分钟最多 2 条。
- **队列**：用你自己的某个播放列表当队列，换标签页、换设备都还在；看过的可以移除。
- **摘要**：不想看完的视频，从 ⋮ 菜单存下来；你说开始时，Gemini Notebook 把每个视频写成一篇简短报告，也可以生成音频。在一个页面里读、听、追问和管理。
- **播放器**：播放页向下滚动时播放器缩成角落小窗；小窗有控制条、可随意拖动、最小化、弹到桌面；另有回到顶部和单曲循环。

点工具栏图标打开设置。每个功能有单独开关，界面语言（中文或英文）跟随 YouTube。

## 安装

1. 从[最新版本](https://github.com/nessusing/YouTube-plus/releases/latest)下载 `youtube-plus-*-chrome.zip` 并解压。
2. 打开 `chrome://extensions`，开启「开发者模式」。
3. 点「加载已解压的扩展程序」，选解压出来的文件夹，然后刷新已经打开的 YouTube 页面。

<details>
<summary>从源码构建</summary>

在 Node.js 22 上测试过。

```sh
git clone https://github.com/nessusing/YouTube-plus.git
cd YouTube-plus
npm install
npm run build
```

然后按上面的方法加载 `.output/chrome-mv3`。

</details>

TL;DR 和 AI 定时弹幕还需要登录 [Gemini](https://gemini.google.com)，并开启「Gemini 应用活动记录」和 YouTube 应用。TL;DR 会提前生成总结，可以在设置里关掉。摘要功能需要登录 [Gemini Notebook](https://notebook.google.com)；它有用量限制，所以不点不生成。

## 让你的 AI 教你用

把这段发给你常用的 AI 助手：

> 阅读 https://github.com/nessusing/YouTube-plus ，先看 README，再看 `docs/SPEC.md` 和 `docs/specs/`。然后一步一步帮我安装，并讲解每个功能怎么用。

参与开发的话，让你的编程助手先读 [AGENTS.md](AGENTS.md)。

## 许可证

[MIT](LICENSE)

## 免责声明

非官方项目，与 YouTube 和 Google 无关。它依赖 YouTube、Gemini 和 Gemini Notebook 网页版未公开的接口，随时可能失效，也可能给你的账号带来风险。请自行承担风险。

动图画面出自 [Big Buck Bunny](https://peach.blender.org)，© Blender Foundation，CC BY 3.0，其中的评论是编造的。截图里的视频、缩略图和评论归各自所有者，不在 MIT 许可范围内。
