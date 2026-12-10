import React, { useRef } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';

export const AURAX_EASE: [number, number, number, number] = [0.22, 0.84, 0.28, 1];

export const AuraMotionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
};

interface RevealBlockProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  yOffset?: number;
}

export const RevealBlock: React.FC<RevealBlockProps> = ({
  children,
  className = '',
  delay = 0,
  yOffset = 20,
}) => {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: yOffset }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.62, delay, ease: AURAX_EASE }}
    >
      {children}
    </motion.div>
  );
};

interface StaggerGridProps {
  children: React.ReactNode;
  className?: string;
}

export const StaggerGrid: React.FC<StaggerGridProps> = ({ children, className = '' }) => {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.08 }}
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: 0.065,
          },
        },
      }}
    >
      {children}
    </motion.div>
  );
};

export const StaggerItem: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      className={className}
      variants={{
        hidden: { opacity: 0, y: 20 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.56, ease: AURAX_EASE },
        },
      }}
    >
      {children}
    </motion.div>
  );
};

/**
 * Interactive 3D tilt & pointer-tracked specular light card wrapper for desktop mouse hover.
 * Strictly composites via GPU transforms & radial highlight CSS vars without blocking clicks.
 */
export const InteractiveTiltSurface: React.FC<{
  children: React.ReactNode;
  className?: string;
  isPremium?: boolean;
}> = ({ children, className = '', isPremium = false }) => {
  const wrapRef = useRef<HTMLDivElement>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const rx = ((py - 50) / 50) * -2.8;
    const ry = ((px - 50) / 50) * 3.2;
    wrapRef.current.style.setProperty('--tilt-rx', `${rx.toFixed(2)}deg`);
    wrapRef.current.style.setProperty('--tilt-ry', `${ry.toFixed(2)}deg`);
    wrapRef.current.style.setProperty('--glow-x', `${px.toFixed(1)}%`);
    wrapRef.current.style.setProperty('--glow-y', `${py.toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    if (!wrapRef.current) return;
    wrapRef.current.style.setProperty('--tilt-rx', '0deg');
    wrapRef.current.style.setProperty('--tilt-ry', '0deg');
  };

  return (
    <div
      ref={wrapRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`aurax-tilt-surface ${isPremium ? 'is-premium' : ''} ${className}`}
    >
      <div className="aurax-tilt-sheen" aria-hidden="true" />
      {children}
    </div>
  );
};

export const AnimatedHairline: React.FC<{ className?: string }> = ({ className = '' }) => {
  const reduced = useReducedMotion();
  if (reduced) {
    return <div className={`h-px w-full bg-[var(--rule)] ${className}`} />;
  }

  return (
    <motion.div
      className={`h-px w-full bg-[var(--rule)] origin-left ${className}`}
      initial={{ scaleX: 0 }}
      whileInView={{ scaleX: 1 }}
      viewport={{ once: true, amount: 0.4 }}
      transition={{ duration: 0.72, ease: AURAX_EASE }}
    />
  );
};
