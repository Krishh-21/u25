export const duration = { fast: 0.18, normal: 0.35, slow: 0.6 } as const
export const easing = { smooth: [0.22, 1, 0.36, 1], sharp: [0.4, 0, 0.2, 1] } as const
export const springs = {
  snappy: { type: 'spring', stiffness: 300, damping: 30 },
  bouncy: { type: 'spring', stiffness: 400, damping: 14 },
} as const
