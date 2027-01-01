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

  const mainArcCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ch of catalog.chapters) {
      if (ch.category === 'main') {
        counts[ch.arcId] = (counts[ch.arcId] ?? 0) + 1;
      }
    }
    return counts;
  }, [catalog.chapters]);

  // Landscape Chapter Section View (Two-Column: Left Chapter Summary, Right Inset Section List)
  if (selectedChapter) {
    const chProg = progress.fgo[selectedChapter.id];
    const readSet = new Set(chProg?.read ?? []);
    const total = selectedChapter.sections.length;
    const pct = total ? Math.round((readSet.size / total) * 100) : 0;
    const cached = isChapterCached(selectedChapter.id);

    return (
      <div className="app-shell">
        <div className="lib-header-wrap">
          <div className="lib-header glass glass-text" data-refract="0.8">
            <div className="lib-brand">
              <button
                className="icon-btn"
                onClick={() => setSelectedChapter(null)}
                aria-label="Back to library"
              >
                <ArrowLeft size={18} />
              </button>
              <h1>{selectedChapter.name}</h1>
              <span className="lib-brand-sub tnum">
                {readSet.size} of {total} sections read
              </span>
            </div>

            <div className="lib-header-right">
              <button
                className={`glass-chip-btn ${cached ? 'tinted' : ''}`}
                onClick={() => setMediaModalChapter(selectedChapter)}
              >
                <Download size={14} />
                {cached ? 'Media cached' : 'Offline media'}
              </button>
            </div>
          </div>
        </div>

        <div className="lib-body">
          {/* Left summary pane */}
          <aside className="lib-sidebar">
            <div className="content-card" style={{ cursor: 'default' }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--label)' }}>
                {selectedChapter.longName}
              </div>
              {selectedChapter.label && (
                <div style={{ fontSize: 13, color: 'var(--label-2)', marginTop: 4 }}>
                  {selectedChapter.label}
                </div>
              )}
              <div style={{ marginTop: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'var(--label-2)',
                    marginBottom: 6,
                  }}
                >
                  <span>Progress</span>
                  <span className="tnum">{pct}%</span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            </div>

            {chProg?.checkpoint ? (
              <button
                className="continue-card"
                onClick={() =>
                  onOpenReader(
                    selectedChapter,
                    chProg.checkpoint!.section,
                    chProg.checkpoint!.stepIndex
                  )
                }
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--tint)' }}>
                    Resume reading
                  </div>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 600,
                      color: 'var(--label)',
                      marginTop: 2,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {selectedChapter.sections[chProg.checkpoint.section]?.name ?? 'Section'}
                  </div>
                  <div className="tnum" style={{ fontSize: 12, color: 'var(--label-2)', marginTop: 2 }}>
                    Line {chProg.checkpoint.stepIndex + 1}
                  </div>
                </div>
                <span className="play-badge">
                  <Play size={16} fill="currentColor" />
                </span>
              </button>
            ) : (
              <button
                className="primary-btn"
                style={{ width: '100%' }}
                onClick={() => onOpenReader(selectedChapter, 0, 0)}
              >
                <Play size={15} fill="currentColor" />
                Start reading
              </button>
            )}
          </aside>

          {/* Right inset grouped section list */}
          <main className="lib-main">
            <div className="inset-list">
              {selectedChapter.sections.map((sec, idx) => {
                const isRead = readSet.has(idx);
                return (
                  <button
                    key={`${sec.questId}-${idx}`}
                    className="inset-row"
                    onClick={() => onOpenReader(selectedChapter, idx, 0)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--label)' }}>
                        {idx + 1}. {sec.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--label-2)', marginTop: 2 }}>
                        {sec.spotName ? `${sec.spotName} · ` : ''}
                        {sec.scripts.length} script{sec.scripts.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      {isRead && <CheckCircle2 size={16} color="var(--sys-green)" />}
                      <ChevronRight size={16} color="var(--label-3)" />
                    </div>
                  </button>
                );
              })}
            </div>
          </main>
        </div>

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

  // Landscape-First Home / Library Screen
  return (
    <div className="app-shell">
      {/* Floating Liquid Glass Header Bar */}
      <div className="lib-header-wrap">
        <header className="lib-header glass glass-text" data-refract="0.8">
          <div className="lib-brand">
            <span className="lib-brand-mark" />
            <h1>FGO Reader</h1>
          </div>

          <div className="segmented" role="tablist" aria-label="Story categories">
            {(
              [
                ['main', 'Main story'],
                ['events', 'Events'],
                ['interludes', 'Interludes'],
                ['bookmarks', `Bookmarks (${bookmarks.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="lib-header-right">
            {tab !== 'bookmarks' && (
              <div className="lib-search">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="Search stories"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            )}
            <button
              className="glass-chip-btn"
              onClick={() => setMediaModalChapter(null)}
              aria-label="Offline cache"
            >
              <HardDrive size={14} />
              Cache
            </button>
          </div>
        </header>
      </div>

      {/* Widescreen Two-Column Body */}
      <div className="lib-body">
        {/* Left Sidebar Pane: Continue Reading + Arc Filters */}
        <aside className="lib-sidebar">
          {lastScene ? (
            <button
              className="continue-card"
              onClick={() => {
                const ch = chapterById.get(lastScene.chapterId);
                if (ch) onOpenReader(ch, lastScene.sectionIndex, lastScene.stepIndex);
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--tint)' }}>
                  Continue reading
                </div>
                <div
                  style={{
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'var(--label)',
                    marginTop: 3,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {lastScene.chapterName}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--label-2)',
                    marginTop: 2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {lastScene.sectionName} · Line {lastScene.stepIndex + 1}
                </div>
              </div>
              <span className="play-badge">
                <Play size={16} fill="currentColor" />
              </span>
            </button>
          ) : (
            <div className="content-card" style={{ cursor: 'default' }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--label)' }}>
                Offline library ready
              </div>
              <div style={{ fontSize: 12, color: 'var(--label-2)', marginTop: 4, lineHeight: 1.45 }}>
                {catalog.chapters.length} stories bundled offline. Select any chapter to start reading.
              </div>
            </div>
          )}

          {tab === 'main' && (
            <div className="arc-nav-group">
              <div className="section-title" style={{ paddingTop: 6 }}>
                Story arcs
              </div>
              <button
                className={`arc-nav-btn ${selectedArcId === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedArcId('all')}
              >
                <span>All main chapters</span>
                <span className="arc-nav-count">
                  {Object.values(mainArcCounts).reduce((a, b) => a + b, 0)}
                </span>
              </button>
              {catalog.arcs.map((arc) => (
                <button
                  key={arc.id}
                  className={`arc-nav-btn ${selectedArcId === arc.id ? 'active' : ''}`}
                  onClick={() => setSelectedArcId(arc.id)}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {arc.name}
                  </span>
                  <span className="arc-nav-count">{mainArcCounts[arc.id] ?? 0}</span>
                </button>
              ))}
            </div>
          )}

          {tab !== 'main' && (
            <div className="content-card" style={{ cursor: 'default' }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--label)' }}>
                {tab === 'events'
                  ? 'Events archive'
                  : tab === 'interludes'
                  ? 'Servant interludes'
                  : 'Saved bookmarks'}
              </div>
              <div className="tnum" style={{ fontSize: 12, color: 'var(--label-2)', marginTop: 4 }}>
                {tab === 'bookmarks'
                  ? `${bookmarks.length} bookmarked lines`
                  : `${filteredChapters.length} stories available offline`}
              </div>
            </div>
          )}
        </aside>

        {/* Right Main Content Pane */}
        <main className="lib-main">
          {tab !== 'bookmarks' ? (
            filteredChapters.length > 0 ? (
              <div className="chapter-grid">
                {filteredChapters.map((ch) => {
                  const readCount = progress.fgo[ch.id]?.read.length ?? 0;
                  const total = ch.sections.length;
                  const pct = total ? Math.round((readCount / total) * 100) : 0;
                  const cached = isChapterCached(ch.id);

                  return (
                    <button
                      key={ch.id}
                      className="chapter-card"
                      onClick={() => setSelectedChapter(ch)}
                    >
                      <div className="chapter-card-top">
                        <div style={{ minWidth: 0 }}>
                          <div className="chapter-name">{ch.name}</div>
                          <div className="chapter-sub">
                            {ch.label ? `${ch.label} · ` : ''}
                            {total} section{total === 1 ? '' : 's'}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexShrink: 0 }}>
                          {cached && <span className="meta-pill complete">Cached</span>}
                          <span className={`meta-pill ${pct === 100 ? 'complete' : ''}`}>
                            {readCount}/{total}
                          </span>
                        </div>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--label-2)', padding: 40 }}>
                No matching stories found.
              </div>
            )
          ) : bookmarks.length === 0 ? (
            <div style={{ textAlign: 'center', color: 'var(--label-2)', padding: 48 }}>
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
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--tint)' }}>
                      {bm.chapterName} · {bm.sectionName} (Line {bm.stepIndex + 1})
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--label)', marginTop: 3 }}>
                      {bm.speaker}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--label-2)',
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
                    className="icon-btn"
                    onClick={() => onRemoveBookmark(bm.id)}
                    aria-label="Remove bookmark"
                  >
                    <Trash2 size={16} color="var(--sys-red)" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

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
