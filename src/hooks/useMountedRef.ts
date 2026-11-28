import { useEffect, useRef } from 'react';

/**
 * Tracks whether the host component is currently mounted so asynchronous callbacks
 * never update state on an unmounted component.
 */
export function useMountedRef() {
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  return mountedRef;
}
