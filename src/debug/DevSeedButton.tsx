/**
 * SpendSense - Debug Seed Button
 * Floating action button — DEV only. Calls runDevSeed() on press.
 * Excluded from release builds via import.meta.env.DEV guard in App.tsx.
 */

import React, { useState, useEffect } from 'react';
import { runDevSeed } from './DevSeeder';

export const DevSeedButton: React.FC = () => {
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      (window as any).__seedDevData = runDevSeed;
    }
  }, []);

  const handleSeed = async () => {
    if (status === 'running') return;
    setStatus('running');
    try {
      await runDevSeed();
      setStatus('done');
      setTimeout(() => setStatus('idle'), 4000);
    } catch (err) {
      console.error('[DevSeedButton] Seed failed:', err);
      setStatus('error');
      setTimeout(() => setStatus('idle'), 4000);
    }
  };

  const labels: Record<typeof status, string> = {
    idle:    'Seed DB',
    running: 'Seeding...',
    done:    'Done',
    error:   'Error',
  };

  const colors: Record<typeof status, string> = {
    idle:    'var(--accent)',
    running: 'var(--semantic-warning)',
    done:    'var(--semantic-success)',
    error:   'var(--semantic-expense)',
  };

  return (
    <button
      id="dev-seed-btn"
      onClick={handleSeed}
      disabled={status === 'running'}
      style={{
        position: 'fixed',
        bottom: '90px',
        right: '16px',
        zIndex: 9999,
        background: colors[status],
        color: 'var(--accent-foreground)',
        border: 'none',
        borderRadius: '24px',
        padding: '10px 18px',
        minHeight: '44px',
        minWidth: '44px',
        fontSize: '13px',
        fontWeight: 700,
        fontFamily: 'monospace',
        cursor: status === 'running' ? 'not-allowed' : 'pointer',
        boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
        opacity: status === 'running' ? 0.8 : 1,
        letterSpacing: '0.02em',
        transition: 'background 0.2s, opacity 0.2s',
      }}
    >
      {labels[status]}
    </button>
  );
};
