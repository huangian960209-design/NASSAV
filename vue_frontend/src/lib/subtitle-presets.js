export const subtitlePresets = {
  fast: {
    quality: 'auto',
    translation: 'local',
    context: false,
    refine: false,
    rerecognize: false,
  },
  balanced: {
    quality: 'auto',
    translation: 'hy-mt3',
    context: true,
    refine: false,
    rerecognize: false,
  },
  high: {
    quality: 'quality',
    translation: 'hy-mt3-7b',
    context: true,
    refine: false,
    rerecognize: false,
  },
  extreme: {
    quality: 'extreme',
    translation: 'hy-mt3-7b',
    context: true,
    refine: true,
    rerecognize: true,
  },
}
