import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  HardDrive,
  History,
  List,
  Pause,
  Play,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  ChapterMeta,
  FigureMeta,
  MediaMode,
  ReaderSettings,
  ReaderStep,
  TextSpeed,
} from '../types';
import { parseFgoSectionScripts, toJpFallbackUrl } from '../lib/fgoParser';
import { loadChunk } from '../lib/storyStore';
import { resolveMediaUrl } from '../lib/mediaCache';
import { refreshLiquidGlass } from '../lib/refractionSync';
import { RichText } from './RichText';
import { MediaManagerModal } from './MediaManagerModal';
import { SpriteCanvas, preloadImage } from './SpriteCanvas';

const CHARS_PER_SEC: Record<TextSpeed, number> = {
  slow: 32,
  normal: 58,
  fast: 120,
  instant: 0,
};

interface VisualNovelReaderProps {
  chapter: ChapterMeta;
  sectionIndex: number;
  initialStepIndex?: number;
  figures: Record<string, FigureMeta>;
  settings: ReaderSettings;
  bookmarks: BookmarkItem[];
  onUpdateSettings: (next: ReaderSettings) => void;
  onSelectSection: (sectionIndex: number) => void;
  onCheckpoint: (
    sectionIndex: number,
    scriptId: string,
    stepIndex: number,
    totalSteps: number
  ) => void;
  onSectionComplete: (sectionIndex: number) => void;
  onAddBookmark: (item: Omit<BookmarkItem, 'id' | 'createdAt'>) => void;
  onExit: () => void;
}

export const VisualNovelReader: React.FC<VisualNovelReaderProps> = ({
  chapter,
  sectionIndex,
  initialStepIndex = 0,
  figures,
  settings,
  bookmarks,
  onUpdateSettings,
  onSelectSection,
  onCheckpoint,
  onSectionComplete,
  onAddBookmark,
  onExit,
}) => {
  const section = chapter.sections[sectionIndex];
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<ReaderStep[]>([]);
  const [stepIndex, setStepIndex] = useState(initialStepIndex);
  const [revealedChars, setRevealedChars] = useState(Number.POSITIVE_INFINITY);
  const [autoPlay, setAutoPlay] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);
  const [showBacklog, setShowBacklog] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMediaMgr, setShowMediaMgr] = useState(false);
  const [bookmarkToast, setBookmarkToast] = useState(false);

  const [bgSrc, setBgSrc] = useState<string | null>(null);
  const [spriteSrcs, setSpriteSrcs] = useState<Record<string, string | null>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentBgmRef = useRef<string | null>(null);

  // Compute Liquid Glass refraction once on mount (never on text ticks or line advances)
  useEffect(() => {
    refreshLiquidGlass();
  }, []);

  // Deterministic cumulative parse from line 0 through the entire section
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setAutoPlay(false);

    loadChunk(chapter.chunk)
      .then((chunk) => {
        if (cancelled) return;
        const scriptItems = section.scripts
          .map((sid) => {
            const entry = chunk[sid];
            return entry ? { scriptId: sid, region: entry.r, text: entry.t } : null;
          })
          .filter((x): x is { scriptId: string; region: string; text: string } => x !== null);

        if (scriptItems.length === 0) {
          setError('No scripts found in bundled data for this section.');
          setSteps([]);
        } else {
          const parsed = parseFgoSectionScripts(
            scriptItems,
            settings.masterName,
            settings.masterGender
          );
          setSteps(parsed);
          const clamped = Math.min(Math.max(0, initialStepIndex), Math.max(0, parsed.length - 1));
          setStepIndex(clamped);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [chapter.chunk, section, settings.masterName, settings.masterGender]);

  const currentStep = steps[stepIndex] ?? null;
  const totalChars = useMemo(() => {
    if (!currentStep) return 0;
    return currentStep.textSpans.reduce((acc, s) => acc + (s.isBreak ? 1 : s.text.length), 0);
  }, [currentStep]);

  // Smooth rAF text reveal (batched cleanly to avoid DOM stutter; instant when speed === 'instant')
  useEffect(() => {
    if (!currentStep || currentStep.kind !== 'dialogue') {
      setRevealedChars(Number.POSITIVE_INFINITY);
      return;
    }
    const cps = CHARS_PER_SEC[settings.speed];
    if (cps <= 0) {
      setRevealedChars(totalChars);
      return;
    }
    setRevealedChars(0);
    const start = performance.now();
    let rafId = 0;
    let lastCount = 0;

    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      const chars = Math.min(totalChars, Math.floor(elapsed * cps));
      if (chars !== lastCount) {
        lastCount = chars;
        setRevealedChars(chars);
      }
      if (chars < totalChars) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [currentStep, totalChars, settings.speed]);

  // Persist checkpoint on every line change AND on app background/pause
  const persistCurrentState = useCallback(() => {
    if (!currentStep || steps.length === 0) return;
    onCheckpoint(sectionIndex, currentStep.scriptId, stepIndex, steps.length);
    if (stepIndex >= steps.length - 1) {
      onSectionComplete(sectionIndex);
    }
  }, [currentStep, sectionIndex, stepIndex, steps.length, onCheckpoint, onSectionComplete]);

  useEffect(() => {
    persistCurrentState();
  }, [persistCurrentState]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentState();
      }
    };
    window.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', persistCurrentState);
    return () => {
      window.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', persistCurrentState);
    };
  }, [persistCurrentState]);

  // Resolve and preload current background (swap only after loaded so it never flashes black)
  useEffect(() => {
    if (!currentStep) return;
    let cancelled = false;
    const { stage } = currentStep;

    (async () => {
      const resolved = await resolveMediaUrl(stage.backgroundUrl, settings.mediaMode);
      if (cancelled) return;
      if (!resolved) {
        setBgSrc(null);
        return;
      }
      const candidates = [resolved, toJpFallbackUrl(resolved)].filter(
        (u): u is string => Boolean(u)
      );
      for (const url of candidates) {
        const img = await preloadImage(url);
        if (cancelled) return;
        if (img) {
          setBgSrc(url);
          return;
        }
      }
    })();

    const visibleChars = Object.values(stage.characters).filter((c) => c.visible);
    Promise.all(
      visibleChars.map(async (c) => {
        const uri = await resolveMediaUrl(c.figureUrl, settings.mediaMode);
        return [c.code, uri] as const;
      })
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, string | null> = {};
      for (const [k, v] of pairs) next[k] = v;
      setSpriteSrcs(next);
    });

    // Preload next 3 steps' backgrounds and sprites so advancing lines never flashes
    if (settings.mediaMode !== 'text-only') {
      const lookahead = steps.slice(stepIndex + 1, stepIndex + 4);
      for (const upcoming of lookahead) {
        if (upcoming.stage.backgroundUrl) {
          resolveMediaUrl(upcoming.stage.backgroundUrl, settings.mediaMode).then((u) => {
            if (u) preloadImage(u);
          });
        }
        for (const ch of Object.values(upcoming.stage.characters)) {
          if (ch.visible) {
            resolveMediaUrl(ch.figureUrl, settings.mediaMode).then((u) => {
              if (u) preloadImage(u);
            });
          }
        }
      }
    }

    return () => {
      cancelled = true;
    };
  }, [currentStep, stepIndex, steps, settings.mediaMode]);

  // BGM audio controller
  useEffect(() => {
    const bgmUrl = currentStep?.stage.bgmUrl ?? null;
    if (settings.muted || settings.mediaMode === 'text-only' || !bgmUrl) {
      if (audioRef.current) {
        audioRef.current.pause();
        currentBgmRef.current = null;
      }
      return;
    }

    if (currentBgmRef.current === bgmUrl && audioRef.current) {
      audioRef.current.volume = settings.bgmVolume;
      if (audioRef.current.paused) {
        audioRef.current.play().catch(() => {});
      }
      return;
    }

    let cancelled = false;
    resolveMediaUrl(bgmUrl, settings.mediaMode).then((resolved) => {
      if (cancelled) return;
      if (!resolved) {
        audioRef.current?.pause();
        currentBgmRef.current = null;
        return;
      }
      if (!audioRef.current) {
        audioRef.current = new Audio();
        audioRef.current.loop = true;
      }
      currentBgmRef.current = bgmUrl;
      audioRef.current.src = resolved;
      audioRef.current.volume = settings.bgmVolume;
      audioRef.current.play().catch(() => {});
    });

    return () => {
      cancelled = true;
    };
  }, [currentStep?.stage.bgmUrl, settings.muted, settings.bgmVolume, settings.mediaMode]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const handleStageTap = useCallback(() => {
    if (uiHidden) {
      setUiHidden(false);
      return;
    }
    if (!currentStep || currentStep.kind === 'choice') return;
    if (revealedChars < totalChars) {
      setRevealedChars(totalChars);
      return;
    }
    if (stepIndex < steps.length - 1) {
      setStepIndex((i) => i + 1);
    }
  }, [uiHidden, currentStep, revealedChars, totalChars, stepIndex, steps.length]);

  const handlePrev = useCallback(() => {
    if (stepIndex > 0) {
      setAutoPlay(false);
      setStepIndex((i) => i - 1);
    }
  }, [stepIndex]);

  useEffect(() => {
    if (!autoPlay || uiHidden || !currentStep || currentStep.kind === 'choice') return;
    if (revealedChars < totalChars) return;
    if (stepIndex >= steps.length - 1) {
      setAutoPlay(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIndex((i) => Math.min(steps.length - 1, i + 1));
    }, settings.autoPlaySeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [autoPlay, uiHidden, currentStep, revealedChars, totalChars, stepIndex, steps.length, settings.autoPlaySeconds]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showBacklog || showJump || showSettings || showMediaMgr) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleStageTap();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'h' || e.key === 'H') {
        setUiHidden((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleStageTap, handlePrev, showBacklog, showJump, showSettings, showMediaMgr]);

  const isBookmarked = useMemo(() => {
    const id = `${chapter.id}:${sectionIndex}:${stepIndex}`;
    return bookmarks.some((b) => b.id === id);
  }, [bookmarks, chapter.id, sectionIndex, stepIndex]);

  const handleBookmarkClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!currentStep) return;
    onAddBookmark({
      chapterId: chapter.id,
      chapterName: chapter.name,
      sectionIndex,
      sectionName: section.name,
      scriptId: currentStep.scriptId,
      stepIndex,
      speaker: currentStep.speaker || 'Narration',
      excerpt: currentStep.textRaw.slice(0, 140),
    });
    setBookmarkToast(true);
    window.setTimeout(() => setBookmarkToast(false), 1600);
  };

  const visibleCharacters = useMemo(() => {
    if (!currentStep) return [];
    return Object.values(currentStep.stage.characters)
      .filter((c) => c.visible)
      .sort((a, b) => a.depth - b.depth);
  }, [currentStep]);

  const isAtEnd = steps.length > 0 && stepIndex >= steps.length - 1;
  const hasNextSection = sectionIndex < chapter.sections.length - 1;

  return (
    <div className="vn-root">
      {/* Full-bleed Visual Novel Stage */}
      <div className="vn-stage" onClick={handleStageTap}>
        {bgSrc && <img src={bgSrc} alt="" className="vn-bg-img" />}
        <div className="vn-bg-vignette" />

        {/* Cropped & Expression-Composited Character Sprites */}
        {settings.mediaMode !== 'text-only' && (
          <div className="vn-sprites-layer">
            {visibleCharacters.map((c) => {
              const src = spriteSrcs[c.code];
              if (!src) return null;
              const activeCode = currentStep?.stage.activeSpeakerCode;
              const dimmed = Boolean(activeCode && activeCode !== c.code);
              const offsetPercent = (c.x / 1024) * 56;
              return (
                <div
                  key={c.code}
                  className={`vn-sprite-wrap ${dimmed ? 'dimmed' : ''}`}
                  style={{
                    transform: `translateX(calc(-50% + ${offsetPercent}vw)) scale(${c.scale})`,
                    zIndex: dimmed ? 2 : 5,
                  }}
                >
                  <SpriteCanvas
                    src={src}
                    fallbackSrc={c.fallbackUrl}
                    alt={c.name}
                    face={c.face}
                    meta={figures[String(c.figureId)]}
                    className="vn-sprite-img"
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Fade overlay (guarded by parser so dialogue with scene/sprites is never stuck black) */}
        {currentStep && currentStep.stage.fadeOpacity > 0 && currentStep.stage.fadeColor && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: currentStep.stage.fadeColor,
              opacity: currentStep.stage.fadeOpacity * 0.65,
              pointerEvents: 'none',
              transition: 'opacity 0.3s ease',
            }}
          />
        )}

        {loading && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--ink-secondary)',
              fontSize: 14,
            }}
          >
            Loading chapter script...
          </div>
        )}

        {error && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
              textAlign: 'center',
              gap: 12,
            }}
          >
            <div style={{ color: 'var(--danger-red)', fontSize: 14 }}>{error}</div>
            <button className="primary-btn" onClick={onExit}>
              Return to library
            </button>
          </div>
        )}

        {/* Choice Overlay */}
        {!uiHidden && currentStep?.kind === 'choice' && currentStep.choices && (
          <div className="vn-choices-overlay" onClick={(e) => e.stopPropagation()}>
            {currentStep.choices.map((opt) => (
              <button
                key={opt.index}
                className="vn-choice-btn glass glass-text"
                data-refract="0.8"
                onClick={() => {
                  if (stepIndex < steps.length - 1) setStepIndex((i) => i + 1);
                }}
              >
                <RichText spans={opt.spans} />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Top Clear Liquid Glass Floating Capsules */}
      <div className={`vn-hud-top ${uiHidden ? 'hidden' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div
          className="vn-capsule vn-capsule-left glass-clear glass-dim"
          data-refract="0.75"
          data-refract-blur="10"
        >
          <button className="vn-cap-btn" onClick={onExit} aria-label="Back to library">
            <ArrowLeft size={16} />
          </button>
          <button className="vn-cap-title" onClick={() => setShowJump(true)}>
            <span className="ch">{chapter.name}</span>
            <span className="sec">
              {sectionIndex + 1}/{chapter.sections.length} · {section.name}
            </span>
          </button>
        </div>

        <div
          className="vn-capsule glass-clear glass-dim"
          data-refract="0.75"
          data-refract-blur="10"
        >
          <button
            className={`vn-cap-btn ${isBookmarked ? 'active' : ''}`}
            onClick={handleBookmarkClick}
            aria-label="Bookmark line"
          >
            <Bookmark size={15} fill={isBookmarked ? 'currentColor' : 'none'} />
          </button>
          <button
            className="vn-cap-btn"
            onClick={() => {
              setAutoPlay(false);
              setUiHidden(true);
            }}
            aria-label="Hide UI"
          >
            <EyeOff size={15} />
          </button>
          <button
            className="vn-cap-btn"
            onClick={() => setShowSettings(true)}
            aria-label="Reader settings"
          >
            <SlidersHorizontal size={15} />
          </button>
        </div>
      </div>

      {/* Bookmark toast */}
      {bookmarkToast && (
        <div
          className="glass glass-text"
          style={{
            position: 'fixed',
            top: 'max(56px, calc(var(--safe-top) + 46px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 40,
            padding: '6px 14px',
            borderRadius: 999,
            color: '#ffffff',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          Bookmarked line {stepIndex + 1}
        </div>
      )}

      {/* Strictly Centered, Fixed-Height Liquid Glass Dialogue Box */}
      <div className={`vn-dialogue-dock ${uiHidden ? 'hidden' : ''}`} onClick={handleStageTap}>
        <div
          className="vn-dialogue-bar glass glass-text"
          data-refract="0.65"
          data-refract-blur="14"
          style={{
            backgroundColor: `rgba(14, 14, 18, ${Math.min(0.88, Math.max(0.45, settings.boxOpacity))})`,
          }}
        >
          <div className="vn-bar-header">
            <div className={`vn-speaker ${currentStep?.speaker ? '' : 'narration'}`}>
              {currentStep?.speaker ? (
                <RichText spans={currentStep.speakerSpans} />
              ) : currentStep?.kind === 'choice' ? (
                'Master choice'
              ) : (
                'Narration'
              )}
            </div>

            <div className="vn-micro-controls" onClick={(e) => e.stopPropagation()}>
              <button
                className="vn-micro-btn"
                onClick={handlePrev}
                disabled={stepIndex <= 0}
                aria-label="Previous line"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                className={`vn-micro-btn ${autoPlay ? 'active' : ''}`}
                onClick={() => setAutoPlay((v) => !v)}
              >
                {autoPlay ? <Pause size={11} /> : <Play size={11} />}
                Auto
              </button>
              <button className="vn-micro-btn" onClick={() => setShowBacklog(true)}>
                <History size={11} />
                Log
              </button>
              <button
                className="vn-micro-btn"
                onClick={() => setShowJump(true)}
                aria-label="Jump to section"
              >
                <List size={12} />
              </button>
              <button
                className="vn-micro-btn"
                onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
                aria-label="Toggle mute"
              >
                {settings.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>
              <span className="vn-step-count">
                {steps.length > 0 ? `${stepIndex + 1}/${steps.length}` : '0/0'}
              </span>
              {isAtEnd && hasNextSection ? (
                <button
                  className="vn-micro-btn active"
                  onClick={() => onSelectSection(sectionIndex + 1)}
                >
                  Next <ChevronRight size={12} />
                </button>
              ) : (
                <button
                  className="vn-micro-btn"
                  onClick={handleStageTap}
                  disabled={isAtEnd}
                  aria-label="Next line"
                >
                  <ChevronRight size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="vn-text-viewport">
            <div
              className="vn-text"
              style={{ fontSize: `${Math.round(16 * settings.textScale)}px` }}
            >
              {currentStep?.kind === 'dialogue' ? (
                <RichText spans={currentStep.textSpans} visibleChars={revealedChars} />
              ) : currentStep?.kind === 'choice' ? (
                <span style={{ color: 'rgba(255, 255, 255, 0.72)' }}>
                  Select a dialogue choice above to continue.
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Backlog Modal */}
      {showBacklog && (
        <div className="modal-backdrop" onClick={() => setShowBacklog(false)}>
          <div className="modal-card glass glass-text" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Backlog ({stepIndex + 1} lines)</h3>
              <button className="lib-icon-btn" onClick={() => setShowBacklog(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="modal-group">
                {steps.slice(0, stepIndex + 1).map((st, idx) => (
                  <button
                    key={st.id}
                    className={`backlog-row ${idx === stepIndex ? 'current' : ''}`}
                    onClick={() => {
                      setStepIndex(idx);
                      setShowBacklog(false);
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 12,
                        fontWeight: 600,
                        color: idx === stepIndex ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                        marginBottom: 3,
                      }}
                    >
                      <span>{st.speaker || (st.kind === 'choice' ? 'Choice' : 'Narration')}</span>
                      <span className="tnum">#{idx + 1}</span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--ink-primary)', lineHeight: 1.48 }}>
                      {st.textRaw}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Section Jump Modal */}
      {showJump && (
        <div className="modal-backdrop" onClick={() => setShowJump(false)}>
          <div className="modal-card glass glass-text" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Jump to section</h3>
              <button className="lib-icon-btn" onClick={() => setShowJump(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="modal-group">
                {chapter.sections.map((sec, idx) => (
                  <button
                    key={`${sec.questId}-${idx}`}
                    className={`backlog-row ${idx === sectionIndex ? 'current' : ''}`}
                    onClick={() => {
                      setShowJump(false);
                      onSelectSection(idx);
                    }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-primary)' }}>
                      {idx + 1}. {sec.name}
                    </div>
                    {sec.spotName && (
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                        {sec.spotName} · {sec.scripts.length} script{sec.scripts.length === 1 ? '' : 's'}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal-card glass glass-text" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reader settings</h3>
              <button className="lib-icon-btn" onClick={() => setShowSettings(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="modal-group">
                <div className="setting-row">
                  <div>
                    <div className="setting-label">
                      Font size ({Math.round(settings.textScale * 100)}%)
                    </div>
                    <div className="setting-desc">Scale dialogue text size</div>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={1.45}
                    step={0.05}
                    value={settings.textScale}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, textScale: parseFloat(e.target.value) })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <div className="setting-label">
                      Dialogue tint ({Math.round(settings.boxOpacity * 100)}%)
                    </div>
                    <div className="setting-desc">Dark tint for contrast over bright scenes</div>
                  </div>
                  <input
                    type="range"
                    min={0.45}
                    max={0.88}
                    step={0.04}
                    value={settings.boxOpacity}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, boxOpacity: parseFloat(e.target.value) })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <div className="setting-label">Text speed</div>
                    <div className="setting-desc">Smooth reveal speed (Instant / Fast / Normal)</div>
                  </div>
                  <select
                    className="lg-select"
                    value={settings.speed === 'slow' ? 'normal' : settings.speed}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, speed: e.target.value as TextSpeed })
                    }
                  >
                    <option value="instant">Instant</option>
                    <option value="fast">Fast</option>
                    <option value="normal">Normal</option>
                  </select>
                </div>

                <div className="setting-row">
                  <div>
                    <div className="setting-label">Master name</div>
                    <div className="setting-desc">Used for [%1] dialogue references</div>
                  </div>
                  <input
                    className="lg-input"
                    type="text"
                    style={{ width: 130 }}
                    value={settings.masterName}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, masterName: e.target.value || 'Ritsuka' })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <div className="setting-label">
                      BGM volume ({Math.round(settings.bgmVolume * 100)}%)
                    </div>
                    <div className="setting-desc">Background music loudness</div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.bgmVolume}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, bgmVolume: parseFloat(e.target.value) })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div>
                    <div className="setting-label">Offline media cache</div>
                    <div className="setting-desc">Mode: {settings.mediaMode}</div>
                  </div>
                  <button
                    className="primary-btn"
                    style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                    onClick={() => {
                      setShowSettings(false);
                      setShowMediaMgr(true);
                    }}
                  >
                    <HardDrive size={13} /> Manage
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {showMediaMgr && (
        <MediaManagerModal
          chapter={chapter}
          mediaMode={settings.mediaMode}
          onChangeMediaMode={(mode: MediaMode) =>
            onUpdateSettings({ ...settings, mediaMode: mode })
          }
          onClose={() => setShowMediaMgr(false)}
        />
      )}
    </div>
  );
};
