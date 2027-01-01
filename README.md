# FGO Offline Reader

A standalone, offline-capable Android visual novel reader for **Fate/Grand Order**, built by reverse-engineering [fatecafe.com/leitor](https://fatecafe.com/leitor) with [REA (`morluto/rea`)](https://github.com/morluto/rea).

All FGO story text—**Main Story** (Arc 1 Singularities, Arc 1.5 Epic of Remnant, Arc 2 Lostbelts, Arc 2.5 Ordeal Call, Arc 3 After-Time), **Events**, and **Servant Interludes**—is bundled directly inside the app in compact gzipped JSON chunks so every line works **100% offline out of the box**.

## Download (Android APK)

- **Direct APK Download (Latest):** [FGO-Offline-Reader-debug.apk](https://github.com/Hamzahxvi/FGO-reader/releases/latest/download/FGO-Offline-Reader-debug.apk)
- **All Releases:** [GitHub Releases (`v0.1.6`)](https://github.com/Hamzahxvi/FGO-reader/releases/tag/v0.1.6)

> **Install note:** Enable **"Install from unknown sources"** on your Android device if prompted when opening the `.apk`.

## Features

- **100% Offline Story Text**: All bundled scripts decompress on demand in milliseconds via `fflate` without needing an internet connection.
- **Authentic FGO Script Parser**: Reverse-engineered from `parseScript.js`, supporting speaker headers (`＠`), inline hex colors (`[RRGGBB]...[-]`), ruby/furigana (`[#base:ruby]`), line breaks (`[r]`/`[sr]`), dashes (`[line N]`), Master name (`[%1]`), gender branches (`[&male:female]`), interactive dialogue choices (`？1：`/`？！`), backgrounds (`[scene]`), character sprites & positioning (`[charaSet]`/`[charaFadein]`/`[charaTalk]`), screen fades, and BGM (`[bgm]`/`[bgmStop]`).
- **Mobile Visual Novel UI**: Dark-mode-first interface with tap-to-advance, typewriter speed controls, auto-play, backlog/history with tap-to-jump, section jump drawer, bookmarks, font size & box opacity sliders, and auto-saved reading checkpoints.
- **In-App Offline Media Manager**: Keeps the APK compact by bundling all text inside the APK while letting you download and cache chapter backgrounds, character sprites, and BGM to Android local storage (`@capacitor/filesystem`) on demand.

## Project Structure

- `docs/REVERSE_ENGINEERING.md` — REA analysis of `fatecafe.com/leitor` endpoints, script syntax, and storage schemas.
- `scripts/scrape_fgo_story.py` — Resumable, rate-limited scraper and gzipped chunk packager.
- `public/story-data/` — Bundled `catalog.json.gz`, `figures.json.gz`, `manifest.json`, and `chunks/*.json.gz` (each well under GitHub's 50MB limit).
- `src/` — Vite + React + TypeScript visual novel reader and Capacitor integration.
- `android/` — Capacitor Android project.

## Building Locally

```bash
npm install
# Optional: refresh story data chunks
python3 scripts/scrape_fgo_story.py

# Build web app and sync to Android
npm run build
npx cap sync android

# Compile Debug APK (requires JDK 17+ and Android SDK)
cd android && ./gradlew assembleDebug
```

The compiled APK is output at `android/app/build/outputs/apk/debug/app-debug.apk`.
