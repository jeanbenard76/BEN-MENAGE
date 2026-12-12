import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Returns today's date as YYYY-MM-DD in local browser timezone (fixes UTC midnight-2am bug)
 */
export function getLocalTodayDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Copies text to clipboard safely on both HTTPS (navigator.clipboard) and HTTP LAN/IP origins.
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to execCommand fallback
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Closes a modal on Escape key and locks body scroll while mounted.
 */
export function useModalBehavior(onClose: () => void, active = true): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active]);
}

/**
 * Screen Wake Lock hook for Shopping Mode and Cooking Mode (keeps phone screen awake).
 */
export function useWakeLock() {
  const [active, setActive] = useState(false);
  const [supported] = useState(
    () => typeof navigator !== 'undefined' && 'wakeLock' in navigator
  );
  const sentinelRef = useRef<{ release: () => Promise<void> } | null>(null);

  const release = useCallback(async () => {
    try {
      await sentinelRef.current?.release();
    } catch {
      // ignore
    }
    sentinelRef.current = null;
    setActive(false);
  }, []);

  const request = useCallback(async () => {
    if (!supported) return false;
    try {
      const wl = await (
        navigator as unknown as {
          wakeLock: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener?: (e: string, cb: () => void) => void }> };
        }
      ).wakeLock.request('screen');
      sentinelRef.current = wl;
      setActive(true);
      wl.addEventListener?.('release', () => {
        sentinelRef.current = null;
        setActive(false);
      });
      return true;
    } catch {
      setActive(false);
      return false;
    }
  }, [supported]);

  const toggle = useCallback(async () => {
    if (active) {
      await release();
    } else {
      await request();
    }
  }, [active, release, request]);

  // Re-acquire when returning to tab if enabled
  useEffect(() => {
    if (!active) return;
    const onVis = () => {
      if (document.visibilityState === 'visible' && !sentinelRef.current) {
        void request();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active, request]);

  useEffect(() => {
    return () => {
      void sentinelRef.current?.release().catch(() => undefined);
    };
  }, []);

  return { supported, active, toggle, release };
}
