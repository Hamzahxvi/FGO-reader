import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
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
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        ch.longName.toLowerCase().includes(q) ||
        ch.label.toLowerCase().includes(q)
      );
    });
  }, [catalog.chapters, tab, query]);

  const groupedMain = useMemo(() => {
    if (tab !== 'main') return [];
    const groups: Array<{ id: string; name: string; chapters: ChapterMeta[] }> = [];
    for (const arc of catalog.arcs) {
      const list = filteredChapters.filter((c) => c.arcId === arc.id);
      if (list.length > 0) {
        groups.push({ id: arc.id, name: arc.name, chapters: list });
      }
    }
    return groups;
  }, [catalog.arcs, filteredChapters, tab]);

  // Chapter section list view
  if (selectedChapter) {
    const chProg = progress.fgo[selectedChapter.id];
    const readSet = new Set(chProg?.read ?? []);
    const cached = isChapterCached(selectedChapter.id);

    return (
      <div className="app-shell">
        <div className="top-bar">
          <div className="top-bar-title">
            <button
              className="icon-btn"
              onClick={() => setSelectedChapter(null)}
              aria-label="Back to library"
            >
              <ArrowLeft size={18} />
            </button>
            <div style={{ minWidth: 0 }}>
              <h1>{selectedChapter.name}</h1>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {selectedChapter.sections.length} sections · {readSet.size} read
              </div>
            </div>
          </div>

          <button
            className={`icon-btn ${cached ? 'active' : ''}`}
            onClick={() => setMediaModalChapter(selectedChapter)}
          >
            <Download size={15} />
            Media
          </button>
        </div>

        <div className="scroll-area">
          {chProg?.checkpoint && (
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
                <div style={{ fontSize: 11, color: 'var(--accent-gold)', fontWeight: 700 }}>
                  RESUME CHECKPOINT
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                  {selectedChapter.sections[chProg.checkpoint.section]?.name ?? 'Section'}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Line #{chProg.checkpoint.stepIndex + 1}
                </div>
              </div>
              <Play size={20} color="#d4a373" fill="#d4a373" />
            </button>
          )}

          <div className="chapter-list">
            {selectedChapter.sections.map((sec, idx) => {
              const isRead = readSet.has(idx);
              return (
                <button
                  key={`${sec.questId}-${idx}`}
                  className="chapter-card"
                  onClick={() => onOpenReader(selectedChapter, idx, 0)}
                >
                  <div className="chapter-card-top">
                    <div style={{ minWidth: 0 }}>
                      <div className="chapter-name">
                        {idx + 1}. {sec.name}
                      </div>
                      <div className="chapter-sub">
                        {sec.spotName ? `${sec.spotName} · ` : ''}
                        {sec.scripts.length} script{sec.scripts.length === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      {isRead && <CheckCircle2 size={16} color="#8ab88a" />}
                      <ChevronRight size={16} color="#7f7267" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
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

  return (
    <div className="app-shell">
      <div className="top-bar">
        <div className="top-bar-title">
          <div className="brand-dot" />
          <div>
            <h1>FGO Offline Reader</h1>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              {catalog.chapters.length} stories bundled offline
            </div>
          </div>
        </div>

        <button
          className="icon-btn"
          onClick={() => setMediaModalChapter(null)}
          aria-label="Offline media storage"
        >
          <HardDrive size={16} />
          Cache
        </button>
      </div>

      <div className="tab-bar">
        <button
          className={`tab-pill ${tab === 'main' ? 'active' : ''}`}
          onClick={() => setTab('main')}
        >
          Main Story
        </button>
        <button
          className={`tab-pill ${tab === 'events' ? 'active' : ''}`}
          onClick={() => setTab('events')}
        >
          Events
        </button>
        <button
          className={`tab-pill ${tab === 'interludes' ? 'active' : ''}`}
          onClick={() => setTab('interludes')}
        >
          Interludes
        </button>
        <button
          className={`tab-pill ${tab === 'bookmarks' ? 'active' : ''}`}
          onClick={() => setTab('bookmarks')}
        >
          Bookmarks ({bookmarks.length})
        </button>
      </div>

      <div className="scroll-area">
        {/* Continue Reading Hero */}
        {lastScene && tab !== 'bookmarks' && !query && (
          <button
            className="continue-card"
            onClick={() => {
              const ch = chapterById.get(lastScene.chapterId);
              if (ch) onOpenReader(ch, lastScene.sectionIndex, lastScene.stepIndex);
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-gold)' }}>
                CONTINUE READING
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>
                {lastScene.chapterName}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                {lastScene.sectionName} · Line #{lastScene.stepIndex + 1}
              </div>
            </div>
            <Play size={22} color="#d4a373" fill="#d4a373" />
          </button>
        )}

        {tab !== 'bookmarks' && (
          <div className="search-box">
            <Search size={16} />
            <input
              type="search"
              placeholder={`Search ${tab === 'main' ? 'Singularities & Lostbelts' : tab}...`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        )}

        {/* Main Story Arcs */}
        {tab === 'main' &&
          groupedMain.map((group) => (
            <div key={group.id}>
              <div className="arc-header">
                <h2>{group.name}</h2>
                <span>{group.chapters.length} chapters</span>
              </div>
              <div className="chapter-list">
                {group.chapters.map((ch) => {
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
                            {total} sections
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          {cached && <span className="badge green">Media</span>}
                          <span className={`badge ${pct === 100 ? 'green' : 'gold'}`}>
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
            </div>
          ))}

        {/* Events & Interludes */}
        {(tab === 'events' || tab === 'interludes') && (
          <div className="chapter-list">
            {filteredChapters.map((ch) => {
              const readCount = progress.fgo[ch.id]?.read.length ?? 0;
              const total = ch.sections.length;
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
                        {ch.label} · {total} section{total === 1 ? '' : 's'}
                      </div>
                    </div>
                    <span className="badge">
                      {readCount}/{total}
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredChapters.length === 0 && (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>
                No matching stories found.
              </div>
            )}
          </div>
        )}

        {/* Bookmarks */}
        {tab === 'bookmarks' && (
          <div className="chapter-list">
            {bookmarks.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 40 }}>
                <Bookmark size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
                <div>No bookmarks yet. Tap the bookmark icon while reading any line.</div>
              </div>
            ) : (
              bookmarks.map((bm) => (
                <div
                  key={bm.id}
                  className="chapter-card"
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <button
                    style={{ flex: 1, textAlign: 'left', minWidth: 0 }}
                    onClick={() => {
                      const ch = chapterById.get(bm.chapterId);
                      if (ch) onOpenReader(ch, bm.sectionIndex, bm.stepIndex);
                    }}
                  >
                    <div style={{ fontSize: 12, color: 'var(--accent-gold)', fontWeight: 700 }}>
                      {bm.chapterName} · {bm.sectionName} (#{bm.stepIndex + 1})
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{bm.speaker}</div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--text-secondary)',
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
                    <Trash2 size={15} color="#e06c75" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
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
