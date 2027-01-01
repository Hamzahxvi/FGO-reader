import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  ChevronRight,
  Download,
  HardDrive,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  ChapterMeta,
  LastScene,
  MediaMode,
  ProgressStore,
  StoryCatalog,
} from '../types';
import { isChapterCached } from '../lib/mediaCache';
import { MediaManagerModal } from './MediaManagerModal';
import { AppLogo } from './AppLogo';
import { StoryCover } from './StoryCover';

type LibraryTab = 'main' | 'events' | 'interludes' | 'bookmarks';

interface LibraryViewProps {
  catalog: StoryCatalog;
  progress: ProgressStore;
  lastScene: LastScene | null;
  bookmarks: BookmarkItem[];
  mediaMode: MediaMode;
  onChangeMediaMode: (mode: MediaMode) => void;
  onOpenReader: (chapter: ChapterMeta, sectionIndex: number, stepIndex?: number) => void;
  onRemoveBookmark: (id: string) => void;
}

const ARC_SHORT_LABELS: Record<string, string> = {
  arc1: 'Arc 1',
  arc15: 'Arc 1.5',
  arc2: 'Arc 2',
  arc25: 'Arc 2.5',
  arc3: 'Arc 3',
};

export const LibraryView: React.FC<LibraryViewProps> = ({
  catalog,
  progress,
  lastScene,
  bookmarks,
  mediaMode,
  onChangeMediaMode,
  onOpenReader,
  onRemoveBookmark,
}) => {
  const [tab, setTab] = useState<LibraryTab>('main');
  const [selectedArcId, setSelectedArcId] = useState<string>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<ChapterMeta | null>(null);
  const [mediaModalChapter, setMediaModalChapter] = useState<ChapterMeta | null | undefined>(
    undefined
  );

  const chapterById = useMemo(() => {
    const map = new Map<string, ChapterMeta>();
    for (const c of catalog.chapters) map.set(c.id, c);
    return map;
  }, [catalog]);

  const filteredChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.chapters.filter((ch) => {
      if (tab !== 'bookmarks' && ch.category !== tab) return false;
      if (tab === 'main' && selectedArcId !== 'all' && ch.arcId !== selectedArcId) return false;
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.longName.toLowerCase().includes(q) ||
        ch.label.toLowerCase().includes(q)
      );
    });
  }, [catalog.chapters, tab, selectedArcId, query]);

  // Chapter Sections View
  if (selectedChapter) {
    const chProg = progress.fgo[selectedChapter.id];
    const readSet = new Set(chProg?.read ?? []);
    const total = selectedChapter.sections.length;
    const pct = total ? Math.round((readSet.size / total) * 100) : 0;
    const cached = isChapterCached(selectedChapter.id);

    return (
      <div className="app-shell">
        <header className="lib-topbar">
          <div className="lib-brand">
            <button
              className="lib-icon-btn"
              onClick={() => setSelectedChapter(null)}
              aria-label="Back to library"
            >
              <ArrowLeft size={16} />
            </button>
            <h1>{selectedChapter.name}</h1>
          </div>

          <div className="lib-actions">
            <span className="status-tag">
              {readSet.size}/{total} completed ({pct}%)
            </span>
            <button
              className={`lib-icon-btn ${cached ? 'active' : ''}`}
              onClick={() => setMediaModalChapter(selectedChapter)}
            >
              <Download size={14} />
              {cached ? 'Cached' : 'Offline media'}
            </button>
          </div>
        </header>

        <main className="lib-scroll">
          <div className="lib-container">
            {chProg?.checkpoint && (
              <button
                className="continue-banner"
                onClick={() =>
                  onOpenReader(
                    selectedChapter,
                    chProg.checkpoint!.section,
                    chProg.checkpoint!.stepIndex
                  )
                }
              >
                <StoryCover
                  bannerUrl={selectedChapter.bannerUrl}
                  alt={selectedChapter.name}
                  className="continue-banner-bg"
                />
                <div className="continue-banner-scrim" />
                <div className="continue-banner-content">
                  <div className="continue-kicker">Resume chapter</div>
                  <div className="continue-title">
                    {selectedChapter.sections[chProg.checkpoint.section]?.name ?? 'Section'}
                  </div>
                  <div className="continue-meta">
                    Line {chProg.checkpoint.stepIndex + 1}
                    {chProg.checkpoint.totalSteps ? ` / ${chProg.checkpoint.totalSteps}` : ''}
                  </div>
                </div>
                <span className="resume-pill">
                  <Play size={14} fill="currentColor" />
                  Resume
                </span>
              </button>
            )}

            <div className="inset-list">
              {selectedChapter.sections.map((sec, idx) => {
                const isRead = readSet.has(idx);
                const isInProgress =
                  !isRead &&
                  chProg?.checkpoint?.section === idx &&
                  chProg.checkpoint.stepIndex > 0;

                return (
                  <button
                    key={`${sec.questId}-${idx}`}
                    className="inset-row"
                    onClick={() =>
                      onOpenReader(
                        selectedChapter,
                        idx,
                        isInProgress ? chProg!.checkpoint!.stepIndex : 0
                      )
                    }
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--ink-primary)' }}>
                        {idx + 1}. {sec.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                        {sec.spotName ? `${sec.spotName} · ` : ''}
                        {sec.scripts.length} script{sec.scripts.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                      {isRead ? (
                        <span className="status-tag completed">
                          <CheckCircle2 size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                          Completed
                        </span>
                      ) : isInProgress ? (
                        <span className="status-tag in-progress">
                          Line {chProg!.checkpoint!.stepIndex + 1}
                        </span>
                      ) : null}
                      <ChevronRight size={15} color="var(--ink-muted)" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </main>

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
  }

  const lastChapter = lastScene ? chapterById.get(lastScene.chapterId) : null;

  // Main Decluttered Monochrome Library
  return (
    <div className="app-shell">
      <header className="lib-topbar">
        <div className="lib-brand">
          <AppLogo size={22} />
          <h1>FGO Reader</h1>
        </div>

        <nav className="lib-tabs" role="tablist" aria-label="Story categories">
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
              className={`lib-tab-btn ${tab === key ? 'active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="lib-actions">
          {tab !== 'bookmarks' &&
            (searchOpen ? (
              <div className="lib-inline-search">
                <Search size={14} color="var(--ink-muted)" />
                <input
                  autoFocus
                  type="search"
                  placeholder="Search stories..."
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
                  <X size={14} color="var(--ink-secondary)" />
                </button>
              </div>
            ) : (
              <button
                className="lib-icon-btn"
                onClick={() => setSearchOpen(true)}
                aria-label="Search stories"
              >
                <Search size={15} />
              </button>
            ))}

          <button
            className="lib-icon-btn"
            onClick={() => setMediaModalChapter(null)}
            aria-label="Offline cache"
          >
            <HardDrive size={15} />
          </button>
        </div>
      </header>

      <main className="lib-scroll">
        <div className="lib-container">
          {/* Prominent Continue Reading Banner */}
          {lastScene && lastChapter && tab !== 'bookmarks' && !query && (
            <button
              className="continue-banner"
              onClick={() =>
                onOpenReader(lastChapter, lastScene.sectionIndex, lastScene.stepIndex)
              }
            >
              <StoryCover
                bannerUrl={lastScene.thumbnailUrl || lastChapter.bannerUrl}
                alt={lastScene.chapterName}
                className="continue-banner-bg"
              />
              <div className="continue-banner-scrim" />
              <div className="continue-banner-content">
                <div className="continue-kicker">Continue reading</div>
                <div className="continue-title">{lastScene.chapterName}</div>
                <div className="continue-meta">
                  {lastScene.sectionName} · Line {lastScene.stepIndex + 1}
                  {lastScene.totalSteps > 0 ? ` / ${lastScene.totalSteps}` : ''}
                </div>
              </div>
              <span className="resume-pill">
                <Play size={14} fill="currentColor" />
                Resume
              </span>
            </button>
          )}

          {/* Single Clean Horizontal Arc Filter Row */}
          {tab === 'main' && (
            <div className="arc-pills-row">
              <button
                className={`arc-pill ${selectedArcId === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedArcId('all')}
              >
                All
              </button>
              {catalog.arcs.map((arc) => (
                <button
                  key={arc.id}
                  className={`arc-pill ${selectedArcId === arc.id ? 'active' : ''}`}
                  onClick={() => setSelectedArcId(arc.id)}
                >
                  {ARC_SHORT_LABELS[arc.id] ?? arc.name}
                </button>
              ))}
            </div>
          )}

          {/* Spacious 3-Column Story Cover Card Grid */}
          {tab !== 'bookmarks' ? (
            filteredChapters.length > 0 ? (
              <div className="story-grid">
                {filteredChapters.map((ch) => {
                  const chProg = progress.fgo[ch.id];
                  const readCount = chProg?.read.length ?? 0;
                  const total = ch.sections.length;
                  const pct = total ? Math.round((readCount / total) * 100) : 0;
                  const isCompleted = total > 0 && readCount >= total;
                  const isInProgress = !isCompleted && (readCount > 0 || Boolean(chProg?.checkpoint));

                  return (
                    <button
                      key={ch.id}
                      className="story-card"
                      onClick={() => setSelectedChapter(ch)}
                    >
                      <div className="story-cover-wrap">
                        <StoryCover
                          bannerUrl={ch.bannerUrl}
                          alt={ch.name}
                          className="story-cover-img"
                        />
                        <div className="story-cover-gradient" />
                        <div className="story-cover-overlay">
                          <div className="story-card-title">{ch.name}</div>
                        </div>
                      </div>

                      <div className="progress-track">
                        <div
                          className={`progress-fill ${isCompleted ? 'completed' : ''}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="story-card-meta">
                        <span className="story-card-sub">
                          {ch.label || `${total} section${total === 1 ? '' : 's'}`}
                        </span>
                        {isCompleted ? (
                          <span className="status-tag completed">Completed</span>
                        ) : isInProgress ? (
                          <span className="status-tag in-progress">
                            In Progress · {readCount}/{total}
                          </span>
                        ) : (
                          <span className="status-tag">{total} sec</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--ink-secondary)', padding: 48 }}>
                No matching stories found.
              </div>
            )
          ) : bookmarks.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--ink-secondary)', padding: 56 }}>
              <Bookmark size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
              <div>No bookmarks yet. Tap the bookmark icon while reading any line.</div>
            </div>
          ) : (
            <div className="inset-list">
              {bookmarks.map((bm) => (
                <div key={bm.id} className="inset-row">
                  <button
                    style={{ flex: 1, textAlign: 'left', minWidth: 0 }}
                    onClick={() => {
                      const ch = chapterById.get(bm.chapterId);
                      if (ch) onOpenReader(ch, bm.sectionIndex, bm.stepIndex);
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink-secondary)' }}>
                      {bm.chapterName} · {bm.sectionName} · Line {bm.stepIndex + 1}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)', marginTop: 3 }}>
                      {bm.speaker}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--ink-secondary)',
                        marginTop: 2,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {bm.excerpt}
                    </div>
                  </button>
                  <button
                    className="lib-icon-btn"
                    onClick={() => onRemoveBookmark(bm.id)}
                    aria-label="Remove bookmark"
                  >
                    <Trash2 size={14} color="var(--danger-red)" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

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
