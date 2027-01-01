import React, { useEffect, useRef, useState } from 'react';
import type { FigureMeta } from '../types';
import { toJpFallbackUrl } from '../lib/fgoParser';

const STANDARD_SHEET_SIZE = 1024;
const STANDARD_FACE_SIZE = 256;

// Module-level image cache so sprite swaps & expression changes draw in 0ms without flashing
const loadedImageCache = new Map<string, HTMLImageElement>();

export function preloadImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  const cached = loadedImageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      loadedImageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

interface SpriteCanvasProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  face: number;
  meta?: FigureMeta;
  className?: string;
}

function getFaceDimensions(meta?: FigureMeta): { width: number; height: number } {
  if (meta?.faceSizeRect && meta.faceSizeRect.length >= 2) {
    return { width: meta.faceSizeRect[0], height: meta.faceSizeRect[1] };
  }
  const size = meta?.faceSize ?? STANDARD_FACE_SIZE;
  return { width: size, height: size };
}

function getBodyCropHeight(
  naturalWidth: number,
  naturalHeight: number,
  meta?: FigureMeta
): { baseHeight: number; bodyHeight: number } {
  const baseHeight = Math.min(naturalWidth, naturalHeight);
  const { height: faceH } = getFaceDimensions(meta);

  if (naturalWidth === STANDARD_SHEET_SIZE && naturalHeight >= STANDARD_SHEET_SIZE) {
    if (!meta || faceH === STANDARD_FACE_SIZE) {
      return { baseHeight: STANDARD_SHEET_SIZE, bodyHeight: STANDARD_SHEET_SIZE - STANDARD_FACE_SIZE };
    }
    return { baseHeight: STANDARD_SHEET_SIZE, bodyHeight: STANDARD_SHEET_SIZE };
  }

  return { baseHeight, bodyHeight: baseHeight };
}

function getFaceCompositeRect(
  meta: FigureMeta | undefined,
  face: number,
  baseHeight: number,
  naturalHeight: number
): { sx: number; sy: number; dx: number; dy: number; w: number; h: number } | null {
  if (!meta || face <= 0) return null;
  if (typeof meta.faceX !== 'number' || typeof meta.faceY !== 'number') return null;

  const idx = face - 1;
  const { width: faceW, height: faceH } = getFaceDimensions(meta);
  const cols = Math.max(1, Math.floor(STANDARD_SHEET_SIZE / faceW));
  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const page = Math.floor(row / cols);
  const rowInPage = row % cols;

  const gridStartY =
    faceH === STANDARD_FACE_SIZE && baseHeight === STANDARD_SHEET_SIZE
      ? STANDARD_SHEET_SIZE - STANDARD_FACE_SIZE
      : baseHeight;

  const sx = col * faceW;
  const sy =
    faceH === STANDARD_FACE_SIZE && baseHeight === STANDARD_SHEET_SIZE
      ? gridStartY + STANDARD_FACE_SIZE * row
      : gridStartY + STANDARD_SHEET_SIZE * page + rowInPage * faceH;

  if (sy + faceH > naturalHeight) return null;

  return {
    sx,
    sy,
    dx: meta.faceX,
    dy: meta.faceY,
    w: faceW,
    h: faceH,
  };
}

export const SpriteCanvas: React.FC<SpriteCanvasProps> = ({
  src,
  fallbackSrc,
  alt,
  face,
  meta,
  className,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(() => {
    const c = loadedImageCache.get(src);
    return c && c.complete && c.naturalWidth > 0 ? c : null;
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    const cached = loadedImageCache.get(src);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      setLoadedImg(cached);
      return;
    }

    const candidates = Array.from(
      new Set(
        [src, toJpFallbackUrl(src), fallbackSrc, toJpFallbackUrl(fallbackSrc ?? null)].filter(
          (u): u is string => Boolean(u)
        )
      )
    );

    (async () => {
      for (const url of candidates) {
        if (cancelled) return;
        const img = await preloadImage(url);
        if (cancelled) return;
        if (img) {
          loadedImageCache.set(src, img);
          setLoadedImg(img);
          return;
        }
      }
      if (!cancelled) setFailed(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [src, fallbackSrc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg) return;

    const nw = loadedImg.naturalWidth;
    const nh = loadedImg.naturalHeight;
    if (nw <= 0 || nh <= 0) return;

    const { baseHeight, bodyHeight } = getBodyCropHeight(nw, nh, meta);
    if (canvas.width !== nw || canvas.height !== bodyHeight) {
      canvas.width = nw;
      canvas.height = bodyHeight;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, nw, bodyHeight);
    ctx.drawImage(loadedImg, 0, 0, nw, bodyHeight, 0, 0, nw, bodyHeight);

    const faceRect = getFaceCompositeRect(meta, face, baseHeight, nh);
    if (faceRect) {
      ctx.drawImage(
        loadedImg,
        faceRect.sx,
        faceRect.sy,
        faceRect.w,
        faceRect.h,
        faceRect.dx,
        faceRect.dy,
        faceRect.w,
        faceRect.h
      );
    }
  }, [loadedImg, face, meta]);

  if (failed) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-label={alt}
      className={className}
      style={{
        opacity: loadedImg ? 1 : 0,
        transition: 'opacity 0.14s ease',
      }}
    />
  );
};
