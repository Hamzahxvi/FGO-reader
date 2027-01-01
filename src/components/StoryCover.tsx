import React, { useEffect, useRef, useState } from 'react';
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
  const initialSync = getCachedImageUrlSync(bannerUrl);
  const [src, setSrc] = useState<string | null>(initialSync);
  const [failed, setFailed] = useState(false);
  const holderRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncHit = getCachedImageUrlSync(bannerUrl);
    if (syncHit) {
      setSrc(syncHit);
      setFailed(false);
      return;
    }

    setSrc(null);
    setFailed(false);
    if (!bannerUrl) return;

    let cancelled = false;
    const loadRemote = () => {
      resolveAndPreloadImage(bannerUrl).then((uri) => {
        if (cancelled) return;
        if (uri) setSrc(uri);
        else setFailed(true);
      });
    };

    const el = holderRef.current;
    if (el && typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io.disconnect();
            loadRemote();
          }
        },
        { rootMargin: '140px' }
      );
      io.observe(el);
      return () => {
        cancelled = true;
        io.disconnect();
      };
    }

    loadRemote();
    return () => {
      cancelled = true;
    };
  }, [bannerUrl]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        className={className}
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div ref={holderRef} className={`cover-fallback ${className ?? ''}`} aria-hidden="true">
      <AppLogo size={fallbackSize} />
    </div>
  );
};
