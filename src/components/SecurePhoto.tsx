import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { fetchAuthenticatedPhotoUrl } from '../lib/api';

interface SecurePhotoProps {
  photoUrl: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

/**
 * Loads access-controlled attendance photographs via Bearer-authenticated fetch
 * and revokes object URLs cleanly on unmount.
 */
export function SecurePhoto({ photoUrl, alt, className = '', fallbackLabel }: SecurePhotoProps) {
  const [src, setSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';

    if (!photoUrl) {
      setSrc('');
      setFailed(false);
      return;
    }

    setFailed(false);
    fetchAuthenticatedPhotoUrl(photoUrl)
      .then((url) => {
        if (!active) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrc(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoUrl]);

  if (!photoUrl || failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#FFF8EF] text-[#F7941D] border border-orange-100 ${className}`}
        aria-label={alt}
      >
        <Camera className="w-4 h-4 opacity-70" />
        {fallbackLabel && <span className="text-[11px] font-medium mt-1">{fallbackLabel}</span>}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
