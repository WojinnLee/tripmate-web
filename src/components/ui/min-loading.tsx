"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

export const LOADER_DELAY_MS = 150;
export const LOADER_MIN_VISIBLE_MS = 450;

/**
 * Production anti-flicker loading hook:
 * - Fast loads (< 150ms) finish immediately with zero artificial wait.
 * - Slow loads (>= 150ms) keep the loader visible for at least 450ms to prevent flicker.
 */
export function useMinLoading(
  loading: boolean,
  delayMs = LOADER_DELAY_MS,
  minVisibleMs = LOADER_MIN_VISIBLE_MS,
): boolean {
  const [holding, setHolding] = useState(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!loading) return;
    const delayTimer = setTimeout(() => {
      setHolding(true);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        setHolding(false);
      }, minVisibleMs);
    }, delayMs);

    return () => {
      clearTimeout(delayTimer);
    };
  }, [loading, delayMs, minVisibleMs]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  return loading || holding;
}

/** Scrolls to top on forward route navigation while preserving browser Back/Forward scroll restoration. */
export function RouteScrollReset() {
  const pathname = usePathname();
  const isPopStateRef = useRef(false);
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    function onPopState() {
      isPopStateRef.current = true;
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    if (!window.location.hash) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [pathname]);

  return null;
}
