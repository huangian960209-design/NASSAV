/**
 * Centralized brand configuration for Nyxia Desktop.
 * Persistent identifiers (appId, userData, runtime folder, default operator)
 * are kept separate from display branding to guarantee seamless upgrades.
 */
export const BRAND = {
  name: 'Nyxia',
  displayName: 'Nyxia',
  shortName: 'Nyxia',
  slug: 'nyxia',
  description: 'Your Private Media Universe',
  descriptionZh: '私人媒體管理平台',
} as const

export const LEGACY_APP_ID = 'io.nassav.desktop'
export const LEGACY_RUNTIME_DIR_NAME = 'NASSAV'
export const LEGACY_USER_DATA_DIR_NAME = 'NASSAV'
export const DEFAULT_OPERATOR_USERNAME = 'nassav'
