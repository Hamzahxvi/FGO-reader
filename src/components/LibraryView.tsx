import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronRight,
  Download,
  HardDrive,
  Play,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  ChapterMeta,
  FigureMeta,
  HomeCharacter,
  LastScene,
  MediaMode,
  ProgressStore,
  StoryCatalog,
} from '../types';
import { getFigureFallbackUrl, getFigureMergedUrl } from '../lib/fgoParser';
import { isChapterCached } from '../lib/mediaCache';
import {
  TERMINAL_BACKGROUNDS,
  getCachedImageUrlSync,
  resolveAndPreloadImage,
} from '../lib/imageCache';
import { refreshLiquidGlass } from '../lib/refractionSync';
import { MediaManagerModal } from './MediaManagerModal';
import { CharacterPickerModal } from './CharacterPickerModal';
import { AppLogo } from './AppLogo';
import { StoryCover } from './StoryCover';
import { SpriteCanvas } from './SpriteCanvas';

type LibraryTab = 'main' | 'events' | 'interludes' | 'bookmarks';

const ARC_SHORT_LABELS: Record<string, string> = {
  arc1: 'Arc 1',
  arc15: 'Arc 1.5',
  arc2: 'Arc 2',
  arc25: 'Arc 2.5',
  arc3: 'Arc 3',
};

const CLASS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'saber', label: 'Saber' },
  { id: 'archer', label: 'Archer' },
  { id: 'lancer', label: 'Lancer' },
  { id: 'rider', label: 'Rider' },
  { id: 'caster', label: 'Caster' },
  { id: 'assassin', label: 'Assassin' },
  { id: 'berserker', label: 'Berserker' },
  { id: 'extra', label: 'Extra' },
] as const;

const STANDARD_CLASSES = new Set([
  'saber',
  'archer',
  'lancer',
  'rider',
  'caster',
  'assassin',
  'berserker',
]);

interface LibraryViewProps {
  catalog: StoryCatalog;
  figures: Record<string, FigureMeta>;
  progress: ProgressStore;
  lastScene: LastScene | null;
  bookmarks: BookmarkItem[];
  mediaMode: MediaMode;
  homeCharacter: HomeCharacter;
  homeBackgroundId: string;
  onChangeMediaMode: (mode: MediaMode) => void;
  onSelectHomeCharacter: (char: HomeCharacter) => void;
  onSelectHomeBackground: (bgId: string) => void;
  onOpenReader: (chapter: ChapterMeta, sectionIndex: number, stepIndex?: number) => void;
  onRemoveBookmark: (id: string) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  catalog,
  figures,
  progress,
  lastScene,
  bookmarks,
  mediaMode,
  homeCharacter,
  homeBackgroundId,
  onChangeMediaMode,
  onSelectHomeCharacter,
  onSelectHomeBackground,
  onOpenReader,
  onRemoveBookmark,
}) => {
  const [tab, setTab] = useState<LibraryTab>('main');
  const [selectedArcId, setSelectedArcId] = useState<string>('all');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeChapterModal, setActiveChapterModal] = useState<ChapterMeta | null>(null);
  const [showCharPicker, setShowCharPicker] = useState(false);
  const [mediaModalChapter, setMediaModalChapter] = useState<ChapterMeta | null | undefined>(
    undefined
  );

  // Refresh Liquid Glass refraction once on mount
  useEffect(() => {
    refreshLiquidGlass();
  }, []);

  const chapterById = useMemo(() => {
    const map = new Map<string, ChapterMeta>();
    for (const c of catalog.chapters) map.set(c.id, c);
    return map;
  }, [catalog]);

  const mainChapters = useMemo(
    () => catalog.chapters.filter((c) => c.category === 'main'),
    [catalog.chapters]
  );
  const eventChapters = useMemo(
    () => catalog.chapters.filter((c) => c.category === 'events'),
    [catalog.chapters]
  );
  const interludeServants = useMemo(
    () => catalog.chapters.filter((c) => c.category === 'interludes'),
    [catalog.chapters]
  );

  // Selected Servant for Interludes Master-Detail left stage
  const [selectedServantId, setSelectedServantId] = useState<string>(
    () => interludeServants[0]?.id ?? ''
  );

  const selectedServant = useMemo(() => {
    return (
      interludeServants.find((s) => s.id === selectedServantId) ?? interludeServants[0] ?? null
    );
  }, [interludeServants, selectedServantId]);

  // Terminal scenic background resolution
  const activeBgOption =
    TERMINAL_BACKGROUNDS.find((b) => b.id === homeBackgroundId) ?? TERMINAL_BACKGROUNDS[0];
  const [terminalBgSrc, setTerminalBgSrc] = useState<string | null>(() =>
    getCachedImageUrlSync(activeBgOption.url)
  );

  useEffect(() => {
    let cancelled = false;
    const sync = getCachedImageUrlSync(activeBgOption.url);
    if (sync) {
      setTerminalBgSrc(sync);
      return;
    }
    resolveAndPreloadImage(activeBgOption.url).then((uri) => {
      if (!cancelled && uri) setTerminalBgSrc(uri);
    });
    return () => {
      cancelled = true;
    };
  }, [activeBgOption.url]);

  const qLower = query.trim().toLowerCase();

  const filteredMain = useMemo(() => {
    return mainChapters.filter((ch) => {
      if (selectedArcId !== 'all' && ch.arcId !== selectedArcId) return false;
      if (!qLower) return true;
      return (
        ch.name.toLowerCase().includes(qLower) ||
        ch.longName.toLowerCase().includes(qLower) ||
        ch.label.toLowerCase().includes(qLower)
      );
    });
  }, [mainChapters, selectedArcId, qLower]);

  const filteredEvents = useMemo(() => {
    if (!qLower) return eventChapters;
    return eventChapters.filter(
      (ch) =>
        ch.name.toLowerCase().includes(qLower) ||
        ch.label.toLowerCase().includes(qLower)
    );
  }, [eventChapters, qLower]);

  const filteredInterludes = useMemo(() => {
    return interludeServants.filter((svt) => {
      const cls = (svt.className ?? '').toLowerCase();
      if (selectedClass !== 'all') {
        if (selectedClass === 'extra') {
          if (STANDARD_CLASSES.has(cls)) return false;
        } else if (cls !== selectedClass) {
          return false;
        }
      }
      if (!qLower) return true;
      return svt.name.toLowerCase().includes(qLower);
    });
  }, [interludeServants, selectedClass, qLower]);

  const lastChapter = lastScene ? chapterById.get(lastScene.chapterId) : null;

  // Determine which character is shown on the Left Stage
  const stageCharacter = useMemo(() => {
    if (tab === 'interludes' && selectedServant?.servantId) {
      const figId = selectedServant.servantId * 10;
      return {
        figureId: figId,
        name: selectedServant.name,
        src: getFigureMergedUrl(figId, 'JP'),
        fallbackSrc: `https://static.atlasacademy.io/JP/CharaGraph/${selectedServant.servantId}/${selectedServant.servantId}a@1.png`,
      };
    }
    const region = homeCharacter.region ?? 'NA';
    return {
      figureId: homeCharacter.figureId,
      name: homeCharacter.name,
      src: getFigureMergedUrl(homeCharacter.figureId, region),
      fallbackSrc: homeCharacter.servantId
        ? `https://static.atlasacademy.io/JP/CharaGraph/${homeCharacter.servantId}/${homeCharacter.servantId}a@1.png`
        : getFigureFallbackUrl(homeCharacter.figureId, region),
    };
  }, [tab, selectedServant, homeCharacter]);

  const renderBannerCard = (ch: ChapterMeta) => {
    const chProg = progress.fgo[ch.id];
    const readCount = chProg?.read.length ?? 0;
    const total = ch.sections.length;
    const pct = total ? Math.round((readCount / total) * 100) : 0;
    const isCompleted = total > 0 && readCount >= total;
    const isInProgress = !isCompleted && (readCount > 0 || Boolean(chProg?.checkpoint));

    return (
      <button
        key={ch.id}
        className="term-banner-card glass"
        onClick={() => setActiveChapterModal(ch)}
      >
        <div className="term-banner-media">
          <StoryCover
            bannerUrl={ch.bannerUrl}
            alt={ch.name}
            className="term-banner-img"
            fallbackSize={24}
          />
          <div className="term-banner-title-fallback">{ch.name}</div>
          <span
            className={`term-banner-badge ${
              isCompleted ? 'completed' : isInProgress ? 'in-progress' : ''
            }`}
          >
            {isCompleted ? 'Completed' : `${readCount}/${total}`}
          </span>
        </div>
        <div className="term-banner-progress">
          <div
            className={`term-banner-progress-fill ${isCompleted ? 'completed' : ''}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </button>
    );
  };

  return (
    <div className="term-root">
      {/* Full-Screen Scenic FGO Terminal Background */}
      <div className="term-bg-layer">
        {terminalBgSrc && <img src={terminalBgSrc} alt="" className="term-bg-img" />}
        <div className="term-bg-vignette" />
      </div>

      {/* Floating Liquid Glass Top Navigation Bar */}
      <div className="term-topbar-wrap">
        <header className="term-topbar glass glass-text" data-refract="0.75" data-refract-blur="12">
          <div className="term-brand">
            <AppLogo size={20} />
            <h1>FGO Reader</h1>
          </div>

          <nav className="term-nav-pills" role="tablist" aria-label="Story categories">
            {(
              [
                ['main', 'Main Story'],
                ['events', 'Events'],
                ['interludes', 'Interludes'],
                ['bookmarks', `Bookmarks (${bookmarks.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                className={`term-nav-pill ${tab === key ? 'active' : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="term-topbar-actions">
            {tab !== 'bookmarks' &&
              (searchOpen ? (
                <div className="glass-search-bar">
                  <Search size={13} color="rgba(255,255,255,0.55)" />
                  <input
                    autoFocus
                    type="search"
                    placeholder="Search..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <button
                    onClick={() => {
                      setQuery('');
                      setSearchOpen(false);
                    }}
                    aria-label="Close search"
                  >
                    <X size={13} color="rgba(255,255,255,0.75)" />
                  </button>
                </div>
              ) : (
                <button
                  className="glass-icon-btn"
                  onClick={() => setSearchOpen(true)}
                  aria-label="Search"
                >
                  <Search size={15} />
                </button>
              ))}

            <button
              className="glass-icon-btn"
              onClick={() => setMediaModalChapter(null)}
              aria-label="Offline cache"
            >
              <HardDrive size={15} />
            </button>
          </div>
        </header>
      </div>

      {/* Two-Side Authentic FGO Terminal Workspace */}
      <div className="term-workspace">
        {/* LEFT STAGE (~41%): Character Stage / Interlude Servant Showcase */}
        <section className="term-left-stage">
          <div className={`term-char-container ${tab === 'interludes' ? 'interlude-stage' : ''}`}>
            <SpriteCanvas
              key={`${stageCharacter.figureId}-${stageCharacter.src}`}
              src={stageCharacter.src}
              fallbackSrc={stageCharacter.fallbackSrc}
              alt={stageCharacter.name}
              face={0}
              meta={figures[String(stageCharacter.figureId)]}
              className="term-char-canvas"
            />
          </div>

          {tab === 'interludes' && selectedServant ? (
            /* Interlude Master-Detail Floating Glass Card */
            <div className="term-interlude-card glass glass-text" data-refract="0.7" data-refract-blur="14">
              <div className="term-interlude-header">
                <div style={{ minWidth: 0 }}>
                  <div className="term-interlude-name">{selectedServant.name}</div>
                  <div className="term-interlude-sub">{selectedServant.label}</div>
                </div>
                <span className="section-status-pill">
                  {progress.fgo[selectedServant.id]?.read.length ?? 0}/
                  {selectedServant.sections.length}
                </span>
              </div>

              <div className="term-interlude-list">
                {selectedServant.sections.map((sec, idx) => {
                  const isRead = progress.fgo[selectedServant.id]?.read.includes(idx);
                  return (
                    <button
                      key={`${sec.questId}-${idx}`}
                      className="term-interlude-row"
                      onClick={() => onOpenReader(selectedServant, idx, 0)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="term-interlude-sec-name">{sec.name}</div>
                        {sec.spotName && (
                          <div className="term-interlude-sec-sub">{sec.spotName}</div>
                        )}
                      </div>
                      <span className={`term-read-pill ${isRead ? 'done' : ''}`}>
                        {isRead ? <CheckCircle2 size={12} /> : <Play size={11} fill="currentColor" />}
                        {isRead ? 'Read' : 'Start'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Subtle Bottom-Left Switch Character Liquid Glass Pill */
            <button
              className="term-switch-char-btn glass-clear glass-dim"
              data-refract="0.75"
              data-refract-blur="8"
              onClick={() => setShowCharPicker(true)}
            >
              <Sparkles size={13} />
              <span>{homeCharacter.name}</span>
            </button>
          )}
        </section>

        {/* RIGHT PANEL (~59%): Persistent Mounted Views for Zero-Delay Tab Switching */}
        <section className="term-right-panel">
          {/* 1. MAIN STORY VIEW (stays mounted) */}
          <div className={`term-tab-pane ${tab === 'main' ? '' : 'pane-hidden'}`}>
            {lastScene && lastChapter && !qLower && (
              <button
                className="term-continue-strip glass glass-text"
                data-refract="0.7"
                data-refract-blur="12"
                onClick={() =>
                  onOpenReader(lastChapter, lastScene.sectionIndex, lastScene.stepIndex)
                }
              >
                <div style={{ minWidth: 0 }}>
                  <div className="term-continue-kicker">Continue reading</div>
                  <div className="term-continue-title">
                    {lastScene.chapterName} · {lastScene.sectionName}
                  </div>
                  <div className="term-continue-meta">
                    Line {lastScene.stepIndex + 1}
                    {lastScene.totalSteps > 0 ? ` / ${lastScene.totalSteps}` : ''}
                  </div>
                </div>
                <span className="term-resume-btn">
                  <Play size={13} fill="currentColor" />
                  Resume
                </span>
              </button>
            )}

            <div className="term-filter-row">
              <button
                className={`term-filter-pill glass-clear glass-dim ${
                  selectedArcId === 'all' ? 'active' : ''
                }`}
                onClick={() => setSelectedArcId('all')}
              >
                All
              </button>
              {catalog.arcs.map((arc) => (
                <button
                  key={arc.id}
                  className={`term-filter-pill glass-clear glass-dim ${
                    selectedArcId === arc.id ? 'active' : ''
                  }`}
                  onClick={() => setSelectedArcId(arc.id)}
                >
                  {ARC_SHORT_LABELS[arc.id] ?? arc.name}
                </button>
              ))}
            </div>

            <div className="term-banner-stack">
              {filteredMain.map(renderBannerCard)}
              {filteredMain.length === 0 && (
                <div className="term-empty">No matching main story chapters.</div>
              )}
            </div>
          </div>

          {/* 2. EVENTS VIEW (stays mounted) */}
          <div className={`term-tab-pane ${tab === 'events' ? '' : 'pane-hidden'}`}>
            <div className="term-banner-stack">
              {filteredEvents.map(renderBannerCard)}
              {filteredEvents.length === 0 && (
                <div className="term-empty">No matching events found.</div>
              )}
            </div>
          </div>

          {/* 3. INTERLUDES VIEW (stays mounted) */}
          <div className={`term-tab-pane ${tab === 'interludes' ? '' : 'pane-hidden'}`}>
            <div className="term-filter-row">
              {CLASS_FILTERS.map((cls) => (
                <button
                  key={cls.id}
                  className={`term-filter-pill glass-clear glass-dim ${
                    selectedClass === cls.id ? 'active' : ''
                  }`}
                  onClick={() => setSelectedClass(cls.id)}
                >
                  {cls.label}
                </button>
              ))}
            </div>

            <div className="term-servant-grid-scroll">
              <div className="term-servant-grid">
                {filteredInterludes.map((svt) => {
                  const isSelected = selectedServant?.id === svt.id;
                  const readCnt = progress.fgo[svt.id]?.read.length ?? 0;
                  const done = svt.sections.length > 0 && readCnt >= svt.sections.length;
                  return (
                    <button
                      key={svt.id}
                      className={`term-servant-tile ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedServantId(svt.id)}
                      title={svt.name}
                    >
                      <div className="servant-square-box">
                        <StoryCover
                          bannerUrl={svt.bannerUrl}
                          alt={svt.name}
                          className="servant-face-img"
                          fallbackSize={22}
                        />
                        {done && (
                          <span className="servant-done-dot" aria-label="Completed">
                            <CheckCircle2 size={11} />
                          </span>
                        )}
                        <span className="servant-tile-label">{svt.name}</span>
                      </div>
                    </button>
                  );
                })}
                {filteredInterludes.length === 0 && (
                  <div className="term-empty" style={{ gridColumn: '1 / -1' }}>
                    No matching Servants found.
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4. BOOKMARKS VIEW (stays mounted) */}
          <div className={`term-tab-pane ${tab === 'bookmarks' ? '' : 'pane-hidden'}`}>
            {bookmarks.length === 0 ? (
              <div className="term-empty glass glass-text" style={{ borderRadius: 16 }}>
                <Bookmark size={24} style={{ opacity: 0.5, marginBottom: 6 }} />
                <div>No bookmarks yet. Tap the bookmark icon while reading any line.</div>
              </div>
            ) : (
              <div className="term-bookmark-list glass glass-text">
                {bookmarks.map((bm) => (
                  <div key={bm.id} className="term-bookmark-row">
                    <button
                      style={{ flex: 1, textAlign: 'left', minWidth: 0 }}
                      onClick={() => {
                        const ch = chapterById.get(bm.chapterId);
                        if (ch) onOpenReader(ch, bm.sectionIndex, bm.stepIndex);
                      }}
                    >
                      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>
                        {bm.chapterName} · {bm.sectionName} · Line {bm.stepIndex + 1}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', marginTop: 2 }}>
                        {bm.speaker}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'rgba(255,255,255,0.72)',
                          marginTop: 2,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {bm.excerpt}
                      </div>
                    </button>
                    <button
                      className="glass-icon-btn"
                      onClick={() => onRemoveBookmark(bm.id)}
                      aria-label="Remove bookmark"
                    >
                      <Trash2 size={14} color="#ff453a" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Liquid Glass Chapter Section Selector Modal */}
      {activeChapterModal && (
        <div className="modal-backdrop" onClick={() => setActiveChapterModal(null)}>
          <div
            className="modal-card glass glass-text"
            style={{ maxWidth: 580 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ minWidth: 0 }}>
                <h3>{activeChapterModal.name}</h3>
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)', marginTop: 2 }}>
                  {progress.fgo[activeChapterModal.id]?.read.length ?? 0}/
                  {activeChapterModal.sections.length} sections completed
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  className={`glass-pill-sm ${
                    isChapterCached(activeChapterModal.id) ? 'active' : ''
                  }`}
                  onClick={() => {
                    const ch = activeChapterModal;
                    setActiveChapterModal(null);
                    setMediaModalChapter(ch);
                  }}
                >
                  <Download size={12} />
                  {isChapterCached(activeChapterModal.id) ? 'Cached' : 'Offline media'}
                </button>
                <button
                  className="glass-icon-btn"
                  onClick={() => setActiveChapterModal(null)}
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {progress.fgo[activeChapterModal.id]?.checkpoint && (
              <div className="modal-sticky-top">
                <button
                  className="term-continue-strip glass"
                  onClick={() => {
                    const cp = progress.fgo[activeChapterModal.id]!.checkpoint!;
                    const ch = activeChapterModal;
                    setActiveChapterModal(null);
                    onOpenReader(ch, cp.section, cp.stepIndex);
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="term-continue-kicker">Resume chapter</div>
                    <div className="term-continue-title">
                      {activeChapterModal.sections[
                        progress.fgo[activeChapterModal.id]!.checkpoint!.section
                      ]?.name ?? 'Section'}
                    </div>
                    <div className="term-continue-meta">
                      Line {progress.fgo[activeChapterModal.id]!.checkpoint!.stepIndex + 1}
                    </div>
                  </div>
                  <span className="term-resume-btn">
                    <Play size={13} fill="currentColor" />
                    Resume
                  </span>
                </button>
              </div>
            )}

            <div className="modal-body">
              <div className="modal-group">
                {activeChapterModal.sections.map((sec, idx) => {
                  const chProg = progress.fgo[activeChapterModal.id];
                  const isRead = chProg?.read.includes(idx);
                  const isInProg =
                    !isRead && chProg?.checkpoint?.section === idx && chProg.checkpoint.stepIndex > 0;
                  return (
                    <button
                      key={`${sec.questId}-${idx}`}
                      className="backlog-row"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}
                      onClick={() => {
                        const ch = activeChapterModal;
                        setActiveChapterModal(null);
                        onOpenReader(ch, idx, isInProg ? chProg!.checkpoint!.stepIndex : 0);
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 500, color: '#fff' }}>
                          {idx + 1}. {sec.name}
                        </div>
                        {sec.spotName && (
                          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 2 }}>
                            {sec.spotName}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        {isRead ? (
                          <span className="section-status-pill completed">Completed</span>
                        ) : isInProg ? (
                          <span className="section-status-pill in-progress">
                            Line {chProg!.checkpoint!.stepIndex + 1}
                          </span>
                        ) : null}
                        <ChevronRight size={15} color="rgba(255,255,255,0.45)" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {showCharPicker && (
        <CharacterPickerModal
          servants={interludeServants}
          selectedCharacter={homeCharacter}
          selectedBackgroundId={homeBackgroundId}
          onSelectCharacter={onSelectHomeCharacter}
          onSelectBackground={onSelectHomeBackground}
          onClose={() => setShowCharPicker(false)}
        />
      )}

      {mediaModalChapter !== undefined && (
        <MediaManagerModal
          chapter={mediaModalChapter}
          mediaMode={mediaMode}
          onChangeMediaMode={onChangeMediaMode}
          onClose={() => setMediaModalChapter(undefined)}
        />
      )}
    </div>
  );
};
