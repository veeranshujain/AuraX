import { useEffect, useMemo, useState } from 'react';

export const STANDARD_SHELF_BOOK_AR = 474 / 900; // Original tall vertical AuraX book proportion
export const PROCEDURAL_COVER_AR = STANDARD_SHELF_BOOK_AR;
export const PROCEDURAL_SPINE_AR = 142 / 840;
export const DEFAULT_UPLOADED_COVER_AR = STANDARD_SHELF_BOOK_AR;
export const MIN_BOOK_COVER_AR = 0.48;
export const MAX_BOOK_COVER_AR = 0.56;

export interface ShelfBookDimensions {
  bookW: number;
  bookH: number;
  spineW: number;
  coverAr: number;
  isCustomCover: boolean;
}

const ratioMemoryCache = new Map<string, number>();
const pendingRatioPromises = new Map<string, Promise<number | null>>();

export function clampBookCoverRatio(rawRatio: number): number {
  if (!Number.isFinite(rawRatio) || rawRatio <= 0) {
    return STANDARD_SHELF_BOOK_AR;
  }
  return Math.max(MIN_BOOK_COVER_AR, Math.min(MAX_BOOK_COVER_AR, rawRatio));
}

function measureImageAspectRatio(url: string): Promise<number | null> {
  const cleanUrl = url.trim();
  if (!cleanUrl) return Promise.resolve(null);
  const cached = ratioMemoryCache.get(cleanUrl);
  if (cached !== undefined) return Promise.resolve(cached);

  const existing = pendingRatioPromises.get(cleanUrl);
  if (existing) return existing;

  const promise = new Promise<number | null>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        const clamped = clampBookCoverRatio(img.naturalWidth / img.naturalHeight);
        ratioMemoryCache.set(cleanUrl, clamped);
        resolve(clamped);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = cleanUrl;
  }).finally(() => {
    pendingRatioPromises.delete(cleanUrl);
  });

  pendingRatioPromises.set(cleanUrl, promise);
  return promise;
}

export function getBookCoverAspectRatio(
  coverImageUrl: string | undefined,
  ratios?: Record<string, number>,
): number {
  const clean = coverImageUrl?.trim();
  if (!clean) return STANDARD_SHELF_BOOK_AR;
  if (ratios && typeof ratios[clean] === 'number') {
    return STANDARD_SHELF_BOOK_AR;
  }
  return STANDARD_SHELF_BOOK_AR;
}

/**
 * Computes strictly uniform hardcover 3D shelf book dimensions across every edition.
 * All editions share identical bookW, bookH, and spineW so bottom shelf alignment,
 * top silhouette, cover proportion, and spine thickness remain 100% consistent.
 */
export function getShelfBookDimensions(
  shelfH: number,
  coverImageUrl?: string,
  _ratios?: Record<string, number>,
): ShelfBookDimensions {
  const safeH = Math.max(120, Math.round(shelfH));
  const spineW = Math.round(safeH * PROCEDURAL_SPINE_AR);
  const bookW = Math.round(safeH * STANDARD_SHELF_BOOK_AR);
  const clean = coverImageUrl?.trim() || '';

  return {
    bookW,
    bookH: safeH,
    spineW,
    coverAr: STANDARD_SHELF_BOOK_AR,
    isCustomCover: Boolean(clean),
  };
}

export function useCoverAspectRatios(urls: Array<string | undefined | null>): Record<string, number> {
  const uniqueUrls = useMemo(() => {
    const set = new Set<string>();
    for (const raw of urls) {
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (clean) set.add(clean);
    }
    return Array.from(set);
  }, [urls.join('|')]);

  const [ratios, setRatios] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const url of uniqueUrls) {
      const cached = ratioMemoryCache.get(url);
      if (cached !== undefined) initial[url] = cached;
    }
    return initial;
  });

  useEffect(() => {
    let cancelled = false;
    const toFetch: string[] = [];
    const syncSnapshot: Record<string, number> = {};

    for (const url of uniqueUrls) {
      const cached = ratioMemoryCache.get(url);
      if (cached !== undefined) {
        syncSnapshot[url] = cached;
      } else {
        toFetch.push(url);
      }
    }

    if (Object.keys(syncSnapshot).length > 0) {
      setRatios((prev) => {
        let changed = false;
        for (const [k, v] of Object.entries(syncSnapshot)) {
          if (prev[k] !== v) changed = true;
        }
        return changed ? { ...prev, ...syncSnapshot } : prev;
      });
    }

    if (toFetch.length === 0) return;

    void Promise.all(
      toFetch.map(async (url) => {
        const ratio = await measureImageAspectRatio(url);
        return [url, ratio] as const;
      }),
    ).then((entries) => {
      if (cancelled) return;
      const updates: Record<string, number> = {};
      for (const [url, ratio] of entries) {
        if (ratio !== null) updates[url] = ratio;
      }
      if (Object.keys(updates).length > 0) {
        setRatios((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [uniqueUrls]);

  return ratios;
}
