import { useState } from 'react';

interface StudentAvatarProps {
  name: string;
  photoUrl?: string;
  sizeClass?: string;
  textClass?: string;
  roundedClass?: string;
}

export function normalizeSafePhotoUrl(raw?: string): string {
  const val = (raw ?? '').trim();
  if (!val || val === '-') return '';

  // Allow safe inline base64 images
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(val)) {
    return val;
  }

  // Convert Google Drive file links to direct lh3 image URLs
  const driveFileMatch = val.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveFileMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}=s240`;
  }
  const driveOpenMatch = val.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveOpenMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveOpenMatch[1]}=s240`;
  }

  // Allow only https:// URLs
  if (val.startsWith('https://')) {
    return val;
  }
  return '';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function StudentAvatar({
  name,
  photoUrl,
  sizeClass = 'w-11 h-11',
  textClass = 'text-xs',
  roundedClass = 'rounded-full',
}: StudentAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = normalizeSafePhotoUrl(photoUrl);

  if (safeSrc && !imgFailed) {
    return (
      <img
        src={safeSrc}
        alt={`Foto ${name}`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} ${roundedClass} object-cover bg-slate-100 border border-slate-200 shrink-0`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${sizeClass} ${roundedClass} ${textClass} bg-teal-50 text-teal-800 border border-teal-200/80 font-extrabold flex items-center justify-center shrink-0 select-none`}
    >
      {getInitials(name)}
    </div>
  );
}
