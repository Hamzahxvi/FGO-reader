import React, { useEffect, useState } from 'react';
import { getCachedImageUrlSync, resolveAndPreloadImage } from '../lib/imageCache';
import { AppLogo } from './AppLogo';

interface StoryCoverProps {
  bannerUrl?: string;
  alt: string;
  className?: string;
  fallbackSize?: number;
}

export const StoryCover: React.FC<StoryCoverProps> = ({
  bannerUrl,
  alt,
  className,
  fallbackSize = 28,
}) => {
  const [src, setSrc] = useState<string | null>(() => getCachedImageUrlSync(bannerUrl));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const syncHit = getCachedImageUrlSync(bannerUrl);
    if (syncHit) {
      setSrc(syncHit);
      setFailed(false);
      return;
    }

    setFailed(false);
    resolveAndPreloadImage(bannerUrl).then((uri) => {
      if (cancelled) return;
      if (uri) {
        setSrc(uri);
      } else {
        setFailed(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [bannerUrl]);

  if (!src || failed) {
    return (
      <div className={`cover-fallback ${className ?? ''}`} aria-hidden="true">
        <AppLogo size={fallbackSize} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      className={className}
      onError={() => setFailed(true)}
    />
  );
};
