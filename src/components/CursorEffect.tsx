import { useEffect, useRef } from 'react';

/**
 * Liquid-smooth, GPU-composited desktop navigation cursor:
 * - Frame-rate-independent exponential spring damping for effortless glide
 * - Soft frosted lens ring with whisper-quiet shadow & delicate pearl core
 * - Smoothly expands over interactive controls and narrows into a beam on text fields
 * - Suspends RAF automatically when idle and disables on touch / reduced-motion devices
 */
export function CursorEffect() {
  const auraRef = useRef<HTMLDivElement | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const coarseQuery = window.matchMedia('(pointer: coarse)');
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (coarseQuery.matches || reducedQuery.matches) return;

    let targetX = -200;
    let targetY = -200;
    let lensX = targetX;
    let lensY = targetY;
    let auraX = targetX;
    let auraY = targetY;

    let visible = false;
    let interactive = false;
    let textMode = false;
    let pressed = false;
    let rafId = 0;
    let lastTime = performance.now();

    const interactiveSelector =
      'a, button, [role="button"], select, label[for], [data-cursor="interactive"]';
    const textSelector =
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, [contenteditable="true"]';

    const updateModeStyles = () => {
      const lens = lensRef.current;
      const core = coreRef.current;

      if (lens) {
        if (textMode) {
          lens.style.width = '2.5px';
          lens.style.height = '20px';
          lens.style.borderRadius = '9999px';
          lens.style.borderColor = 'rgba(56, 189, 248, 0.62)';
          lens.style.backgroundColor = 'rgba(56, 189, 248, 0.16)';
          lens.style.boxShadow =
            '0 2px 8px rgba(9, 13, 22, 0.2), 0 0 8px rgba(56, 189, 248, 0.16)';
        } else if (interactive) {
          lens.style.width = '34px';
          lens.style.height = '34px';
          lens.style.borderRadius = '9999px';
          lens.style.borderColor = 'rgba(56, 189, 248, 0.48)';
          lens.style.backgroundColor = 'rgba(56, 189, 248, 0.05)';
          lens.style.boxShadow =
            '0 8px 22px -4px rgba(9, 13, 22, 0.22), 0 0 14px rgba(56, 189, 248, 0.14)';
        } else {
          lens.style.width = '22px';
          lens.style.height = '22px';
          lens.style.borderRadius = '9999px';
          lens.style.borderColor = 'rgba(99, 102, 241, 0.26)';
          lens.style.backgroundColor = 'rgba(224, 231, 255, 0.03)';
          lens.style.boxShadow =
            '0 6px 16px -4px rgba(9, 13, 22, 0.16), 0 0 10px rgba(99, 102, 241, 0.09)';
        }
      }

      if (core) {
        core.style.opacity = visible && !textMode ? (interactive ? '0.68' : '0.94') : '0';
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.05);
      lastTime = now;

      // Soft, liquid exponential smoothing (frame-rate independent)
      const lensLerp = 1 - Math.exp(-15 * dt);
      const auraLerp = 1 - Math.exp(-7.5 * dt);

      const dxLens = targetX - lensX;
      const dyLens = targetY - lensY;
      lensX += dxLens * lensLerp;
      lensY += dyLens * lensLerp;

      const dxAura = targetX - auraX;
      const dyAura = targetY - auraY;
      auraX += dxAura * auraLerp;
      auraY += dyAura * auraLerp;

      const speed = Math.hypot(dxLens, dyLens);
      const glideScale = textMode ? 1 : 1 + Math.min(speed * 0.0016, 0.06);

      const lens = lensRef.current;
      const core = coreRef.current;
      const aura = auraRef.current;

      if (aura) {
        aura.style.opacity = visible ? (interactive ? '0.85' : '0.55') : '0';
        aura.style.transform = `translate3d(${auraX}px, ${auraY}px, 0) translate(-50%, -50%)`;
      }

      if (lens) {
        lens.style.opacity = visible ? (interactive ? '0.94' : '0.82') : '0';
        const pressScale = pressed ? 0.88 : 1;
        lens.style.transform = `translate3d(${lensX}px, ${lensY}px, 0) translate(-50%, -50%) scale(${(glideScale * pressScale).toFixed(3)})`;
      }

      if (core) {
        core.style.opacity = visible && !textMode ? (interactive ? '0.68' : '0.94') : '0';
        const coreScale = pressed ? 0.78 : interactive ? 0.82 : 1;
        core.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%) scale(${coreScale})`;
      }

      const settled =
        Math.abs(dxLens) < 0.04 &&
        Math.abs(dyLens) < 0.04 &&
        Math.abs(dxAura) < 0.06 &&
        Math.abs(dyAura) < 0.06;

      if (visible && !settled) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const ensureLoop = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        lensX = targetX;
        lensY = targetY;
        auraX = targetX;
        auraY = targetY;
        visible = true;
      }

      const target = e.target as HTMLElement | null;
      const nextText = Boolean(target?.closest(textSelector));
      const nextInteractive = !nextText && Boolean(target?.closest(interactiveSelector));

      if (nextText !== textMode || nextInteractive !== interactive) {
        textMode = nextText;
        interactive = nextInteractive;
        updateModeStyles();
      }
      ensureLoop();
    };

    const handleDown = () => {
      pressed = true;
      ensureLoop();
    };

    const handleUp = () => {
      pressed = false;
      ensureLoop();
    };

    const handleLeave = () => {
      visible = false;
      interactive = false;
      textMode = false;
      pressed = false;
      updateModeStyles();
      if (auraRef.current) auraRef.current.style.opacity = '0';
      if (lensRef.current) lensRef.current.style.opacity = '0';
      if (coreRef.current) coreRef.current.style.opacity = '0';
    };

    updateModeStyles();
    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerdown', handleDown, { passive: true });
    window.addEventListener('pointerup', handleUp, { passive: true });
    document.addEventListener('mouseleave', handleLeave, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerdown', handleDown);
      window.removeEventListener('pointerup', handleUp);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden">
      {/* Ultra-soft atmospheric trail */}
      <div
        ref={auraRef}
        style={{
          opacity: 0,
          width: '68px',
          height: '68px',
          borderRadius: '9999px',
          background:
            'radial-gradient(circle, rgba(56, 189, 248, 0.09) 0%, rgba(99, 102, 241, 0.05) 48%, rgba(99, 102, 241, 0) 74%)',
          willChange: 'transform, opacity',
        }}
        className="fixed left-0 top-0 transition-opacity duration-300"
      />

      {/* Soft frosted lens ring */}
      <div
        ref={lensRef}
        style={{
          opacity: 0,
          width: '22px',
          height: '22px',
          borderRadius: '9999px',
          border: '1px solid rgba(99, 102, 241, 0.26)',
          backgroundColor: 'rgba(224, 231, 255, 0.03)',
          boxShadow: '0 6px 16px -4px rgba(9, 13, 22, 0.16), 0 0 10px rgba(99, 102, 241, 0.09)',
          willChange: 'transform, opacity',
        }}
        className="fixed left-0 top-0 transition-[width,height,border-radius,border-color,background-color,box-shadow,opacity] duration-200 ease-out"
      />

      {/* Subtle pearl core */}
      <div
        ref={coreRef}
        style={{
          opacity: 0,
          width: '5px',
          height: '5px',
          borderRadius: '9999px',
          background: 'linear-gradient(135deg, #E0E7FF 0%, #38BDF8 100%)',
          boxShadow: '0 2px 5px rgba(9, 13, 22, 0.3)',
          willChange: 'transform, opacity',
        }}
        className="fixed left-0 top-0 transition-opacity duration-200"
      />
    </div>
  );
}
