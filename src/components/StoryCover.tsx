import React, { useEffect, useState } from 'react';
import { resolveBannerUrl, toJpFallbackUrl } from '../lib/fgoParser';
import { resolveAndCacheThumbnail } from '../lib/mediaCache';
import { AppLogo } from './AppLogo';

interface StoryCoverProps {
  bannerUrl?: string;
  alt: string;
  className?: string;
}

export const StoryCover: React.FC<StoryCoverProps> = ({ bannerUrl, alt, className }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const resolved = resolveBannerUrl(bannerUrl);
    if (!resolved) {
      setSrc(null);
      return;
    }
    resolveAndCacheThumbnail(resolved).then((uri) => {
      if (!cancelled) setSrc(uri);
    });
    return () => {
      cancelled = true;
    };
  }, [bannerUrl]);

  if (!src || failed) {
    return (
      <div className={`cover-fallback ${className ?? ''}`} aria-hidden="true">
        <AppLogo size={34} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      onError={(e) => {
        const el = e.currentTarget;
        const jp = toJpFallbackUrl(src);
        if (el.dataset.triedJp !== '1' && jp && jp !== src) {
          el.dataset.triedJp = '1';
          el.src = jp;
        } else {
          setFailed(true);
        }
      }}
    />
  );
};
