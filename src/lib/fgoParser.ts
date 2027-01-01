import type {
  ChoiceOption,
  ReaderStep,
  StageCharacter,
  StageSnapshot,
  TextSpan,
} from '../types';

const ATLAS_STATIC = 'https://static.atlasacademy.io';
const HIGH_RES_BACK_THRESHOLD = 101900;

// Exact preset slots reverse-engineered from parseScript.js (Le)
const PRESET_POSITIONS: Record<number, { x: number; y: number }> = {
  0: { x: -256, y: 0 },
  1: { x: 0, y: 0 },
  2: { x: 256, y: 0 },
  3: { x: -438, y: 0 },
  4: { x: -512, y: 0 },
  5: { x: 438, y: 0 },
  6: { x: 512, y: 0 },
};

export function getFigureMergedUrl(figureId: number, region = 'NA'): string {
  return `${ATLAS_STATIC}/${region}/CharaFigure/${figureId}/${figureId}_merged.png`;
}

export function getFigureFallbackUrl(figureId: number, region = 'NA'): string {
  return `${ATLAS_STATIC}/${region}/CharaFigure/${figureId}/${figureId}.png`;
}

export function getBackgroundUrl(sceneId: string, region = 'NA'): string {
  const num = Number(sceneId);
  const suffix = Number.isFinite(num) && num >= HIGH_RES_BACK_THRESHOLD ? '_1344_626' : '';
  return `${ATLAS_STATIC}/${region}/Back/back${sceneId}${suffix}.png`;
}

export function getBgmUrl(fileName: string, region = 'NA'): string {
  return `${ATLAS_STATIC}/${region}/Audio/Bgm/${fileName}/${fileName}.mp3`;
}

export function resolveBannerUrl(bannerUrl?: string): string | null {
  if (!bannerUrl) return null;
  if (bannerUrl.startsWith('./')) return bannerUrl;
  if (/^https?:\/\//i.test(bannerUrl)) return bannerUrl;
  if (bannerUrl.startsWith('/')) return `https://assets.fatecafe.com${bannerUrl}`;
  return `https://assets.fatecafe.com/${bannerUrl}`;
}

export function toJpFallbackUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.includes('/NA/')) return url.replace('/NA/', '/JP/');
  return null;
}

function parsePosition(raw?: string): { x: number; y: number } {
  if (!raw) return { x: 0, y: 0 };
  if (raw.includes(',')) {
    const [xs, ys] = raw.split(',');
    return { x: parseFloat(xs) || 0, y: parseFloat(ys) || 0 };
  }
  const idx = parseInt(raw, 10);
  return PRESET_POSITIONS[idx] ?? { x: 0, y: 0 };
}

/**
 * Tokenize an FGO bracket command line like:
 *   [charaSet B 98003000 2 "Dr. Roman"]
 */
function tokenizeCommand(inner: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && /\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

/**
 * Parse inline FGO text markup into structured TextSpans:
 * - [r], [sr] -> line break
 * - [line N] -> em-dash repeated N times
 * - [RRGGBB] ... [-] -> colored span
 * - [#base:ruby] -> ruby text
 * - [%1] -> player master name
 * - [&male:female] -> gender branch
 * - strips control tags like [k], [q], [wt ...], [f ...], [i], [s], [tVoice ...]
 */
export function parseInlineMarkup(
  raw: string,
  masterName = 'Ritsuka',
  masterGender: 'male' | 'female' = 'male'
): TextSpan[] {
  const spans: TextSpan[] = [];
  const colorStack: string[] = [];

  const pushText = (text: string, ruby?: string) => {
    if (!text) return;
    const color = colorStack.length ? colorStack[colorStack.length - 1] : undefined;
    const prev = spans[spans.length - 1];
    if (!ruby && prev && !prev.isBreak && !prev.ruby && prev.color === color) {
      prev.text += text;
    } else {
      spans.push({ text, color, ruby });
    }
  };

  let i = 0;
  const len = raw.length;
  while (i < len) {
    const ch = raw[i];
    if (ch === '[') {
      const close = raw.indexOf(']', i + 1);
      if (close !== -1) {
        const tag = raw.slice(i + 1, close);
        i = close + 1;

        if (tag === 'k' || tag === 'q' || tag === 'page') {
          continue;
        }
        if (tag === 'r' || tag === 'sr' || tag === 'csr') {
          spans.push({ text: '\n', isBreak: true });
          continue;
        }
        if (tag === '-') {
          if (colorStack.length > 0) colorStack.pop();
          continue;
        }
        if (/^[0-9a-fA-F]{6}$/.test(tag)) {
          colorStack.push(`#${tag}`);
          continue;
        }
        if (tag === '%1') {
          pushText(masterName);
          continue;
        }
        if (tag.startsWith('&')) {
          const rest = tag.slice(1);
          const sep = rest.indexOf(':');
          if (sep !== -1) {
            const male = rest.slice(0, sep);
            const female = rest.slice(sep + 1);
            pushText(masterGender === 'female' ? female : male);
          } else {
            pushText(rest);
          }
          continue;
        }
        if (tag.startsWith('#')) {
          const rest = tag.slice(1);
          const sep = rest.indexOf(':');
          if (sep !== -1) {
            pushText(rest.slice(0, sep), rest.slice(sep + 1));
          } else {
            pushText(rest);
          }
          continue;
        }
        if (tag.startsWith('line ')) {
          const n = Math.max(1, Math.min(20, parseInt(tag.slice(5), 10) || 1));
          pushText('—'.repeat(n));
          continue;
        }
        // Ignore remaining inline directive tags (f, fontSize, wait, wt, tVoice, align, etc.)
        continue;
      }
    }
    const nextBracket = raw.indexOf('[', i);
    if (nextBracket === -1) {
      pushText(raw.slice(i));
      break;
    } else {
      pushText(raw.slice(i, nextBracket));
      i = nextBracket;
    }
  }

  // Trim leading/trailing empty breaks
  while (spans.length && spans[0].isBreak) spans.shift();
  while (spans.length && spans[spans.length - 1].isBreak) spans.pop();
  return spans;
}

export function spansToPlainText(spans: TextSpan[]): string {
  return spans.map((s) => (s.isBreak ? '\n' : s.text)).join('').trim();
}

function cloneStage(stage: StageSnapshot): StageSnapshot {
  const chars: Record<string, StageCharacter> = {};
  for (const [k, v] of Object.entries(stage.characters)) {
    chars[k] = { ...v };
  }
  return {
    ...stage,
    characters: chars,
  };
}

/**
 * Parse one or more FGO raw script texts belonging to a section into a linear
 * sequence of interactive ReaderSteps with full stage snapshots.
 */
export function parseFgoSectionScripts(
  scripts: Array<{ scriptId: string; region: string; text: string }>,
  masterName = 'Ritsuka',
  masterGender: 'male' | 'female' = 'male'
): ReaderStep[] {
  const steps: ReaderStep[] = [];
  let stepId = 0;

  scripts.forEach((sc, scriptIndex) => {
    const region = sc.region || 'NA';
    const stage: StageSnapshot = {
      backgroundId: null,
      backgroundUrl: null,
      bgmFile: null,
      bgmUrl: null,
      fadeColor: null,
      fadeOpacity: 0,
      activeSpeakerCode: null,
      characters: {},
      messageVisible: true,
    };

    const lines = sc.text.split(/\r?\n/);
    let currentSpeakerRaw = '';
    let dialogueBuffer: string[] = [];
    let dialogueStartLine = 0;
    let choiceBuffer: ChoiceOption[] = [];
    let inChoices = false;

    const flushDialogue = () => {
      if (dialogueBuffer.length === 0) return;
      const joined = dialogueBuffer.join('');
      const textSpans = parseInlineMarkup(joined, masterName, masterGender);
      const plain = spansToPlainText(textSpans);
      if (plain.length > 0) {
        const speakerSpans = parseInlineMarkup(currentSpeakerRaw, masterName, masterGender);
        const snapshot = cloneStage(stage);
        const hasVisibleChar = Object.values(snapshot.characters).some((c) => c.visible);
        const hasVisibleScene = Boolean(snapshot.backgroundUrl && snapshot.backgroundId !== '10000');
        // Never leave the screen stuck black on a visible dialogue line
        if (snapshot.fadeOpacity > 0 && (hasVisibleChar || hasVisibleScene)) {
          snapshot.fadeOpacity = 0;
          snapshot.fadeColor = null;
        }
        steps.push({
          id: stepId++,
          scriptId: sc.scriptId,
          scriptIndex,
          lineNumber: dialogueStartLine,
          kind: 'dialogue',
          speaker: spansToPlainText(speakerSpans),
          speakerSpans,
          textRaw: plain,
          textSpans,
          stage: snapshot,
        });
      }
      dialogueBuffer = [];
    };

    const flushChoices = () => {
      if (choiceBuffer.length === 0) return;
      steps.push({
        id: stepId++,
        scriptId: sc.scriptId,
        scriptIndex,
        lineNumber: dialogueStartLine,
        kind: 'choice',
        speaker: '',
        speakerSpans: [],
        textRaw: choiceBuffer.map((c) => c.label).join(' / '),
        textSpans: [],
        choices: [...choiceBuffer],
        stage: cloneStage(stage),
      });
      choiceBuffer = [];
      inChoices = false;
    };

    for (let idx = 0; idx < lines.length; idx++) {
      const rawLine = lines[idx];
      const trimmed = rawLine.trim();

      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('＄')) {
        continue;
      }

      // Choice block markers: ？1：Option / ？！
      if (trimmed.startsWith('？！') || trimmed === '?!') {
        flushDialogue();
        flushChoices();
        continue;
      }
      const choiceMatch = trimmed.match(/^[？?](\d+)[：:](.+)$/);
      if (choiceMatch) {
        flushDialogue();
        inChoices = true;
        dialogueStartLine = idx + 1;
        const cIdx = parseInt(choiceMatch[1], 10);
        const cText = choiceMatch[2].trim();
        const spans = parseInlineMarkup(cText, masterName, masterGender);
        choiceBuffer.push({
          index: cIdx,
          label: spansToPlainText(spans),
          spans,
        });
        continue;
      }

      // Speaker header: ＠SpeakerName (or ＠A：SpeakerName / ＠A:??? / ＠Speaker=spot)
      if (trimmed.startsWith('＠')) {
        flushDialogue();
        if (inChoices) flushChoices();
        let speakerLine = trimmed.slice(1).trim();
        const spotIdx = speakerLine.indexOf('=spot');
        if (spotIdx >= 0) {
          speakerLine = speakerLine.slice(0, spotIdx).trim();
        }
        const colonMatch = speakerLine.match(/[:：]/);
        if (colonMatch && colonMatch.index !== undefined) {
          const left = speakerLine.slice(0, colonMatch.index);
          const right = speakerLine.slice(colonMatch.index + 1).trim();
          const colorPrefixMatch = left.match(/^(\[[0-9a-fA-F]{6}\])/);
          const slotCode = left.replace(/^\[[0-9a-fA-F]{6}\]/, '').trim();
          if (/^[A-Za-z0-9]{1,4}$/.test(slotCode)) {
            stage.activeSpeakerCode = slotCode;
            speakerLine = colorPrefixMatch ? `${colorPrefixMatch[1]}${right}` : right;
          }
        }
        currentSpeakerRaw = speakerLine;
        dialogueStartLine = idx + 1;
        continue;
      }

      // Pure command line: [command arg1 ...]
      if (trimmed.startsWith('[') && trimmed.endsWith(']') && !trimmed.includes('[k]') && !trimmed.includes('[q]')) {
        // Check if this is actually inline-styled dialogue starting with [RRGGBB] or [line N] or [%1] or [&...]
        const firstTagEnd = trimmed.indexOf(']');
        const firstTag = trimmed.slice(1, firstTagEnd);
        const isInlineTextStart =
          /^[0-9a-fA-F]{6}$/.test(firstTag) ||
          firstTag === '%1' ||
          firstTag.startsWith('&') ||
          firstTag.startsWith('#') ||
          firstTag.startsWith('line ') ||
          firstTag === 'r' ||
          firstTag === 'sr';

        if (!isInlineTextStart) {
          // Process potentially multiple bracket commands on one line
          const cmdMatches = trimmed.match(/\[[^\]]+\]/g) || [];
          for (const cmdStr of cmdMatches) {
            const inner = cmdStr.slice(1, -1).trim();
            if (!inner) continue;
            const args = tokenizeCommand(inner);
            const cmd = args[0];

            switch (cmd) {
              case 'scene': {
                const sid = args[1];
                if (sid) {
                  stage.backgroundId = sid;
                  stage.backgroundUrl = sid === '10000' ? null : getBackgroundUrl(sid, region);
                }
                break;
              }
              case 'bgm': {
                const file = args[1];
                if (file) {
                  stage.bgmFile = file;
                  stage.bgmUrl = getBgmUrl(file, region);
                }
                break;
              }
              case 'bgmStop':
              case 'bgmStopEnd':
              case 'soundStopAll': {
                stage.bgmFile = null;
                stage.bgmUrl = null;
                break;
              }
              case 'charaSet':
              case 'masterSet': {
                const code = args[1];
                const figId = parseInt(args[2], 10);
                if (code && Number.isFinite(figId)) {
                  const baseFace = parseInt(args[3], 10) || 0;
                  const name = args[4] ?? '';
                  stage.characters[code] = {
                    code,
                    figureId: figId,
                    figureUrl: getFigureMergedUrl(figId, region),
                    fallbackUrl: getFigureFallbackUrl(figId, region),
                    name,
                    face: baseFace,
                    visible: false,
                    x: 0,
                    y: 0,
                    scale: 1,
                    depth: 0,
                  };
                }
                break;
              }
              case 'charaChange':
              case 'charaCrossFade': {
                const code = args[1];
                const figId = parseInt(args[2], 10);
                if (code && Number.isFinite(figId) && stage.characters[code]) {
                  stage.characters[code].figureId = figId;
                  stage.characters[code].figureUrl = getFigureMergedUrl(figId, region);
                  stage.characters[code].fallbackUrl = getFigureFallbackUrl(figId, region);
                  if (args[3]) {
                    stage.characters[code].face = parseInt(args[3], 10) || 0;
                  }
                }
                break;
              }
              case 'charaTalk': {
                const target = args[1];
                if (target === 'off' || target === 'depthOff') {
                  stage.activeSpeakerCode = null;
                } else if (target && target !== 'on' && target !== 'depthOn') {
                  stage.activeSpeakerCode = target;
                }
                break;
              }
              case 'charaFace':
              case 'charaFaceFade': {
                const code = args[1];
                const face = parseInt(args[2], 10);
                if (code && stage.characters[code] && Number.isFinite(face)) {
                  stage.characters[code].face = face;
                }
                break;
              }
              case 'charaFadein': {
                const code = args[1];
                if (code && stage.characters[code]) {
                  stage.characters[code].visible = true;
                  if (args[3] !== undefined) {
                    const pos = parsePosition(args[3]);
                    stage.characters[code].x = pos.x;
                    stage.characters[code].y = pos.y;
                  }
                }
                break;
              }
              case 'charaPut': {
                const code = args[1];
                if (code && stage.characters[code]) {
                  const pos = parsePosition(args[2]);
                  stage.characters[code].x = pos.x;
                  stage.characters[code].y = pos.y;
                }
                break;
              }
              case 'charaMove':
              case 'charaMoveEase': {
                const code = args[1];
                if (code && stage.characters[code]) {
                  const pos = parsePosition(args[2]);
                  stage.characters[code].x = pos.x;
                  stage.characters[code].y = pos.y;
                }
                break;
              }
              case 'charaScale': {
                const code = args[1];
                const scVal = parseFloat(args[2]);
                if (code && stage.characters[code] && Number.isFinite(scVal)) {
                  stage.characters[code].scale = scVal;
                }
                break;
              }
              case 'charaDepth': {
                const code = args[1];
                const dVal = parseInt(args[2], 10);
                if (code && stage.characters[code] && Number.isFinite(dVal)) {
                  stage.characters[code].depth = dVal;
                }
                break;
              }
              case 'charaFadeout': {
                const code = args[1];
                if (code && stage.characters[code]) {
                  stage.characters[code].visible = false;
                }
                break;
              }
              case 'charaClear': {
                for (const c of Object.values(stage.characters)) {
                  c.visible = false;
                }
                break;
              }
              case 'fadeout':
              case 'maskout':
              case 'wipeout': {
                stage.fadeColor = args[1] === 'white' ? '#ffffff' : '#000000';
                stage.fadeOpacity = 1;
                break;
              }
              case 'fadein':
              case 'maskin':
              case 'wipein': {
                stage.fadeColor = null;
                stage.fadeOpacity = 0;
                break;
              }
              case 'messageOff': {
                stage.messageVisible = false;
                break;
              }
              case 'messageOn': {
                stage.messageVisible = true;
                break;
              }
              default:
                break;
            }
          }
          continue;
        }
      }

      // Dialogue line
      if (inChoices) flushChoices();
      if (dialogueBuffer.length === 0) {
        dialogueStartLine = idx + 1;
      }
      dialogueBuffer.push(trimmed);
      if (trimmed.endsWith('[k]') || trimmed.endsWith('[q]')) {
        flushDialogue();
      }
    }

    flushDialogue();
    flushChoices();
  });

  return steps;
}

export interface ChapterMediaAssets {
  backgrounds: string[];
  figures: string[];
  bgms: string[];
}

/**
 * Scan raw FGO script texts in a chapter to extract all unique media URLs
 * (backgrounds, character sprites, BGM) for the Offline Media Manager.
 */
export function extractMediaAssetsFromScripts(
  scripts: Array<{ region: string; text: string }>
): ChapterMediaAssets {
  const bgs = new Set<string>();
  const figs = new Set<string>();
  const bgms = new Set<string>();

  for (const sc of scripts) {
    const region = sc.region || 'NA';
    const lines = sc.text.split(/\r?\n/);
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed.startsWith('[')) continue;
      const cmds = trimmed.match(/\[[^\]]+\]/g) || [];
      for (const cmdStr of cmds) {
        const args = tokenizeCommand(cmdStr.slice(1, -1).trim());
        const cmd = args[0];
        if (cmd === 'scene' && args[1]) {
          bgs.add(getBackgroundUrl(args[1], region));
        } else if (
          (cmd === 'charaSet' || cmd === 'masterSet' || cmd === 'charaChange' || cmd === 'charaCrossFade') &&
          args[2]
        ) {
          const fid = parseInt(args[2], 10);
          if (Number.isFinite(fid)) {
            figs.add(getFigureMergedUrl(fid, region));
          }
        } else if (cmd === 'bgm' && args[1]) {
          bgms.add(getBgmUrl(args[1], region));
        }
      }
    }
  }

  return {
    backgrounds: Array.from(bgs),
    figures: Array.from(figs),
    bgms: Array.from(bgms),
  };
}
