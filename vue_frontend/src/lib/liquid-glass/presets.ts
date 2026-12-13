import type { GlassOptics, GlassSurfaceOptions } from './layer.ts'

export type GlassSurfaceRole = 'clearAction' | 'brandTinted' | 'selectedGlass' | 'searchCapsule'

export type GlassPreset = {
  material: 'clear'
  tint: number
  swell: boolean
  pull: boolean
  optics: GlassOptics
}

const CLEAR_ACTION_OPTICS: GlassOptics = {
  bevel: 0.42,
  inner: 0.22,
  rim: 0.56,
  rimWidth: 0.62,
  fresnel: 0.52,
  reflection: 0.52,
  caustic: 0.42,
  shadow: 0.36,
  shadowSoftness: 1.15,
  shadowOffset: 0.55,
  refraction: 0.85,
  bendDepth: 0.72,
  clearBlur: 0.24,
  clearBlurEdge: 1.35,
  saturation: 1.05,
  borderColor: '#ffffff',
  borderAlpha: 0.34,
  borderWidth: 1,
  dark: {
    tint: 0.22,
    borderColor: '#ffffff',
    borderAlpha: 0.16,
  },
}

export const LIQUID_GLASS_PRESETS: Record<GlassSurfaceRole, GlassPreset> = {
  clearAction: {
    material: 'clear',
    tint: 0.14,
    swell: true,
    pull: true,
    optics: CLEAR_ACTION_OPTICS,
  },
  brandTinted: {
    material: 'clear',
    tint: 0.2,
    swell: true,
    pull: true,
    optics: {
      bevel: 0.46,
      inner: 0.22,
      rim: 0.72,
      rimWidth: 0.68,
      fresnel: 0.62,
      reflection: 0.6,
      caustic: 0.46,
      shadow: 0.44,
      shadowSoftness: 1.15,
      shadowOffset: 0.6,
      refraction: 0.88,
      bendDepth: 0.75,
      clearBlur: 0.26,
      clearBlurEdge: 1.4,
      saturation: 1.05,
      borderColor: '#ffffff',
      borderAlpha: 0.48,
      borderWidth: 1,
      dark: {
        tint: 0.28,
        borderColor: '#ffffff',
        borderAlpha: 0.24,
      },
    },
  },
  selectedGlass: {
    material: 'clear',
    tint: 0.22,
    swell: true,
    pull: false,
    optics: {
      bevel: 0.4,
      inner: 0.18,
      rim: 0.66,
      rimWidth: 0.64,
      fresnel: 0.56,
      reflection: 0.56,
      caustic: 0.4,
      shadow: 0.3,
      shadowSoftness: 1.1,
      shadowOffset: 0.48,
      refraction: 0.78,
      bendDepth: 0.66,
      clearBlur: 0.22,
      clearBlurEdge: 1.25,
      saturation: 1.05,
      borderColor: '#ffffff',
      borderAlpha: 0.46,
      borderWidth: 1,
      dark: {
        tint: 0.28,
        borderColor: '#ffffff',
        borderAlpha: 0.24,
      },
    },
  },
  searchCapsule: {
    material: 'clear',
    tint: 0.15,
    swell: true,
    pull: false,
    optics: CLEAR_ACTION_OPTICS,
  },
}

export function resolveGlassPresetOptions(role: GlassSurfaceRole): GlassSurfaceOptions {
  const preset = LIQUID_GLASS_PRESETS[role] ?? LIQUID_GLASS_PRESETS.clearAction
  return {
    material: preset.material,
    tint: preset.tint,
    swell: preset.swell,
    pull: preset.pull,
    optics: {
      ...preset.optics,
      dark: preset.optics.dark ? { ...preset.optics.dark } : undefined,
    },
  }
}
