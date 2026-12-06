import type React from 'react';
import {useEffect, useRef, useState} from 'react';

interface UsePullToRefreshOptions {
  onRefresh: () => Promise<void> | void;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  thresholdPx?: number;
  maxPullPx?: number;
  enabled?: boolean;
}

export interface PullToRefreshState {
  pullDistance: number;
  isPulling: boolean;
  isRefreshing: boolean;
  isReadyToRefresh: boolean;
}

/**
 * Native-feeling Pull-to-Refresh hook for mobile web & standalone PWA (iOS/Android).
 * Supports both an app-shell inner scroll container (`scrollContainerRef`) and window scrolling.
 * Activates only when pulling straight down from the top (scrollTop <= 2)
 * and ignores horizontal scrolls or elements marked with `data-no-ptr="true"`.
 */
export function usePullToRefresh({
  onRefresh,
  scrollContainerRef,
  thresholdPx = 68,
  maxPullPx = 104,
  enabled = true,
}: UsePullToRefreshOptions): PullToRefreshState {
  const [pullDistance, setPullDistance] = useState(0);
  const [isPulling, setIsPulling] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const isRefreshingRef = useRef(false);
  const pullDistanceRef = useRef(0);
  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const lockedHorizontalRef = useRef(false);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const getScrollTop = () => {
      const container = scrollContainerRef?.current;
      if (container && container.scrollHeight > container.clientHeight + 1) {
        return container.scrollTop;
      }
      return (
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0
      );
    };

    const isIgnoredTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('[data-no-ptr="true"]'));
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (isRefreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (getScrollTop() > 2) return;
      if (isIgnoredTarget(e.target)) return;

      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      lockedHorizontalRef.current = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (isRefreshingRef.current) return;
      if (startYRef.current === null || startXRef.current === null) return;
      if (lockedHorizontalRef.current) return;
      if (e.touches.length !== 1) return;

      const currentY = e.touches[0].clientY;
      const currentX = e.touches[0].clientX;
      const deltaY = currentY - startYRef.current;
      const deltaX = currentX - startXRef.current;

      // Ignore upward scroll or horizontal swipes (e.g. date strip / charts)
      if (deltaY <= 0) {
        if (pullDistanceRef.current > 0) {
          pullDistanceRef.current = 0;
          setPullDistance(0);
          setIsPulling(false);
        }
        return;
      }

      if (Math.abs(deltaX) > Math.abs(deltaY) && deltaY < 16) {
        lockedHorizontalRef.current = true;
        return;
      }

      if (getScrollTop() > 2) {
        startYRef.current = null;
        return;
      }

      // Apply smooth rubber-band resistance
      const damped = Math.min(maxPullPx, Math.round(deltaY * 0.46));
      if (damped > 6) {
        if (e.cancelable) {
          e.preventDefault();
        }
        pullDistanceRef.current = damped;
        setPullDistance(damped);
        setIsPulling(true);
      }
    };

    const handleTouchEnd = async () => {
      const pulled = pullDistanceRef.current;
      startYRef.current = null;
      startXRef.current = null;
      lockedHorizontalRef.current = false;
      setIsPulling(false);

      if (isRefreshingRef.current) return;

      if (pulled >= thresholdPx) {
        isRefreshingRef.current = true;
        setIsRefreshing(true);
        pullDistanceRef.current = 56;
        setPullDistance(56);

        try {
          await onRefreshRef.current();
        } finally {
          isRefreshingRef.current = false;
          setIsRefreshing(false);
          pullDistanceRef.current = 0;
          setPullDistance(0);
        }
      } else if (pulled > 0) {
        pullDistanceRef.current = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', handleTouchStart, {passive: true});
    window.addEventListener('touchmove', handleTouchMove, {passive: false});
    window.addEventListener('touchend', handleTouchEnd, {passive: true});
    window.addEventListener('touchcancel', handleTouchEnd, {passive: true});

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [enabled, thresholdPx, maxPullPx]);

  return {
    pullDistance,
    isPulling,
    isRefreshing,
    isReadyToRefresh: pullDistance >= thresholdPx,
  };
}
