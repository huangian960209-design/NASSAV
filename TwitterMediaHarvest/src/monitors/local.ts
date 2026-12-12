import type { InitializationOptions, MontiorUser } from '#monitor'

// Standalone packages keep normal application errors visible and never install
// remote error reporters or console interception.
export const init = (_options?: InitializationOptions): void => undefined
export const setUser = (_user: MontiorUser): void => undefined
