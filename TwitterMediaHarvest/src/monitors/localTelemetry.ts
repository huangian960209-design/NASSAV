const ignore = (..._args: unknown[]): void => undefined

// Preserve call signatures for shared source code without shipping a remote SDK.
export const metrics = { count: ignore, distribution: ignore, gauge: ignore }
