import {useEffect, useState} from 'react';
import {BRAND_NAME} from '../data/catalog';

interface ResilientImageProps {
  src: string;
  alt: string;
  title?: string;
  className?: string;
  loading?: 'eager' | 'lazy';
}

export function ResilientImage({
  src,
  alt,
  title,
  className = '',
  loading = 'lazy',
}: ResilientImageProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (hasError) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F9E6DF] via-[#F5DDD4] to-[#EED0C5] text-[#8C5A2B] p-6 text-center select-none ${className}`}
      >
        <svg
          width="40"
          height="40"
          viewBox="0 0 40 40"
          fill="none"
          aria-hidden="true"
          className="mb-3 opacity-80"
        >
          <path
            d="M20 4L34 20L20 36L6 20L20 4Z"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M20 11L27 20L20 29L13 20L20 11Z"
            stroke="currentColor"
            strokeWidth="1"
            strokeOpacity="0.65"
          />
        </svg>
        <span className="font-display text-lg text-[#522B14] tracking-wide">
          {title ?? BRAND_NAME}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
