/**
 * Photos the camera plugin leaves behind.
 *
 * Taking a photo writes the full-size original to the app's own Pictures folder, and picking one
 * from the gallery makes a copy in the cache. The receipt is saved separately, so both must go.
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';

const IMAGE_FILE = /\.(jpe?g|png|webp|heic)$/i;

/** file:// URI of a captured photo, or null when the location isn't one the camera plugin owns. */
export function capturedPhotoUri(location: unknown): string | null {
  if (typeof location !== 'string') return null;
  const path = location.replace(/^https?:\/\/[^/]+\/_capacitor_file_/, '').replace(/^file:\/\//, '').split(/[?#]/)[0];
  if (!path.startsWith('/') || path.split('/').includes('..') || !IMAGE_FILE.test(path)) return null;
  const isOwned = /\/Android\/data\/[^/]+\/files\/Pictures\/[^/]+$/.test(path) || /\/cache\/[^/]+$/.test(path);
  if (!isOwned) return null;
  try {
    return `file://${decodeURIComponent(path)}`;
  } catch {
    return `file://${path}`;
  }
}

/** Deletes the camera's own copy of a photo once it has been saved or thrown away. */
export async function discardCapturedPhoto(location: unknown): Promise<void> {
  const uri = capturedPhotoUri(location);
  if (!uri || !Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.deleteFile({ path: uri });
  } catch {
    // Already gone; sweepCapturedPhotos() catches anything left at the next start
  }
}

/** Deletes photos left behind by earlier sessions. Newer files may still be in use. */
export async function sweepCapturedPhotos(olderThan: number): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 0;
  let removed = 0;
  for (const place of [
    { path: 'Pictures', directory: Directory.External },
    { path: '', directory: Directory.Cache },
  ]) {
    try {
      const { files } = await Filesystem.readdir(place);
      for (const file of files) {
        if (file.type !== 'file' || !IMAGE_FILE.test(file.name) || (file.mtime || 0) >= olderThan) continue;
        try {
          await Filesystem.deleteFile({ path: place.path ? `${place.path}/${file.name}` : file.name, directory: place.directory });
          removed++;
        } catch {
          // Try again next time
        }
      }
    } catch {
      // The folder may not exist
    }
  }
  return removed;
}
