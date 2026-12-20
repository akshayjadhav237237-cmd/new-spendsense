/**
 * How category buttons look: icon with name (compact), or icon only.
 * Kept on the device; changing it updates every open screen.
 */

import { useEffect, useState } from 'react';

export type CategoryStyle = 'compact' | 'icons';

const KEY = 'spendsense_category_style';
const EVENT = 'spendsense:category-style';

export function getCategoryStyle(): CategoryStyle {
  try {
    return localStorage.getItem(KEY) === 'icons' ? 'icons' : 'compact';
  } catch {
    return 'compact';
  }
}

export function setCategoryStyle(style: CategoryStyle): void {
  try {
    localStorage.setItem(KEY, style);
  } catch {
    // Private mode or storage full: the choice just won't stick.
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function useCategoryStyle(): CategoryStyle {
  const [style, setStyle] = useState<CategoryStyle>(getCategoryStyle);
  useEffect(() => {
    const update = () => setStyle(getCategoryStyle());
    window.addEventListener(EVENT, update);
    return () => window.removeEventListener(EVENT, update);
  }, []);
  return style;
}
