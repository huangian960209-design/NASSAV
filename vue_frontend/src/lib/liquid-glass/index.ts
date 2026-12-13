export {
  attachGlassSurface,
  ensureGlassStyles,
  getGlassDiagnostics,
  GLASS_CSS,
  lightGlass,
  type GlassDiagnostics,
  type GlassDroplet,
  type GlassMaterial,
  type GlassOptics,
  type GlassSurfaceHandle,
  type GlassSurfaceOptions,
} from './layer.ts'

export {
  getGlassEngine,
  onGlassTempo,
  setGlassTempo,
  tempoOf,
  type GlassTempo,
} from './upstream/engine.ts'

export {
  LIQUID_GLASS_PRESETS,
  resolveGlassPresetOptions,
  type GlassPreset,
  type GlassSurfaceRole,
} from './presets.ts'
