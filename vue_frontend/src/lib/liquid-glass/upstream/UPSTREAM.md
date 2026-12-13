# Upstream Liquid Glass Source

- **Repository**: <https://github.com/bilalgursen/liquid-glass>
- **Commit SHA**: `ce60ac1563d41a28db965233eeb793e6608b7774`
- **License**: MIT (see [LICENSE](./LICENSE))
- **Files vendored verbatim**:
  - `engine.ts` (`src/components/liquid-glass/engine.ts`)
  - `dom-snapshot.ts` (`src/components/liquid-glass/dom-snapshot.ts`)
  - `LICENSE` (`LICENSE`)

## Verbatim Policy

Per upstream guidance, `engine.ts` and `dom-snapshot.ts` are copied verbatim without modifying shader constants, physics springs, or rendering logic.

## Why Only `engine.ts` and `dom-snapshot.ts` Are Vendored

Nyxia's official runtime frontend (`vue_frontend/scripts/current-frontend.mjs`) runs Vue 3 (`3.4.21`) + Vite 5 + Tailwind CSS v4 (`4.1.18`) on a preserved compiled sidebar host with incremental addon modules (`vue_frontend/insights-addon/`), rather than React 19 + `@ui-sdk/react`.

Because `engine.ts` (shared single-context WebGL2 renderer) and `dom-snapshot.ts` (DOM-to-texture backdrop painter) have zero framework dependencies, Nyxia vendors them verbatim and wraps them in a thin framework-agnostic DOM adapter (`../layer.ts`) modeled directly after upstream `glass-layer.tsx`.
