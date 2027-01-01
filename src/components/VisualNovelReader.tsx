import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  History,
  List,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  ChapterMeta,
  FigureMeta,
  MediaMode,
  OrientationLock,
  ReaderSettings,
  ReaderStep,
  TextSpeed,
} from '../types';
import { parseFgoSectionScripts } from '../lib/fgoParser';
import { loadChunk } from '../lib/storyStore';
import { resolveMediaUrl } from '../lib/mediaCache';
import { RichText } from './RichText';
import { MediaManagerModal } from './MediaManagerModal';
import { SpriteCanvas } from './SpriteCanvas';

const CHARS_PER_SEC: Record<TextSpeed, number> = {
  slow: 24,
  normal: 52,
  fast: 110,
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
  onCheckpoint: (sectionIndex: number, scriptId: string, stepIndex: number) => void;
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
  const [showBacklog, setShowBacklog] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMediaMgr, setShowMediaMgr] = useState(false);
  const [bookmarkToast, setBookmarkToast] = useState(false);

  // Resolved local/online URLs for current stage
  const [bgSrc, setBgSrc] = useState<string | null>(null);
  const [spriteSrcs, setSpriteSrcs] = useState<Record<string, string | null>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentBgmRef = useRef<string | null>(null);

  // Load and parse section scripts from bundled gzipped chunk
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

  // Typewriter reveal effect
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

    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      const chars = Math.floor(elapsed * cps);
      if (chars >= totalChars) {
        setRevealedChars(totalChars);
      } else {
        setRevealedChars(chars);
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [currentStep, totalChars, settings.speed]);

  // Auto-save checkpoint & section completion
  useEffect(() => {
    if (!currentStep) return;
    onCheckpoint(sectionIndex, currentStep.scriptId, stepIndex);
    if (steps.length > 0 && stepIndex >= steps.length - 1) {
      onSectionComplete(sectionIndex);
    }
  }, [currentStep, sectionIndex, stepIndex, steps.length]);

  // Resolve stage background & character sprite URLs (local cache -> online -> null)
  useEffect(() => {
    if (!currentStep) return;
    let cancelled = false;
    const { stage } = currentStep;

    resolveMediaUrl(stage.backgroundUrl, settings.mediaMode).then((resolved) => {
      if (!cancelled) setBgSrc(resolved);
    });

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

    return () => {
      cancelled = true;
    };
  }, [currentStep, settings.mediaMode]);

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

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const handleAdvance = useCallback(() => {
    if (!currentStep) return;
    if (currentStep.kind === 'choice') return;
    if (revealedChars < totalChars) {
      setRevealedChars(totalChars);
      return;
    }
    if (stepIndex < steps.length - 1) {
      setStepIndex((i) => i + 1);
    }
  }, [currentStep, revealedChars, totalChars, stepIndex, steps.length]);

  const handlePrev = useCallback(() => {
    if (stepIndex > 0) {
      setAutoPlay(false);
      setStepIndex((i) => i - 1);
    }
  }, [stepIndex]);

  // Auto-play timer
  useEffect(() => {
    if (!autoPlay || !currentStep || currentStep.kind === 'choice') return;
    if (revealedChars < totalChars) return;
    if (stepIndex >= steps.length - 1) {
      setAutoPlay(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIndex((i) => Math.min(steps.length - 1, i + 1));
    }, settings.autoPlaySeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [autoPlay, currentStep, revealedChars, totalChars, stepIndex, steps.length, settings.autoPlaySeconds]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showBacklog || showJump || showSettings || showMediaMgr) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleAdvance();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleAdvance, handlePrev, showBacklog, showJump, showSettings, showMediaMgr]);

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
      {/* Top Floating Bar */}
      <div className="vn-topbar" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn" onClick={onExit} aria-label="Back to sections">
          <ArrowLeft size={18} />
        </button>

        <button
          className="vn-title-pill"
          style={{ textAlign: 'left' }}
          onClick={() => setShowJump(true)}
        >
          <div className="ch">{chapter.name}</div>
          <div className="sec">
            {sectionIndex + 1}/{chapter.sections.length} · {section.name}
          </div>
        </button>

        <button
          className={`icon-btn ${isBookmarked ? 'active' : ''}`}
          onClick={handleBookmarkClick}
          aria-label="Bookmark line"
        >
          <Bookmark size={17} fill={isBookmarked ? 'currentColor' : 'none'} />
        </button>

        <button
          className="icon-btn"
          onClick={() => setShowSettings(true)}
          aria-label="Reader settings"
        >
          <Settings size={17} />
        </button>
      </div>

      {/* Bookmark toast */}
      {bookmarkToast && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(var(--safe-top) + 64px)',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 40,
            padding: '8px 14px',
            borderRadius: 999,
            background: '#d4a373',
            color: '#14110f',
            fontSize: 12,
            fontWeight: 700,
            boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
          }}
        >
          Bookmarked line #{stepIndex + 1}
        </div>
      )}

      {/* Visual Novel Stage (tap anywhere to advance) */}
      <div className="vn-stage" onClick={handleAdvance}>
        {bgSrc && (
          <img
            src={bgSrc}
            alt=""
            className="vn-bg-img"
            onError={() => setBgSrc(null)}
          />
        )}
        <div className="vn-bg-vignette" />

        {/* Character Sprites */}
        {settings.mediaMode !== 'text-only' && (
          <div className="vn-sprites-layer">
            {visibleCharacters.map((c) => {
              const src = spriteSrcs[c.code];
              if (!src) return null;
              const activeCode = currentStep?.stage.activeSpeakerCode;
              const dimmed = Boolean(activeCode && activeCode !== c.code);
              const offsetPercent = (c.x / 1024) * 72;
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

        {/* Fade overlay */}
        {currentStep && currentStep.stage.fadeOpacity > 0 && currentStep.stage.fadeColor && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: currentStep.stage.fadeColor,
              opacity: currentStep.stage.fadeOpacity * 0.72,
              pointerEvents: 'none',
              transition: 'opacity 0.35s ease',
            }}
          />
        )}

        {/* Loading / Error State */}
        {loading && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-secondary)',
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
            <div style={{ color: 'var(--danger)', fontSize: 14 }}>{error}</div>
            <button className="primary-btn" onClick={onExit}>
              Return to Library
            </button>
          </div>
        )}

        {/* Choice Overlay */}
        {currentStep?.kind === 'choice' && currentStep.choices && (
          <div className="vn-choices-overlay" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                fontSize: 12,
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                color: 'var(--accent-gold)',
                marginBottom: 4,
              }}
            >
              Choose a Response
            </div>
            {currentStep.choices.map((opt) => (
              <button
                key={opt.index}
                className="vn-choice-btn"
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

      {/* Dialogue Box Area */}
      <div className="vn-dialogue-area" onClick={handleAdvance}>
        <div
          className="vn-dialogue-box"
          style={{
            background: `rgba(24, 20, 17, ${settings.boxOpacity})`,
          }}
        >
          <div>
            <div className="vn-speaker">
              {currentStep?.speaker ? (
                <RichText spans={currentStep.speakerSpans} />
              ) : (
                <span style={{ opacity: 0.45, fontWeight: 500, fontSize: 11 }}>
                  {currentStep?.kind === 'choice' ? 'Master Choice' : 'Narration'}
                </span>
              )}
            </div>

            <div
              className="vn-text"
              style={{ fontSize: `${Math.round(16 * settings.textScale)}px` }}
            >
              {currentStep?.kind === 'dialogue' ? (
                <RichText spans={currentStep.textSpans} visibleChars={revealedChars} />
              ) : currentStep?.kind === 'choice' ? (
                <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  Select a dialogue choice above to continue...
                </span>
              ) : null}
            </div>
          </div>

          <div className="vn-footer-row" onClick={(e) => e.stopPropagation()}>
            <div className="vn-controls">
              <button
                className="vn-mini-btn"
                onClick={handlePrev}
                disabled={stepIndex <= 0}
                aria-label="Previous line"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                className={`vn-mini-btn ${autoPlay ? 'active' : ''}`}
                onClick={() => setAutoPlay((v) => !v)}
              >
                {autoPlay ? <Pause size={13} /> : <Play size={13} />}
                Auto
              </button>
              <button className="vn-mini-btn" onClick={() => setShowBacklog(true)}>
                <History size={13} />
                Log
              </button>
              <button className="vn-mini-btn" onClick={() => setShowJump(true)}>
                <List size={13} />
              </button>
              <button
                className="vn-mini-btn"
                onClick={() =>
                  onUpdateSettings({ ...settings, muted: !settings.muted })
                }
                aria-label="Toggle mute"
              >
                {settings.muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {steps.length > 0 ? `${stepIndex + 1}/${steps.length}` : '0/0'}
              </span>
              {isAtEnd && hasNextSection ? (
                <button
                  className="primary-btn"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => onSelectSection(sectionIndex + 1)}
                >
                  Next <ChevronRight size={14} />
                </button>
              ) : (
                <button
                  className="vn-mini-btn active"
                  onClick={handleAdvance}
                  disabled={isAtEnd}
                >
                  <ChevronRight size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Backlog Modal */}
      {showBacklog && (
        <div className="modal-backdrop" onClick={() => setShowBacklog(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Backlog ({stepIndex + 1} lines)</h3>
              <button className="icon-btn" onClick={() => setShowBacklog(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {steps.slice(0, stepIndex + 1).map((st, idx) => (
                <button
                  key={st.id}
                  className={`backlog-item ${idx === stepIndex ? 'current' : ''}`}
                  onClick={() => {
                    setStepIndex(idx);
                    setShowBacklog(false);
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      color: 'var(--accent-gold)',
                      marginBottom: 4,
                    }}
                  >
                    <span>{st.speaker || (st.kind === 'choice' ? 'Choice' : 'Narration')}</span>
                    <span style={{ color: 'var(--text-muted)' }}>#{idx + 1}</span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.5 }}>
                    {st.textRaw}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Section Jump Modal */}
      {showJump && (
        <div className="modal-backdrop" onClick={() => setShowJump(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Jump to Section</h3>
              <button className="icon-btn" onClick={() => setShowJump(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="chapter-list">
                {chapter.sections.map((sec, idx) => (
                  <button
                    key={`${sec.questId}-${idx}`}
                    className={`backlog-item ${idx === sectionIndex ? 'current' : ''}`}
                    onClick={() => {
                      setShowJump(false);
                      onSelectSection(idx);
                    }}
                  >
                    <div style={{ fontSize: 14, fontWeight: 600 }}>
                      {idx + 1}. {sec.name}
                    </div>
                    {sec.spotName && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        {sec.spotName} · {sec.scripts.length} script(s)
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
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reader Settings</h3>
              <button className="icon-btn" onClick={() => setShowSettings(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="setting-row">
                <div>
                  <div className="setting-label">Font Size ({Math.round(settings.textScale * 100)}%)</div>
                  <div className="setting-desc">Scale dialogue text size</div>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={settings.textScale}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, textScale: parseFloat(e.target.value) })
                  }
                />
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">Box Opacity ({Math.round(settings.boxOpacity * 100)}%)</div>
                  <div className="setting-desc">Dialogue box background opacity</div>
                </div>
                <input
                  type="range"
                  min={0.45}
                  max={1}
                  step={0.05}
                  value={settings.boxOpacity}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, boxOpacity: parseFloat(e.target.value) })
                  }
                />
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">Text Speed</div>
                  <div className="setting-desc">Typewriter reveal speed</div>
                </div>
                <select
                  value={settings.speed}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, speed: e.target.value as TextSpeed })
                  }
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 8,
                    padding: '6px 10px',
                  }}
                >
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Fast</option>
                  <option value="instant">Instant</option>
                </select>
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">Master Name</div>
                  <div className="setting-desc">Used for [%1] dialogue references</div>
                </div>
                <input
                  type="text"
                  value={settings.masterName}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, masterName: e.target.value || 'Ritsuka' })
                  }
                  style={{
                    width: 130,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 8,
                    padding: '6px 10px',
                  }}
                />
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">BGM Volume ({Math.round(settings.bgmVolume * 100)}%)</div>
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
                  <div className="setting-label">Screen Orientation</div>
                  <div className="setting-desc">Rotate freely or lock portrait/landscape</div>
                </div>
                <select
                  value={settings.orientationLock}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      orientationLock: e.target.value as OrientationLock,
                    })
                  }
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 8,
                    padding: '6px 10px',
                  }}
                >
                  <option value="auto">Auto</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">Offline Media Cache</div>
                  <div className="setting-desc">
                    Current: {settings.mediaMode}
                  </div>
                </div>
                <button
                  className="icon-btn active"
                  onClick={() => {
                    setShowSettings(false);
                    setShowMediaMgr(true);
                  }}
                >
                  <HardDrive size={15} /> Manage
                </button>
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
