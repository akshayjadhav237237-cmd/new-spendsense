/**
 * SpendSense v2 - Glass Surface React Components
 */

import React, { forwardRef } from 'react';
import { getGlassClass, type GlassVariant } from './styles';

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  specular?: boolean;
  scrim?: boolean;
  interactive?: boolean;
  children?: React.ReactNode;
}

export const GlassCard = forwardRef<HTMLDivElement, GlassCardProps>(
  ({ specular = true, scrim = false, interactive = false, className = '', children, ...props }, ref) => {
    const glassClass = getGlassClass('card', {
      specular,
      scrim,
      className: `${interactive ? 'interactive' : ''} ${className}`.trim(),
    });

    return (
      <div ref={ref} className={glassClass} {...props}>
        {children}
      </div>
    );
  }
);
GlassCard.displayName = 'GlassCard';

export interface GlassHeaderProps extends React.HTMLAttributes<HTMLElement> {
  specular?: boolean;
  scrim?: boolean;
  children?: React.ReactNode;
}

export const GlassHeader = forwardRef<HTMLElement, GlassHeaderProps>(
  ({ specular = false, scrim = false, className = '', children, ...props }, ref) => {
    const glassClass = getGlassClass('header', {
      specular,
      scrim,
      className,
    });

    return (
      <header ref={ref} className={glassClass} {...props}>
        {children}
      </header>
    );
  }
);
GlassHeader.displayName = 'GlassHeader';

export interface GlassElevatedProps extends React.HTMLAttributes<HTMLDivElement> {
  specular?: boolean;
  scrim?: boolean;
  children?: React.ReactNode;
}

export const GlassElevated = forwardRef<HTMLDivElement, GlassElevatedProps>(
  ({ specular = true, scrim = true, className = '', children, ...props }, ref) => {
    const glassClass = getGlassClass('elevated', {
      specular,
      scrim,
      className,
    });

    return (
      <div ref={ref} className={glassClass} {...props}>
        {children}
      </div>
    );
  }
);
GlassElevated.displayName = 'GlassElevated';

export interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: GlassVariant;
  specular?: boolean;
  scrim?: boolean;
  children?: React.ReactNode;
}

export const GlassSurface = forwardRef<HTMLDivElement, GlassSurfaceProps>(
  ({ variant = 'base', specular = true, scrim = false, className = '', children, ...props }, ref) => {
    const glassClass = getGlassClass(variant, {
      specular,
      scrim,
      className,
    });

    return (
      <div ref={ref} className={glassClass} {...props}>
        {children}
      </div>
    );
  }
);
GlassSurface.displayName = 'GlassSurface';
