import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, HardDrive, Image as ImageIcon, Music, Trash2, X } from 'lucide-react';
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
      <div className="modal-card glass glass-text" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HardDrive size={16} color="var(--ink-primary)" />
            <h3>Offline media cache</h3>
          </div>
          <button className="glass-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <p style={{ fontSize: 13, color: 'var(--ink-secondary)', margin: 0, lineHeight: 1.5 }}>
            All FGO story text is bundled offline inside the app. Cache chapter backgrounds,
            character sprites, and BGM locally for full offline playback.
          </p>

          <div className="modal-group">
            <div className="setting-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div>
                <div className="setting-label">Media playback mode</div>
                <div className="setting-desc">Control how sprites, backgrounds, and BGM load</div>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                {(
                  [
                    ['online-fallback', 'Cache + Online'],
                    ['cached-only', 'Offline only'],
                    ['text-only', 'Text only'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    className={`arc-pill ${mediaMode === mode ? 'active' : ''}`}
                    style={{ flex: 1, textAlign: 'center' }}
                    onClick={() => onChangeMediaMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {chapter && (
            <div className="content-card" style={{ cursor: 'default' }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>{chapter.name}</div>
              {scanning ? (
                <div style={{ fontSize: 12, color: 'var(--label-2)' }}>
                  Scanning chapter scripts for media assets...
                </div>
              ) : assetCounts ? (
                <>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                    <span className="meta-pill">
                      <ImageIcon size={12} /> {assetCounts.bgs} backgrounds
                    </span>
                    <span className="meta-pill">
                      <ImageIcon size={12} /> {assetCounts.figs} sprites
                    </span>
                    <span className="meta-pill">
                      <Music size={12} /> {assetCounts.bgms} BGMs
                    </span>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      fontSize: 13,
                      color: 'var(--label-2)',
                      marginBottom: 12,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={includeBgm}
                      onChange={(e) => setIncludeBgm(e.target.checked)}
                      disabled={downloading}
                    />
                    Include BGM audio tracks
                  </label>

                  {progress && (
                    <div style={{ marginBottom: 12 }}>
                      <div
                        className="tnum"
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: 12,
                          color: 'var(--label-2)',
                          marginBottom: 6,
                        }}
                      >
                        <span>
                          {progress.completed} / {progress.total} files ({formatBytes(progress.bytes)})
                        </span>
                        {progress.failed > 0 && (
                          <span style={{ color: 'var(--sys-red)' }}>{progress.failed} skipped</span>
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

                  {!downloading ? (
                    <button
                      className="primary-btn"
                      style={{ width: '100%' }}
                      onClick={handleDownload}
                    >
                      <Download size={15} />
                      Download chapter media
                    </button>
                  ) : (
                    <button
                      className="destructive-btn"
                      style={{ width: '100%' }}
                      onClick={handleCancel}
                    >
                      Cancel download
                    </button>
                  )}
                </>
              ) : null}
            </div>
          )}

          <div className="modal-group">
            <div className="setting-row">
              <div>
                <div className="setting-label">Local media storage</div>
                <div className="setting-desc tnum">
                  {stats.totalAssets} cached files · {formatBytes(stats.totalBytes)}
                </div>
              </div>
              {stats.totalAssets > 0 && (
                <button className="destructive-btn" onClick={handleClear}>
                  <Trash2 size={14} /> Clear all
                </button>
              )}
            </div>

            {stats.chapters.map((c) => (
              <div key={c.chapterId} className="setting-row">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle2 size={15} color="var(--sys-green)" />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--label)' }}>
                      {c.chapterName}
                    </div>
                    <div className="tnum" style={{ fontSize: 12, color: 'var(--label-2)' }}>
                      {c.urls.length} files · {formatBytes(c.bytes)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
