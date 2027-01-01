import React, { useCallback, useEffect, useState } from 'react';
import type {
  BookmarkItem,
  ChapterMeta,
  FigureMeta,
  HomeCharacter,
  LastScene,
  MediaMode,
  ProgressStore,
  ReaderSettings,
  StoryCatalog,
} from './types';
import { loadCatalog, loadFigures } from './lib/storyStore';
import { warmLibraryThumbnails } from './lib/imageCache';
import {
  addBookmark,
  hydrateFromNativePreferences,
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
import { AppLogo } from './components/AppLogo';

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
      .then((cat) => {
        setCatalog(cat);
        warmLibraryThumbnails(cat);
      })
      .catch((err) => setLoadError(String(err)));
    loadFigures()
      .then((figs) => setFigures(figs))
      .catch(() => {});
    hydrateFromNativePreferences()
      .then((hydrated) => {
        setProgress(hydrated.progress);
        setLastScene(hydrated.lastScene);
        setSettings(hydrated.settings);
        setBookmarks(hydrated.bookmarks);
      })
      .catch(() => {});
  }, []);

  const handleUpdateSettings = useCallback((next: ReaderSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleChangeMediaMode = useCallback((mode: MediaMode) => {
    setSettings((prev) => {
      const next = { ...prev, mediaMode: mode };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSelectHomeCharacter = useCallback((homeCharacter: HomeCharacter) => {
    setSettings((prev) => {
      const next = { ...prev, homeCharacter };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleSelectHomeBackground = useCallback((homeBackgroundId: string) => {
    setSettings((prev) => {
      const next = { ...prev, homeBackgroundId };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleOpenReader = useCallback(
    (chapter: ChapterMeta, sectionIndex: number, stepIndex = 0) => {
      setSession({ chapter, sectionIndex, stepIndex });
    },
    []
  );

  const handleCheckpoint = useCallback(
    (sectionIndex: number, scriptId: string, stepIndex: number, totalSteps: number) => {
      setSession((cur) => {
        if (!cur) return cur;
        setProgress(saveCheckpoint(cur.chapter.id, sectionIndex, scriptId, stepIndex, totalSteps));
        const sec = cur.chapter.sections[sectionIndex];
        setLastScene(
          saveLastScene({
            chapterId: cur.chapter.id,
            chapterName: cur.chapter.name,
            chapterLabel: cur.chapter.label,
            sectionIndex,
            sectionName: sec?.name ?? `Section ${sectionIndex + 1}`,
            scriptId,
            stepIndex,
            totalSteps,
            thumbnailUrl: cur.chapter.bannerUrl || undefined,
          })
        );
        return cur;
      });
    },
    []
  );

  const handleSectionComplete = useCallback((sectionIndex: number) => {
    setSession((cur) => {
      if (!cur) return cur;
      setProgress(markSectionRead(cur.chapter.id, sectionIndex));
      return cur;
    });
  }, []);

  const handleAddBookmark = useCallback((item: Omit<BookmarkItem, 'id' | 'createdAt'>) => {
    setBookmarks(addBookmark(item));
  }, []);

  const handleRemoveBookmark = useCallback((id: string) => {
    setBookmarks(removeBookmark(id));
  }, []);

  if (loadError) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}
      >
        <h2 style={{ color: 'var(--ink-primary)', marginBottom: 8 }}>Story Data Unavailable</h2>
        <p style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>{loadError}</p>
      </div>
    );
  }

  if (!catalog) {
    return (
      <div
        className="app-shell"
        style={{ alignItems: 'center', justifyContent: 'center', gap: 12 }}
      >
        <AppLogo size={32} />
        <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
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
      figures={figures}
      progress={progress}
      lastScene={lastScene}
      bookmarks={bookmarks}
      mediaMode={settings.mediaMode}
      homeCharacter={settings.homeCharacter}
      homeBackgroundId={settings.homeBackgroundId}
      onChangeMediaMode={handleChangeMediaMode}
      onSelectHomeCharacter={handleSelectHomeCharacter}
      onSelectHomeBackground={handleSelectHomeBackground}
      onOpenReader={handleOpenReader}
      onRemoveBookmark={handleRemoveBookmark}
    />
  );
};

export default App;
