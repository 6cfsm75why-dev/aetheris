<p align="center"><img src="public/aetheris.svg" width="72" alt="Aetheris logo"></p>
<h1 align="center">Aetheris</h1>
<p align="center">A modding-focused Minecraft: Java Edition launcher for Windows.<br>
<a href="https://6cfsm75why-dev.github.io/aetheris/">Website</a> · <a href="https://github.com/6cfsm75why-dev/aetheris/releases/latest">Download</a> · <a href="https://github.com/6cfsm75why-dev/aetheris/issues">Report a bug</a></p>

Built with **Tauri 2** (Rust backend) and **React, Vite, Tailwind** (UI).

## Install
Download `Aetheris-Setup-0.6.0.exe` from the [latest release](https://github.com/6cfsm75why-dev/aetheris/releases/latest). It installs for your Windows user only (no admin), adds Start menu and desktop shortcuts, and keeps your worlds if you uninstall. Windows SmartScreen will say "unknown publisher" because the app isn't code-signed yet: click **More info → Run anyway**.

## Microsoft sign-in
Aetheris uses its own Azure app (client ID `893c33d7-830b-4e43-ba15-67903bb704b9`), so there's nothing to set up. Sign-in starts working once Mojang approves that app ID; until then Microsoft accounts get a "403" error. Developers can point it at their own Azure app under **Settings → Microsoft sign-in → Advanced**.

## What's real
| Feature | How |
|---|---|
| Microsoft sign-in | Device code flow → Xbox Live → XSTS → Minecraft. Refresh token in Windows Credential Manager |
| Install any version | Mojang manifest, libraries, natives, assets, all SHA-1 checked; shared between instances |
| Loaders | Vanilla, Fabric, Quilt (profiles from their meta APIs), NeoForge and Forge (official installers run headless) |
| Java | Finds installed Java; downloads Eclipse Temurin 8/17/21/25 automatically when a version needs it |
| Launch | Real Java command line, live colour-coded logs (log4j XML parsed), playtime, crash detection |
| Crash analyzer | Local rules: out of memory, wrong Java, bad JVM flag, missing/duplicate mods, Mixin failures, GPU driver, broken files. One-click fixes |
| Pre-launch check | Reads every mod jar: wrong loader, duplicates, missing dependencies, memory |
| Mods | Modrinth search and install with required dependencies; CurseForge too with your own API key |
| Modpacks | Install Modrinth packs, import/export `.mrpack`, update packs |
| Server hosting | Vanilla, Fabric, NeoForge, Forge servers: EULA prompt, console, players, op/kick, TPS, CPU/RAM, server.properties, whitelist |
| Skins | 3D wardrobe preview with 12 poses; import a PNG or copy a player's skin by name; wear it on your account |
| Capes | Your capes from Minecraft, OptiFine, MinecraftCapes and LabyMod; switch your official cape; design your own (cape and elytra) |
| Render studio | Pose your player (12 poses or by hand), pick shot, background and lighting, render a PNG up to 4K for profile pictures and banners; light it with your own HDRIs |
| Selfie mode | GTA-style selfie camera in game (F6): poses, grid, photos, Minecraft-style screen. Built in for every release 1.20.1 to 26.4.1 on Vanilla, Fabric and Quilt; nothing to install |
| Friends can join | playit.gg (official agent, downloaded on first use) or UPnP |

## Build it yourself
One-time: Visual Studio Build Tools ("Desktop development with C++"), Rust (rustup.rs), Node.js LTS. Then in this folder:
```
npm install
npm run tauri dev      # run with live reload
npm run tauri build    # installers in src-tauri/target/release/bundle/
```

## Layout
| Path | What |
|---|---|
| `src/App.jsx` | App shell: state, events from Rust, sidebar, top bar, sign-in |
| `src/views/*.jsx` | Library, Servers, Browse, Skins, Capes, Render, Console, Tuner, Settings |
| `src/render/` | Render studio: three.js scene, poses, high-quality stills |
| `src/skins/` | 3D wardrobe scene (three.js + skinview3d), poses, starter skin, cape designer helpers |
| `src/ui.jsx`, `src/icons.js`, `src/api.js` | Shared components, icon list, helpers |
| `src-tauri/src/*.rs` | Backend modules: `auth`, `skins`, `capes`, `media`, `versions`, `java`, `launch`, `crash`, `instances`, `content`, `server`, `tunnel`, `tasks`, `settings`, `util` |
| `installer/aetheris.nsi` | The NSIS script used to build the setup .exe |
| `tests/e2e/` | End-to-end tests with fake Mojang/Modrinth/Microsoft servers |
| `docs/` | The website (GitHub Pages) |
| `Start Dev Mode.bat` | Double-click on Windows to run the app in live dev mode |

Data lives in `%APPDATA%\gg.aetheris.launcher` (instances, servers, shared libraries/assets, Java runtimes).


## Website
The landing page is `docs/index.html`, a single file served by GitHub Pages from the `docs` folder.

---
Aetheris is not an official Minecraft product. It is not approved by or associated with Mojang or Microsoft. Minecraft is a trademark of Mojang AB.

## Selfie mode add-on
`selfie/` is the in-game part: a small Fabric add-on built once per Minecraft version from one source (`//#if MC >= …` lines). `.github/workflows/selfie.yml` builds it for 1.20.1 to 26.4.1, starts each real game in a virtual screen and runs a self-test. The tested jars live in `src-tauri/selfie/` and Aetheris loads the right one with `-Dfabric.addMods` when you press Play.
