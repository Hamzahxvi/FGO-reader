import React, { useEffect, useRef, useState } from 'react';
import { Download, HardDrive, Music, Trash2, X, CheckCircle2, Image as ImageIcon } from 'lucide-react';
import type { ChapterMeta, MediaMode } from '../types';
import { loadChunk } from '../lib/storyStore';
import { extractMediaAssetsFromScripts } from '../lib/fgoParser';
import {
  clearAllMediaCache,
  downloadChapterMedia,
  formatBytes,
  getCacheStats,
  type DownloadProgress,
} from '../lib/mediaCache';

interface MediaManagerModalProps {
  chapter?: ChapterMeta | null;
  mediaMode: MediaMode;
  onChangeMediaMode: (mode: MediaMode) => void;
  onClose: () => void;
}

export const MediaManagerModal: React.FC<MediaManagerModalProps> = ({
  chapter,
  mediaMode,
  onChangeMediaMode,
  onClose,
}) => {
  const [stats, setStats] = useState(() => getCacheStats());
  const [includeBgm, setIncludeBgm] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [assetCounts, setAssetCounts] = useState<{
    bgs: number;
    figs: number;
    bgms: number;
    bgUrls: string[];
    figUrls: string[];
    bgmUrls: string[];
  } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!chapter) return;
    let cancelled = false;
    setScanning(true);
    loadChunk(chapter.chunk)
      .then((chunk) => {
        if (cancelled) return;
        const scripts: Array<{ region: string; text: string }> = [];
        for (const sec of chapter.sections) {
          for (const sid of sec.scripts) {
            const entry = chunk[sid];
            if (entry) scripts.push({ region: entry.r, text: entry.t });
          }
        }
        const extracted = extractMediaAssetsFromScripts(scripts);
        setAssetCounts({
          bgs: extracted.backgrounds.length,
          figs: extracted.figures.length,
          bgms: extracted.bgms.length,
          bgUrls: extracted.backgrounds,
          figUrls: extracted.figures,
          bgmUrls: extracted.bgms,
        });
      })
      .finally(() => {
        if (!cancelled) setScanning(false);
      });
    return () => {
      cancelled = true;
    };
  }, [chapter]);

  const handleDownload = async () => {
    if (!chapter || !assetCounts) return;
    const urls = [
      ...assetCounts.bgUrls,
      ...assetCounts.figUrls,
      ...(includeBgm ? assetCounts.bgmUrls : []),
    ];
    if (urls.length === 0) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setProgress({ completed: 0, total: urls.length, bytes: 0, failed: 0 });

    await downloadChapterMedia(
      chapter.id,
      chapter.name,
      urls,
      (p) => setProgress({ ...p }),
      controller.signal
    );

    setDownloading(false);
    setStats(getCacheStats());
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setDownloading(false);
  };

  const handleClear = async () => {
    await clearAllMediaCache();
    setStats(getCacheStats());
    setProgress(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HardDrive size={18} color="#d4a373" />
            <h3>Offline Media Manager</h3>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 0, lineHeight: 1.5 }}>
            All FGO story text is bundled 100% offline inside the app. Download optional
            backgrounds, character sprites, and BGM to Android local storage for offline visual
            novel playback.
          </p>

          {/* Media mode toggle */}
          <div className="setting-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div>
              <div className="setting-label">Media Playback Mode</div>
              <div className="setting-desc">Control how sprites, backgrounds, and BGM load</div>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              {(
                [
                  ['online-fallback', 'Cache + Online'],
                  ['cached-only', 'Offline Only'],
                  ['text-only', 'Text Only'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  className={`tab-pill ${mediaMode === mode ? 'active' : ''}`}
                  style={{ flex: 1, textAlign: 'center', padding: '8px 6px', fontSize: 12 }}
                  onClick={() => onChangeMediaMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Current chapter download card */}
          {chapter && (
            <div
              style={{
                marginTop: 14,
                padding: 14,
                borderRadius: 12,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{chapter.name}</div>
              {scanning ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Scanning chapter scripts for media assets...
                </div>
              ) : assetCounts ? (
                <>
                  <div
                    style={{
                      display: 'flex',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginBottom: 12,
                    }}
                  >
                    <span className="badge">
                      <ImageIcon size={12} /> {assetCounts.bgs} backgrounds
                    </span>
                    <span className="badge">
                      <ImageIcon size={12} /> {assetCounts.figs} sprites
                    </span>
                    <span className="badge">
                      <Music size={12} /> {assetCounts.bgms} BGMs
                    </span>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 13,
                      color: 'var(--text-secondary)',
                      marginBottom: 12,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={includeBgm}
                      onChange={(e) => setIncludeBgm(e.target.checked)}
                      disabled={downloading}
                    />
                    Include BGM audio tracks (larger download)
                  </label>

                  {progress && (
                    <div style={{ marginBottom: 12 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 12,
                          color: 'var(--text-secondary)',
                          marginBottom: 6,
                        }}
                      >
                        <span>
                          {progress.completed} / {progress.total} assets (
                          {formatBytes(progress.bytes)})
                        </span>
                        {progress.failed > 0 && (
                          <span style={{ color: 'var(--danger)' }}>
                            {progress.failed} skipped
                          </span>
                        )}
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.round((progress.completed / Math.max(1, progress.total)) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8 }}>
                    {!downloading ? (
                      <button
                        className="primary-btn"
                        style={{ flex: 1 }}
                        onClick={handleDownload}
                      >
                        <Download size={16} />
                        Download Chapter Media
                      </button>
                    ) : (
                      <button
                        className="danger-btn"
                        style={{ flex: 1 }}
                        onClick={handleCancel}
                      >
                        Cancel Download
                      </button>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}

          {/* Storage summary */}
          <div style={{ marginTop: 18 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>Local Media Storage</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  {stats.totalAssets} cached files · {formatBytes(stats.totalBytes)}
                </div>
              </div>
              {stats.totalAssets > 0 && (
                <button className="danger-btn" onClick={handleClear}>
                  <Trash2 size={14} /> Clear All
                </button>
              )}
            </div>

            {stats.chapters.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px 0' }}>
                No chapter media downloaded yet. Open any chapter to cache its assets for offline
                viewing.
              </div>
            ) : (
              <div className="chapter-list">
                {stats.chapters.map((c) => (
                  <div
                    key={c.chapterId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <CheckCircle2 size={15} color="#8ab88a" />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>{c.chapterName}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {c.urls.length} files · {formatBytes(c.bytes)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
