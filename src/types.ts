export type StoryCategory = 'main' | 'events' | 'interludes';

export interface ArcMeta {
  id: string;
  name: string;
  description: string;
}

export interface SectionMeta {
  index: number;
  questId: number | null;
  name: string;
  spotName: string;
  durationSeconds: number;
  scripts: string[];
}

export interface ChapterMeta {
  id: string;
  category: StoryCategory;
  arcId: string;
  order?: number;
  year?: number;
  servantId?: number;
  className?: string;
  rarity?: number;
  name: string;
  longName: string;
  label: string;
  bannerUrl: string;
  chunk: string;
  sections: SectionMeta[];
}

export interface StoryCatalog {
  generatedAt: string;
  arcs: ArcMeta[];
  chapters: ChapterMeta[];
}

export interface FigureMeta {
  offsetX?: number;
  offsetY?: number;
  faceX?: number;
  faceY?: number;
  faceSize?: number;
  faceSizeRect?: [number, number];
}

export interface RawScriptEntry {
  r: 'NA' | 'JP' | string;
  t: string;
}

export interface StageCharacter {
  code: string;
  figureId: number;
  figureUrl: string;
  fallbackUrl: string;
  name: string;
  face: number;
  visible: boolean;
  x: number;
  y: number;
  scale: number;
  depth: number;
}

export interface StageSnapshot {
  backgroundId: string | null;
  backgroundUrl: string | null;
  bgmFile: string | null;
  bgmUrl: string | null;
  fadeColor: string | null;
  fadeOpacity: number;
  activeSpeakerCode: string | null;
  characters: Record<string, StageCharacter>;
  messageVisible: boolean;
}

export interface TextSpan {
  text: string;
  color?: string;
  ruby?: string;
  isBreak?: boolean;
}

export interface ChoiceOption {
  index: number;
  label: string;
  spans: TextSpan[];
}

export type ReaderStepKind = 'dialogue' | 'choice' | 'scene_break';

export interface ReaderStep {
  id: number;
  scriptId: string;
  scriptIndex: number;
  lineNumber: number;
  kind: ReaderStepKind;
  speaker: string;
  speakerSpans: TextSpan[];
  textRaw: string;
  textSpans: TextSpan[];
  choices?: ChoiceOption[];
  stage: StageSnapshot;
}

export interface ChapterProgress {
  read: number[];
  last?: number;
  checkpoint?: {
    section: number;
    scriptId: string;
    stepIndex: number;
    totalSteps?: number;
  };
  updatedAt: number;
}

export interface ProgressStore {
  fgo: Record<string, ChapterProgress>;
}

export interface LastScene {
  chapterId: string;
  chapterName: string;
  chapterLabel: string;
  sectionIndex: number;
  sectionName: string;
  scriptId: string;
  stepIndex: number;
  totalSteps: number;
  thumbnailUrl?: string;
  savedAt: number;
}

export interface BookmarkItem {
  id: string;
  chapterId: string;
  chapterName: string;
  sectionIndex: number;
  sectionName: string;
  scriptId: string;
  stepIndex: number;
  speaker: string;
  excerpt: string;
  createdAt: number;
}

export type TextSpeed = 'slow' | 'normal' | 'fast' | 'instant';
export type MediaMode = 'cached-only' | 'online-fallback' | 'text-only';

export interface HomeCharacter {
  id: string;
  name: string;
  figureId: number;
  servantId?: number;
  faceUrl?: string;
  region?: 'NA' | 'JP';
}

export interface ReaderSettings {
  textScale: number; // 0.75 .. 1.5
  boxOpacity: number; // 0.4 .. 0.92
  speed: TextSpeed;
  masterName: string;
  masterGender: 'male' | 'female';
  bgmVolume: number; // 0 .. 1
  muted: boolean;
  mediaMode: MediaMode;
  autoPlaySeconds: number;
  homeCharacter: HomeCharacter;
  homeBackgroundId: string;
}
