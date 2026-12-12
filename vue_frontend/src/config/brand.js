/**
 * Centralized brand configuration for Nyxia frontend UI.
 * Persistent storage keys, API routes, and DB names are intentionally decoupled
 * from display branding to preserve backward compatibility.
 */
export const BRAND = Object.freeze({
  name: 'Nyxia',
  displayName: 'Nyxia',
  shortName: 'Nyxia',
  uppercase: 'NYXIA',
  slug: 'nyxia',
  description: 'Your Private Media Universe',
  descriptionZh: '私人媒體管理平台',

  assets: Object.freeze({
    logo: '/brand-mark.png',
    logoLight: '/logo.svg',
    logoDark: '/logo-dark.svg',
    icon: '/favicon.svg',
    favicon: '/favicon.ico',
    faviconDark: '/favicon-dark.svg',
  }),

  modules: Object.freeze({
    core: 'Nyxia Core',
    library: 'Nyxia Library',
    player: 'Nyxia Player',
    gallery: 'Nyxia Gallery',
    feed: 'Nyxia Feed',
    download: 'Nyxia Download',
    watch: 'Nyxia Watch',
    insights: 'Nyxia Insights',
    replay: 'Nyxia Replay',
    connect: 'Nyxia Connect',
    intelligence: 'Nyxia Intelligence',
  }),
})
