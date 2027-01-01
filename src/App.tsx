import React, { useEffect, useState } from 'react';
import type {
  BookmarkItem,
  ChapterMeta,
  FigureMeta,
  LastScene,
  MediaMode,
  ProgressStore,
  ReaderSettings,
  StoryCatalog,
} from './types';
import { loadCatalog, loadFigures } from './lib/storyStore';
import {
  addBookmark,
  loadBookmarks,
  loadLastScene,
  loadProgress,
  loadSettings,
  markSectionRead,
  removeBookmark,
  saveCheckpoint,
  saveLastScene,
  saveSettings,
} from './lib/storage';
import { LibraryView } from './components/LibraryView';
import { VisualNovelReader } from './components/VisualNovelReader';

interface ActiveSession {
  chapter: ChapterMeta;
  sectionIndex: number;
  stepIndex: number;
}

export const App: React.FC = () => {
  const [catalog, setCatalog] = useState<StoryCatalog | null>(null);
  const [figures, setFigures] = useState<Record<string, FigureMeta>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressStore>(() => loadProgress());
  const [lastScene, setLastScene] = useState<LastScene | null>(() => loadLastScene());
  const [settings, setSettings] = useState<ReaderSettings>(() => loadSettings());
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => loadBookmarks());
  const [session, setSession] = useState<ActiveSession | null>(null);

  useEffect(() => {
    loadCatalog()
      .then((cat) => setCatalog(cat))
      .catch((err) => setLoadError(String(err)));
    loadFigures()
      .then((figs) => setFigures(figs))
      .catch(() => {});
  }, []);

  // Apply optional orientation lock (Auto / Portrait / Landscape)
  useEffect(() => {
    const orientation = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void })
      | undefined;
    if (!orientation) return;
    try {
      if (settings.orientationLock === 'auto') {
        orientation.unlock?.();
      } else if (settings.orientationLock === 'portrait') {
        orientation.lock?.('portrait')?.catch(() => {});
      } else if (settings.orientationLock === 'landscape') {
        orientation.lock?.('landscape')?.catch(() => {});
      }
    } catch {
      // Ignore on unsupported browsers
    }
  }, [settings.orientationLock]);

  const handleUpdateSettings = (next: ReaderSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleChangeMediaMode = (mode: MediaMode) => {
    handleUpdateSettings({ ...settings, mediaMode: mode });
  };

  const handleOpenReader = (chapter: ChapterMeta, sectionIndex: number, stepIndex = 0) => {
    setSession({ chapter, sectionIndex, stepIndex });
  };

  const handleCheckpoint = (sectionIndex: number, scriptId: string, stepIndex: number) => {
    if (!session) return;
    setProgress(saveCheckpoint(session.chapter.id, sectionIndex, scriptId, stepIndex));
    const sec = session.chapter.sections[sectionIndex];
    setLastScene(
      saveLastScene({
        chapterId: session.chapter.id,
        chapterName: session.chapter.name,
        chapterLabel: session.chapter.label,
        sectionIndex,
        sectionName: sec?.name ?? `Section ${sectionIndex + 1}`,
        stepIndex,
      })
    );
  };

  const handleSectionComplete = (sectionIndex: number) => {
    if (!session) return;
    setProgress(markSectionRead(session.chapter.id, sectionIndex));
  };

  const handleAddBookmark = (item: Omit<BookmarkItem, 'id' | 'createdAt'>) => {
    setBookmarks(addBookmark(item));
  };

  const handleRemoveBookmark = (id: string) => {
    setBookmarks(removeBookmark(id));
  };

  if (loadError) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}
      >
        <h2 style={{ color: 'var(--accent-gold)', marginBottom: 8 }}>Story Data Unavailable</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{loadError}</p>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', gap: 12 }}
      >
        <div className="brand-dot" style={{ width: 14, height: 14 }} />
        <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
          Loading offline FGO library...
        </div>
      </div>
    );
  }

  if (session) {
    return (
      <VisualNovelReader
        key={`${session.chapter.id}-${session.sectionIndex}`}
        chapter={session.chapter}
        sectionIndex={session.sectionIndex}
        initialStepIndex={session.stepIndex}
        figures={figures}
        settings={settings}
        bookmarks={bookmarks}
        onUpdateSettings={handleUpdateSettings}
        onSelectSection={(idx) =>
          setSession({ chapter: session.chapter, sectionIndex: idx, stepIndex: 0 })
        }
        onCheckpoint={handleCheckpoint}
        onSectionComplete={handleSectionComplete}
        onAddBookmark={handleAddBookmark}
        onExit={() => setSession(null)}
      />
    );
  }

  return (
    <LibraryView
      catalog={catalog}
      progress={progress}
      lastScene={lastScene}
      bookmarks={bookmarks}
      mediaMode={settings.mediaMode}
      onChangeMediaMode={handleChangeMediaMode}
      onOpenReader={handleOpenReader}
      onRemoveBookmark={handleRemoveBookmark}
    />
  );
};

export default App;
