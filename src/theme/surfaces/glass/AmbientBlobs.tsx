/**
 * SpendSense v2.2.0 - Ambient Background
 * Subtle neutral luminance gradient behind glass for frosted depth.
 * Strictly zero colored blobs.
 */

import React from 'react';

export interface AmbientBlobsProps {
  className?: string;
  style?: React.CSSProperties;
}

export const AmbientBlobs: React.FC<AmbientBlobsProps> = ({ className = '', style }) => {
  return (
    <div
      className={`fixed inset-0 pointer-events-none overflow-hidden select-none z-0 ${className}`}
      aria-hidden="true"
      style={style}
    >
      <div className="absolute inset-0 bg-[var(--bg-base)]" />
    </div>
  );
};

export default AmbientBlobs;
