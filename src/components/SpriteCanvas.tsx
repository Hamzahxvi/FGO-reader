import React, { useEffect, useRef, useState } from 'react';
import type { FigureMeta } from '../types';

const STANDARD_SHEET_SIZE = 1024;
const STANDARD_FACE_SIZE = 256;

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

/**
 * Computes the standing body crop height from an Atlas Academy CharaFigure sheet.
 * Matches fatecafe.com/leitor (`parseScript.js` Ie/R0):
 * - Standard 1024-wide sheets store the body in the top 1024x768 region and the
 *   first row of 256x256 expression tiles at y=768..1024 (with additional rows below 1024).
 * - Non-256 face sheets store the body in the top 1024x1024 region and face pages starting at y=1024.
 */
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

/**
 * Computes the source rectangle in `{figureId}_merged.png` for a 1-indexed FGO
 * expression face (`[charaFace code N]`) and its destination `(faceX, faceY)` on the body.
 */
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
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);

  // Load sprite sheet image (falling back to non-merged PNG if merged fails)
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setLoadedImg(null);

    const img = new Image();
    img.decoding = 'async';

    let triedFallback = false;
    img.onload = () => {
      if (!cancelled) setLoadedImg(img);
    };
    img.onerror = () => {
      if (cancelled) return;
      if (!triedFallback && fallbackSrc && fallbackSrc !== src) {
        triedFallback = true;
        img.src = fallbackSrc;
      } else {
        setFailed(true);
      }
    };
    img.src = src;

    return () => {
      cancelled = true;
      img.onload = null;
      img.onerror = null;
    };
  }, [src, fallbackSrc]);

  // Composite cropped body + active expression face tile onto canvas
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

    // 1. Draw ONLY the standing body region (never the expression grid below)
    ctx.drawImage(loadedImg, 0, 0, nw, bodyHeight, 0, 0, nw, bodyHeight);

    // 2. Composite the active expression face tile at (faceX, faceY)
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
        transition: 'opacity 0.18s ease',
      }}
    />
  );
};
