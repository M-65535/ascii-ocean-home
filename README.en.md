<div align="center">

# ASCII Ocean Home

**Search, weather and AI search on one new tab page**

Multi-engine search, quick links, local history, image search, AI search with your own key, a weather card, themes and backups, over a living character ocean

![version](https://img.shields.io/badge/version-0.4.232-2f63d0?style=flat-square)
![platform](https://img.shields.io/badge/platform-Edge%20%7C%20Chromium-1d1c1a?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-blue?style=flat-square)
![status](https://img.shields.io/badge/status-published-2f63d0?style=flat-square)

[简体中文](README.md) ｜ **English**

[Quick start](#quick-start) · [What it does](#what-it-does) · [Screens](#screens) · [The fish](#the-fish) · [Keyboard](#keyboard) · [Permissions](#permissions) · [FAQ](#faq)

</div>

![New tab](docs/assets/demo.gif)

## What it does

A Manifest V3 new tab extension that puts search, weather and AI on one page:

- **Multi-engine search:** switch between Bing, Baidu and Google; paste a URL and it opens directly.
- **Quick links:** your own sites with names and URLs. Icons come from the browser's favicon cache; when there is none, the first letter stands in.
- **Local search history:** recorded automatically, capped, deletable row by row or all at once, with an empty state.
- **Image search:** pick a local file, drop an image onto the page or paste one, and search it via Sogou. Yandex is available once enabled in settings.
- **AI search:** add your own key (DeepSeek or an OpenAI-compatible service; the `thinking` field is only sent to DeepSeek). Describe what you want and it restates the request, then returns several groups of search keywords with specific sites for each (Bilibili, GitHub, Xiaohongshu and others). You can stop, regenerate or copy the result, and add any suggested site to "my engines" in one click. Without a key it shows a three-step guide.
- **Weather card:** now, the next hours and the next days. A fixed city or IP-based location; Chinese or English; results cached for 30 minutes.
- **Glass:** the search field, corner buttons, menus and panels share one recipe: tint, grain and a backdrop blur. The rim adds a lens refraction and highlight, so the background bends where it passes underneath. Both strengths are adjustable in settings (glass opacity and edge distortion); at 0 it becomes a flat frosted surface.
- **Themes:** follow the system or pin light or dark; six palettes plus a custom accent; font pairs, motion and glass settings.
- **Data and backup:** export and import settings (the AI key is not included). Deleting all local data takes a two-step confirmation.
- **Idle:** rendering pauses when the tab is hidden.

**On networking:** there is no account, no cloud sync and no analytics. Settings, history and your AI key stay on this machine. Data leaves it only for these jobs: search terms go to the engine you picked, your IP-based city and coordinates to ipip and Photon, weather comes from Open-Meteo, images go to Sogou or Yandex, and prompts go to the AI service you configured.

> Status: published on the Microsoft Edge Add-ons store. Version history lives in [Releases](https://github.com/M-65535/ascii-ocean-home/releases).

## Quick start

### Requirements

- Node.js 18+
- Python 3 (only for `npm run build:store`, which zips the package; set `PYTHON` to point at a specific interpreter)
- Edge or any Chromium browser (105+ recommended: the UI uses CSS `:has()`, older builds may render incorrectly)

### Load locally

```bash
git clone https://github.com/M-65535/ascii-ocean-home.git
cd ascii-ocean-home
npm install
npm run build:extension
```

Open `edge://extensions` (`chrome://extensions` on Chrome or Brave), enable **Developer mode**, choose **Load unpacked** and select `dist-extension/`.

### First run

- Settings: the gear at the top left of the new tab, or "Extension options" from the extensions page.
- AI search: click the **AI search** chip inside the search box, or start the input with `?`.
- Do not move `dist-extension/`. The extension ID comes from its path, so moving it creates another extension with fresh local storage.
- After rebuilding, refresh the extension once on the extensions page.

### Download instead

Get the packaged zip from [Releases](https://github.com/M-65535/ascii-ocean-home/releases). Unzip it and load that folder with **Load unpacked**, as above.

### Store install

Search for `ASCII Ocean Home` in Edge's add-ons store (Extensions → Get extensions).

New listings take time to enter the store's search index. If it is not listed yet, download the zip from [Releases](https://github.com/M-65535/ascii-ocean-home/releases) and load it unpacked.

## Screens

<img src="docs/assets/screenshot-home.png" alt="New tab, still frame">

<p align="center"><sub>Still frame of the new tab (1280×800, open for full size)</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshot-engines.png" alt="Engine switcher"></td>
<td width="50%"><img src="docs/assets/ai.gif" alt="AI search"></td>
</tr>
<tr>
<td align="center"><sub>Engine switcher; drag to reorder in settings</sub></td>
<td align="center"><sub>AI search: keywords plus suggested sites</sub></td>
</tr>
</table>

<img src="docs/assets/screenshot-settings.png" alt="Settings page">

<p align="center"><sub>Settings: theme, palettes, fonts, motion, fish, backup</sub></p>

<img src="docs/assets/screenshot-weather.png" alt="Expanded weather card: now, the next hours and the next days">

<p align="center"><sub>Expanded weather card: current conditions, the next hours and the next days (example city: Beijing)</sub></p>

<img src="docs/assets/screenshot-theme-toggle.png" alt="Day/night toggle: pufferfish by day, manta ray by night" width="560">

<p align="center"><sub>Corner switch: pufferfish by day ⇄ manta ray by night; docked at the edge until hover or keyboard focus</sub></p>

The background is a live ASCII ocean: shoals drift in from the edges, sharks cross, currents move. It stays out of the way of the features above.

## Keyboard

| Key | What it does |
|---|---|
| `Enter` | Search, or open the URL you typed. While an IME is composing, it confirms the candidate first |
| `Esc` | Clear the field; close the history dropdown or the engine menu when one is open |
| `↑` / `↓` | Move through the search history while it is open |
| `?` (or the full-width `？`) at the start | Switch straight into AI search |
| `Tab` | Reaching the corner day/night switch slides it out |

## The fish

<img src="docs/assets/fish-showcase.png" alt="Fish sheet: the adults of 11 species">

<p align="center"><sub>Adults of the 11 fish species. Each fish also has juvenile, subadult, old and mega body forms, mixed by a volume budget on the new tab, so megas are uncommon.</sub></p>

## Development

```bash
npm run dev             # ocean demo only (index.html + demo.ts)
npm run build:extension # extension bundle to dist-extension/
npm run typecheck       # TypeScript checks
npm run build:store     # clean build, validation and release/*.zip
```

Design labs live in `lab/` and build to `dist-lab/`:

```bash
npx vite build --config vite.lab.config.ts
```

- `lab/mode-switch/rect.html`: the day/night toggle playground (three sizes, light and dark glass)
- `lab/mode-switch/shapes.html`: pufferfish and manta ray shape studies
- `lab/mode-switch/showcase.html`: the fish sheet above

### Layout

```
extension/            extension source (new tab, options, mode switch, AI, weather)
  public/             shipped assets: manifest, fonts, tour images, icons, privacy page
  newtab.ts/html      the new tab page
  options.ts/html     the settings page
src/                  the ASCII ocean engine (renderer, fish, sharks, spatial hash)
lab/                  design labs
tools/                build script (build:store, used for packaging)
docs/assets/          README screenshots and GIFs
index.html + demo.ts  demo page for npm run dev only
```

## Permissions

| Permission | Why |
|---|---|
| `favicon` | Site icons for quick links (read from the local cache, no request) |
| `https://myip.ipip.net/*` | City-level IP location for the weather card |
| `https://photon.komoot.io/*` | City name to coordinates |
| `https://geocoding-api.open-meteo.com/*` | Fallback geocoding when the above is unreachable |
| `https://api.open-meteo.com/*` | Weather data |
| `https://pic.sogou.com/*`, `https://ris.sogou.com/*` | Image search, only when the user picks an image |
| `https://yandex.ru/*` | Alternate image search (after enabling it in settings) |
| `https://api.deepseek.com/*` | Built-in AI provider |
| `https://*/*` (optional) | Any OpenAI-compatible endpoint the user configures; requested at runtime, never granted by default |

**Privacy:** no analytics, no telemetry; settings, history and your key stay on this machine. Network calls happen only for the features above, and only when they are on and used. What gets sent is listed in the table. The full policy ships with the extension: [`privacy.html`](extension/public/privacy.html).

## FAQ

<details>
<summary>Does it collect my search history?</summary>

No. History goes to local `localStorage` only, is capped, and can be deleted row by row. Settings also offer "delete all local data" (two-step confirmation).
</details>

<details>
<summary>Do I need a key for AI search?</summary>

Yes. The extension ships with no key. Add your own DeepSeek or OpenAI-compatible service in settings, and it stays on this machine. Without one, AI mode shows a three-step guide.
</details>

<details>
<summary>Why does the weather card stay at "—°"?</summary>

On a fresh install it resolves your IP to a city, turns that city into coordinates, then fetches the forecast, which takes a few seconds on a cold start. Results are cached for 30 minutes afterwards. If a load fails, click the card to retry.
</details>

<details>
<summary>Why is the corner toggle invisible?</summary>

It docks at the right edge showing only a sliver and slides out on hover. Keyboard focus opens it too, and it retracts when the pointer leaves or focus moves away.
</details>

<details>
<summary>How do I add shortcuts or reorder engines?</summary>

The row of shortcuts ends with a `+` tile: click it, fill in a name and URL, and drag the tiles to reorder them. Engine order is set by dragging rows under "Search engines" in settings; unticking one keeps it out of the new tab.
</details>

<details>
<summary>Where is my data stored? Does it follow me to another machine?</summary>

In `localStorage` on this browser profile, so it does not move with you. Settings can be exported and imported (the AI key is excluded), and "delete all local data" removes settings, history, the weather cache, the tour flag and the key together.
</details>

<details>
<summary>Any known limits?</summary>

Megas are uncommon because they take a large share of the volume budget; squid and jellyfish are drifters and do not appear on the new tab; AI search returns keywords and suggested sites rather than prose answers; the weather card keeps city names in English.
</details>

## Support

The extension is free and open source. Donations unlock nothing and change nothing about the app. If it is useful to you, you can buy me a coffee here:

<https://afdian.com/a/M-65535>

See [SUPPORT.md](SUPPORT.md) for details.

## Credits and license

The ocean and character-rendering engine comes from [ascii-sharks](https://github.com/stackedlol/ascii-sharks) (MIT, © 2026 drewdi). This project adds the new tab page, settings, weather, AI search and the day/night switch on top, and expands the cast to 11 species with growth stages from juvenile to mega. QR codes are generated locally with [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT). Bundled fonts use the SIL Open Font License 1.1; the per-font texts are in [`NOTICE.txt`](extension/public/NOTICE.txt).

Copyright (c) 2026 M-65535 · Released under the MIT license; see [LICENSE](LICENSE).

The name "ASCII Ocean Home", its icon and the copyright line above are not granted by that
license. If you redistribute a derivative, use your own name and icon so nobody mistakes it
for an official build.
