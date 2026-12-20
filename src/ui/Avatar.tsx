import React, { useState } from 'react';
import { cn } from './utils';

export interface AvatarProps extends React.HTMLAttributes<HTMLDivElement> {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

function getInitials(name: string): string {
  if (!name || !name.trim()) return '?';
  const stripped = name.replace(/\([^)]*\)/g, '').trim();
  const source = stripped || name.trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Generate consistent accessible neutral styles based on name string (chroma <= 0.04)
function getAvatarColorClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const palettes = [
    'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] border-[var(--border-subtle)]',
    'bg-[var(--accent-subtle)] text-[var(--accent)] border-[var(--border-subtle)]',
    'bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] text-[var(--text-primary)] border-[var(--border-subtle)]',
    'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)]',
  ];
  const index = Math.abs(hash) % palettes.length;
  return palettes[index];
}

export const Avatar: React.FC<AvatarProps> = ({
  className,
  name,
  src,
  size = 'md',
  ...props
}) => {
  const [imgError, setImgError] = useState(false);
  const initials = getInitials(name);
  const colorClass = getAvatarColorClass(name);

  return (
    <div
      role="img"
      aria-label={name}
      className={cn(
        'relative inline-flex items-center justify-center rounded-full !font-semibold select-none border shrink-0 overflow-hidden',
        {
          'w-8 h-8 type-caption': size === 'sm',
          'w-10 h-10 type-footnote': size === 'md',
          'w-12 h-12 type-body': size === 'lg',
          'w-14 h-14 type-title': size === 'xl',
        },
        colorClass,
        className
      )}
      {...props}
    >
      {src && !imgError ? (
        <img
          src={src}
          alt={name}
          onError={() => setImgError(true)}
          className="w-full h-full object-cover rounded-full"
        />
      ) : (
        <span>{initials}</span>
      )}
    </div>
  );
};
