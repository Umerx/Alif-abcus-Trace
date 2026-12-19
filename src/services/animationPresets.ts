import type { Transition } from 'motion/react';
import { AnimationStyleId } from '../types/curriculum';

export interface AnimationOptionMeta {
  id: AnimationStyleId;
  label: string;
  shortLabel: string;
  description: string;
}

export const ANIMATION_OPTIONS: AnimationOptionMeta[] = [
  {
    id: 'calm',
    label: 'Calm Focus',
    shortLabel: 'Calm',
    description: 'Minimal motion with instant transitions for distraction-free focus.',
  },
  {
    id: 'gentle',
    label: 'Gentle Flow',
    shortLabel: 'Gentle',
    description: 'Soft Montessori fades and subtle press feedback.',
  },
  {
    id: 'playful',
    label: 'Playful Spring',
    shortLabel: 'Playful',
    description: 'Bouncy spring cards, joyful hover lifts, and lively letter pops.',
  },
  {
    id: 'lively',
    label: 'Lively Spark',
    shortLabel: 'Lively',
    description: 'Energetic spring cascades, gentle floating scenes, and bright bursts.',
  },
];

export const VALID_ANIMATION_STYLES: ReadonlySet<string> = new Set([
  'calm',
  'gentle',
  'playful',
  'lively',
]);

export function normalizeAnimationStyle(value?: string): AnimationStyleId {
  if (value && VALID_ANIMATION_STYLES.has(value)) {
    return value as AnimationStyleId;
  }
  return 'gentle';
}

export function applyAnimationAttribute(style: AnimationStyleId): void {
  document.documentElement.dataset.animation = style;
}

export function getViewTransition(style: AnimationStyleId): Transition {
  switch (style) {
    case 'calm':
      return { duration: 0.01 };
    case 'playful':
      return { type: 'spring', stiffness: 360, damping: 24, mass: 0.85 };
    case 'lively':
      return { type: 'spring', stiffness: 420, damping: 20, mass: 0.78 };
    case 'gentle':
    default:
      return { duration: 0.18, ease: [0.16, 1, 0.3, 1] };
  }
}

export function getCardEnterTransition(style: AnimationStyleId, index = 0): Transition {
  switch (style) {
    case 'calm':
      return { duration: 0.01 };
    case 'playful':
      return {
        type: 'spring',
        stiffness: 340,
        damping: 22,
        delay: Math.min(index, 6) * 0.045,
      };
    case 'lively':
      return {
        type: 'spring',
        stiffness: 400,
        damping: 18,
        delay: Math.min(index, 8) * 0.055,
      };
    case 'gentle':
    default:
      return {
        duration: 0.22,
        delay: Math.min(index, 6) * 0.04,
        ease: [0.16, 1, 0.3, 1],
      };
  }
}

export function getInteractiveMotionProps(style: AnimationStyleId) {
  switch (style) {
    case 'calm':
      return {
        whileHover: undefined,
        whileTap: undefined,
      };
    case 'playful':
      return {
        whileHover: { y: -4, scale: 1.02 },
        whileTap: { scale: 0.93 },
      };
    case 'lively':
      return {
        whileHover: { y: -6, scale: 1.035, rotate: -0.6 },
        whileTap: { scale: 0.9, rotate: 0.6 },
      };
    case 'gentle':
    default:
      return {
        whileHover: { y: -2 },
        whileTap: { scale: 0.97 },
      };
  }
}

export function getCelebrationBurstProps(style: AnimationStyleId) {
  if (style === 'calm') {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 0.01 } satisfies Transition,
    };
  }
  if (style === 'lively') {
    return {
      initial: { opacity: 0, scale: 0.82, y: 10 },
      animate: { opacity: 1, scale: 1, y: 0 },
      transition: { type: 'spring', stiffness: 420, damping: 14 } satisfies Transition,
    };
  }
  if (style === 'playful') {
    return {
      initial: { opacity: 0, scale: 0.9, y: 8 },
      animate: { opacity: 1, scale: 1, y: 0 },
      transition: { type: 'spring', stiffness: 360, damping: 20 } satisfies Transition,
    };
  }
  return {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.22, ease: [0.16, 1, 0.3, 1] } satisfies Transition,
  };
}
