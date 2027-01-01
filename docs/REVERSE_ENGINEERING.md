# Reverse Engineering `fatecafe.com/leitor` (via REA `rea@7.2.0`)

Static analysis was performed on 40 Vite JS bundle chunks fetched from `https://fatecafe.com/leitor` using `npx -y rea-agents@latest analyze-javascript-application` (183,393 AST nodes visited, 0 parse failures, 1,517 findings, 107 request relations).

---

## 1. Story Indexes & Chapter Lists

Fate Café serves pre-built catalog JSONs backed by Atlas Academy data (`https://api.atlasacademy.io` / `https://static.atlasacademy.io`) and its own static CDN (`https://assets.fatecafe.com`):

| Category | Endpoint | Contents |
| --- | --- | --- |
| **Main Story** (Arc 1, 1.5, 2, 2.5, 3) | `https://assets.fatecafe.com/data/atlas/reader.json` | 5 arcs, 42 chapters, 809 sections, 3,052 scripts |
| **Events** | `https://fatecafe.com/reader-data/events.json` | 115 events, 2,174 sections, 4,720 scripts |
| **Interludes** | `https://fatecafe.com/data/atlas/reader-interludes.json` | 216 servants, 281 interludes, 1,097 scripts |
| **Valentines** | `https://fatecafe.com/data/atlas/reader-valentines.json` | 451 servants |
| **Figure Metadata** (face-sheet coordinates) | `https://fatecafe.com/reader-data/figures-jp.json` | `offsetX`, `offsetY`, `faceX`, `faceY`, `faceSize`/`faceSizeRect` |
| **PT-BR Translation Overlays** | `https://assets.fatecafe.com/data/atlas/reader-translations/<chapter>-ptbr.json` | Optional PT-BR script translations |

### Script URL Resolution (`parseScript.js`)
Raw FGO script `.txt` files are hosted on Atlas Academy's static CDN:
```
https://static.atlasacademy.io/{region}/Script/{prefix}/{scriptId}.txt
```
Where `{region}` is `NA` (English) or `JP` (Japanese fallback when not yet localized to NA), and `{prefix}` is:
- `WarEpilogue108` → `01/WarEpilogue108`
- Starts with `94` → `94/{scriptId.slice(0,4)}/{scriptId}`
- Starts with `0` or `9` → `{scriptId.slice(0,2)}/{scriptId}`
- Otherwise → `Common/{scriptId}`

### Media Asset URLs (for On-Demand Offline Media Manager)
- **Backgrounds**: `https://static.atlasacademy.io/{region}/Back/back{sceneId}{Number(sceneId) >= 101900 ? "_1344_626" : ""}.png`
- **Character Sprites**: `https://static.atlasacademy.io/{region}/CharaFigure/{figureId}/{figureId}_merged.png` (fallback: `{figureId}.png`)
- **Inline Images / CGs**: `https://static.atlasacademy.io/{region}/Image/{name}/{name}.png`
- **BGM**: `https://static.atlasacademy.io/{region}/Audio/Bgm/{fileName}/{fileName}.mp3`
- **Sound Effects**: `https://static.atlasacademy.io/{region}/Audio/{SE|Battle|ResidentSE|SE_N}/{seName}.mp3`

---

## 2. FGO Script Format & Parser Logic (`parseScript.js`)

FGO scripts are line-oriented plain text files using full-width prefixes and square-bracket commands:

### Dialogue & Inline Markup
- `＠SpeakerName` — Sets current speaker (may contain inline `[RRGGBB]text[-]` color codes).
- Text lines accumulate until `[k]` or `[q]` (wait for tap/click).
- Inline tags:
  - `[r]` / `[sr]` — Line break.
  - `[line N]` — Horizontal dash (`—` repeated N times).
  - `[RRGGBB]...[-]` — Inline hex text color.
  - `[#base:ruby]` — Ruby/furigana annotation.
  - `[%1]` — Master (player) name substitution.
  - `[&male:female]` — Gender-dependent text branch.

### Choices
- `？1：Option A`, `？2：Option B` — Branching player choices.
- `？！` — End of choice block.

### Stage, Sprite, Background, Transition & Audio Commands
- **Characters**:
  - `[charaSet <code> <figureId> <baseFace> <name>]` / `[masterSet ...]` — Registers a character slot (`A`–`Z`).
  - `[charaTalk <code>]` / `[charaTalk on|off|depthOn|depthOff]` — Highlights active speaker.
  - `[charaFace <code> <faceIndex>]` / `[charaFaceFade <code> <faceIndex> <duration>]` — Switches expression index (1-indexed into the merged sprite face sheet).
  - `[charaFadein <code> <duration> <pos>]` / `[charaFadeout <code> <duration>]` / `[charaPut <code> <pos>]` / `[charaClear]` — Positions and visibility.
    - Preset slots: `0` = `(-256, 0)`, `1` = `(0, 0)`, `2` = `(256, 0)`, `3` = `(-438, 0)`, `4` = `(-512, 0)`, `5` = `(438, 0)`, `6` = `(512, 0)`, or explicit `x,y`.
  - `[charaChange <code> <figureId> ...]` / `[charaCrossFade ...]` — Swaps character sprite.
  - `[charaScale <code> <scale>]` / `[charaDepth <code> <depth>]` / `[charaMove <code> <pos> <dur>]`
- **Backgrounds & CGs**:
  - `[scene <sceneId>]` / `[sceneSet <code> <sceneId> <scale>]` — Changes background.
  - `[imageSet <code> <name> <scale>]` / `[pictureFrame <name>]` — Overlays/CGs.
- **Transitions & Effects**:
  - `[fadeout <color> <seconds>]` / `[fadein <color> <seconds>]`
  - `[wipeout <pattern> <seconds>]` / `[wipein <pattern> <seconds>]`
  - `[messageOff]` / `[messageOn]` — Hides/shows dialogue box.
- **Audio**:
  - `[bgm <fileName> <fadeSec> <vol>]` / `[bgmStop <fileName> <fadeSec>]`
  - `[se <fileName>]` / `[voice <folder> <fileName>]`

---

## 3. Reading Progress, Bookmarks & Settings Storage

From `readerProgress.js`, `readerStorage.js`, and `readerLibrary.js`:
- **Progress (`localStorage` key `fate-cafe:progresso:v1`)**:
  ```json
  {
    "fgo": {
      "<chapterId>": {
        "read": [0, 1, 2],
        "last": 2,
        "checkpoint": { "section": 2, "scriptId": "0100000210", "scriptLine": 42 },
        "updatedAt": 1735689600000
      }
    }
  }
  ```
- **Last Scene (`fgo-reader:last-scene:v1`)**: Stores `{ chapterId, chapterName, sectionIndex, sectionName, savedAt }` for instant resume.
- **Text Settings (`fgo-reader:text:v2`)**: `{ boxOpacity, textScale, visibleLines, autoHeight, lineSpacing, speed: "slow"|"normal"|"fast"|"instant", effects: "full"|"reduced"|"off" }`.
- **Audio Settings (`fgo-reader:audio:v1`)**: `{ volume, bgmVolume, sfxVolume, muted }`.
- **Bookmarks / Favorites / Quotes**: Stored via `/api/reader/favorites` and `/api/reader/quotes` when online on Fate Café; in our standalone offline Android app, these are persisted locally in `localStorage` + Capacitor `Filesystem`!
