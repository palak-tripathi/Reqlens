import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { ReqLensLogo } from './ReqLensLogo';

interface SplashScreenProps {
  ready: boolean;
  onComplete: () => void;
}

export function SplashScreen({ ready, onComplete }: SplashScreenProps) {
  const completedRef = useRef(false);
  const timerDoneRef = useRef(false);
  const readyRef = useRef(ready);
  const onCompleteRef = useRef(onComplete);

  readyRef.current = ready;
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const finishIfReady = () => {
      if (completedRef.current) return;
      if (timerDoneRef.current && readyRef.current) {
        completedRef.current = true;
        onCompleteRef.current();
      }
    };

    const timer = window.setTimeout(() => {
      timerDoneRef.current = true;
      finishIfReady();
    }, 1150);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (ready && timerDoneRef.current && !completedRef.current) {
      completedRef.current = true;
      onCompleteRef.current();
    }
  }, [ready]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#090D16] text-[#F1F5F9] flex flex-col items-center justify-center px-6 select-none">
      {/* Subtle architectural hairline frame without glow blobs */}
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center text-center max-w-md w-full"
      >
        {/* Clean crisp logo frame — zero neon glow */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
          className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[#23304C] bg-[#131B2E] shadow-[0_12px_32px_-10px_rgba(3,6,14,0.8)]"
        >
          <ReqLensLogo size="lg" animated />
        </motion.div>

        {/* App Name & Clean Tagline */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.38, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
          className="mt-6 space-y-2"
        >
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#F1F5F9]">
            ReqLens
          </h1>
          <p className="text-sm sm:text-base text-[#94A3B8]">
            Turn Conversations Into Verified Requirements.
          </p>
        </motion.div>

        {/* Minimal smooth opening progress bar */}
        <div
          aria-hidden="true"
          className="mt-8 h-1 w-40 overflow-hidden rounded-full bg-[#1B2640]"
        >
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 1.05, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: 'left center' }}
            className="h-full w-full rounded-full bg-gradient-to-r from-[#6366F1] to-[#38BDF8]"
          />
        </div>
      </motion.div>
    </div>
  );
}
