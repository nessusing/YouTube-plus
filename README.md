# YouTube+

A Chrome extension (MV3) with a few tools for YouTube. No API key: it uses the Google account already signed in to your browser.

<table>
  <tr>
    <td><img src="docs/images/danmaku.png" alt="Comments flying over the video in three lanes" width="380"></td>
    <td><img src="docs/images/miniplayer-scroll.png" alt="The player shrinks to a corner window when you scroll down" width="380"></td>
  </tr>
</table>

## Features

- **TL;DR** — an icon on every thumbnail opens Gemini's key points and says whether the title is honest.
- **Comment danmaku** — comments appear over the video at the moment they talk about, as caption cards, flying lines or a side panel. Off by default.
- **Send danmaku** — type in the box next to the danmaku button; it goes out as a public YouTube comment from your account, starting with the moment you began typing (click × on the time to post without it). At most 2 a minute by default.
- **Queue** — use one of your own playlists as the queue, so it survives tabs and devices; watched videos can be removed.
- **Digest later** — save videos you would rather not watch from their ⋮ menu; when you say so, Gemini Notebook turns each into a short report, and audio if you like. Read, listen, ask follow-up questions and manage them on one page.
- **Player** — the watch-page player shrinks to a corner window as you scroll; the miniplayer gets controls, free dragging, minimize and a desktop pop-out; back-to-top and single-video loop.

Click the toolbar icon for settings. Each feature has its own switch, and the interface (English or Chinese) follows YouTube's language.

## Install

Tested with Node.js 22.

```sh
git clone https://github.com/nessusing/YouTube-plus.git
cd YouTube-plus
npm install
npm run build
```

Open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `.output/chrome-mv3`. Then refresh any open YouTube tabs.

TL;DR and AI-timed danmaku also need you to be signed in to [Gemini](https://gemini.google.com), with Gemini Apps Activity and the YouTube app turned on. TL;DR prepares summaries ahead of time; you can turn that off in settings. Digest later needs you to be signed in to [Gemini Notebook](https://notebook.google.com); it has a usage limit, so nothing is generated until you click.

## Ask your AI how to use it

Paste this into the AI assistant you already use:

> Read https://github.com/nessusing/YouTube-plus — the README first, then `docs/SPEC.md` and `docs/specs/` (written in Chinese). Then, in my language, help me install it and explain how to use each feature, one step at a time.

For development, point your coding agent at [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE)

## Disclaimer

Unofficial, and not affiliated with YouTube or Google. It relies on undocumented YouTube, Gemini and Gemini Notebook web interfaces, which can break at any time and may put your account at risk. Use at your own risk.

Videos, thumbnails and comments shown in the screenshots belong to their respective owners and are not covered by the MIT license.
