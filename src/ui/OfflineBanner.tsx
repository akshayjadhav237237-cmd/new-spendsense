import React from 'react';

export interface OfflineBannerProps {
  className?: string;
  onRetry?: () => void;
}

/** Local-only app: no network connectivity banner needed. */
export const OfflineBanner: React.FC<OfflineBannerProps> = () => null;

export default OfflineBanner;
