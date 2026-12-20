import React from 'react';
import { cn } from './utils';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'rectangular' | 'circular' | 'rounded';
}

export interface SkeletonTextProps extends React.HTMLAttributes<HTMLDivElement> {
  lines?: number;
  lastLineWidth?: string;
}

export interface SkeletonAvatarProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const BaseSkeleton: React.FC<SkeletonProps> = ({
  className,
  variant = 'rounded',
  ...props
}) => {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse bg-[color-mix(in_oklab,var(--text-primary)_6%,transparent)] select-none overflow-hidden relative',
        {
          'rounded-full': variant === 'circular',
          'rounded-[16px]': variant === 'rounded',
          'rounded-none': variant === 'rectangular',
        },
        className
      )}
      {...props}
    />
  );
};

const SkeletonText: React.FC<SkeletonTextProps> = ({
  className,
  lines = 3,
  lastLineWidth = '60%',
  ...props
}) => {
  return (
    <div className={cn('w-full flex flex-col gap-2', className)} {...props}>
      {Array.from({ length: lines }).map((_, i) => (
        <BaseSkeleton
          key={i}
          className="h-3.5 w-full rounded-md"
          style={i === lines - 1 && lines > 1 ? { width: lastLineWidth } : undefined}
        />
      ))}
    </div>
  );
};

const SkeletonAvatar: React.FC<SkeletonAvatarProps> = ({
  className,
  size = 'md',
  ...props
}) => {
  return (
    <BaseSkeleton
      variant="circular"
      className={cn(
        {
          'w-8 h-8': size === 'sm',
          'w-10 h-10': size === 'md',
          'w-12 h-12': size === 'lg',
          'w-14 h-14': size === 'xl',
        },
        className
      )}
      {...props}
    />
  );
};

const SkeletonCard: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => {
  return (
    <div
      className={cn(
        'w-full p-4 rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex flex-col gap-3',
        className
      )}
      {...props}
    >
      <div className="flex items-center gap-3">
        <SkeletonAvatar size="md" />
        <div className="flex-1 flex flex-col gap-1.5">
          <BaseSkeleton className="h-4 w-1/3 rounded-md" />
          <BaseSkeleton className="h-3 w-1/2 rounded-md" />
        </div>
      </div>
      <BaseSkeleton className="h-8 w-2/5 rounded-lg mt-1" />
      <BaseSkeleton className="h-2 w-full rounded-full" />
    </div>
  );
};

export const Skeleton = Object.assign(BaseSkeleton, {
  Text: SkeletonText,
  Avatar: SkeletonAvatar,
  Card: SkeletonCard,
});
