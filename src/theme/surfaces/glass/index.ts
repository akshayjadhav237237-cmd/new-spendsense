/**
 * SpendSense v2 - Liquid Glass Surface Theme Module
 *
 * Implements the default liquid glass design system tokens, classes, ambient blobs,
 * and high-contrast WCAG AA accessible surfaces.
 */

// Import CSS stylesheets for side-effect bundling
import './glass.css';
import './blobs.css';

// Re-export tokens
export * from './tokens';

// Re-export blobs configuration and types
export * from './blobs';

// Re-export styling utilities and class maps
export * from './styles';

// Re-export React components
export * from './AmbientBlobs';
export * from './components';
