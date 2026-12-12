<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="vue_frontend/public/favicon-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="vue_frontend/public/favicon.svg" />
  <img src="vue_frontend/public/favicon.svg" alt="Nyxia Logo" width="84" />
</picture>

# Nyxia

**Your Private Media Universe**

An AI-powered, self-hosted personal media management platform (formerly NASSAV)

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Version-v3.0--dev-6D28D9?style=flat-square" alt="Version: v3.0-dev" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Docker-374151?style=flat-square" alt="Platform: Windows | Docker" />
  <img src="https://img.shields.io/badge/AI-Local%20Whisper%20%26%20Ollama-4B5563?style=flat-square" alt="AI: Local" />
  <a href="https://github.com/huangian960209-design/NASSAV/stargazers"><img src="https://img.shields.io/github/stars/huangian960209-design/NASSAV?style=flat-square&color=7C3AED&labelColor=1F2937" alt="GitHub Stars" /></a>
  <a href="https://github.com/huangian960209-design/NASSAV/forks"><img src="https://img.shields.io/github/forks/huangian960209-design/NASSAV?style=flat-square&color=6D28D9&labelColor=1F2937" alt="GitHub Forks" /></a>
</p>

<p>
  <a href="README.md">繁體中文</a> · <strong>English</strong>
</p>

<p>
  <a href="#core-features">Features</a> ·
  <a href="#interface-preview">Preview</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#local-ai-subtitle-engine">Local AI</a> ·
  <a href="#architecture--tech-stack">Architecture</a> ·
  <a href="#roadmap--status">Status</a> ·
  <a href="#documentation">Docs</a>
</p>

</div>

---

**Nyxia** (formerly **NASSAV**) is a self-hosted personal media management platform combining **Web, a Docker-free Windows Electron desktop app, multi-source metadata scraping and async downloads, a local AI subtitle pipeline, viewing insights, a photo library, an X (Twitter) video library, WebRTC P2P remote access, and a read-only MCP server**. Your media, metadata, and AI inference stay strictly on your own hardware.

![Nyxia Home Feed](vue_frontend/public/preview/home.png)

> *Screenshots are captured from the latest sidebar interface. Covers and photos are Gaussian-blurred for public open-source presentation.*

---

## Core Features

| Module | Highlights |
| --- | --- |
| **Smart Media Library** | Multi-source scraping (with a Byparr browser-fetch layer), single and batch import, Celery async downloads, local Ollama title translation, and organization by actors, genres, publishers, series, regions, custom collections, and highlight clips. |
| **Local AI Subtitles** | Windows local Whisper ASR (CUDA acceleration and checkpoint recovery), alignment and smart segmentation with timing cache, local or Ollama `hy-mt3` contextual translation, character dictionary with speaker coloring, UTF-8 SRT import, and revision restore. |
| **Immersive Playback** | HTTP Range streaming with lookahead, Theater Mode, Quad Theater, Downloaded Reel feed, Playback Wall with filter wheel, saved playback queues, star ratings, timestamped notes, and cross-device progress sync. |
| **Insights & Discovery** | Local rule-based watch time tracking, segment heatmaps, preference breakdowns, annual Wrapped recaps, and achievements (no external AI or API key required), alongside a multi-strategy recommendation engine, feedback loop, blocklist, and random pickers. |
| **Multi-Device & Media Types** | Self-contained Windows Electron desktop app, responsive mobile UI and PWA shell, optional WebRTC P2P remote access, plus a dedicated Photo Library (`/photos`) and local X (Twitter) video library (bundled with Media Harvest extension source). |
| **Read-Only MCP Integration** | Optional Streamable HTTP MCP server secured with a dedicated Bearer token, allowing external AI assistants to query your library, actors, genres, and watch history safely without write access or exposing the main API. |

---

## Interface Preview

| Resource Library & Filtering | Resource Detail & Timestamped Notes |
| --- | --- |
| ![Resource Library](vue_frontend/public/preview/resource.png) | ![Resource Detail](vue_frontend/public/preview/resourceDetail.png) |
| Advanced search syntax, region/status filters, randomizer wheel, and batch actions | Built-in player, favorite/watched toggles, star ratings, timestamped notes, and refresh controls |

| Local AI Subtitle Center | Playback Wall & Filter Wheel (`/wall`) |
| --- | --- |
| ![Local AI Subtitles](vue_frontend/public/preview/subtitles.png) | ![Playback Wall](vue_frontend/public/preview/wall.png) |
| Subtitle management, AI generation presets, multi-language output, and smart segmentation | Multi-tile visual browser for downloaded videos with search, wheel picker, shuffle, and zoom |

| Actors Library & Filters | Custom Collections & Local Queues |
| --- | --- |
| ![Actors Library](vue_frontend/public/preview/actors.png) | ![Collections](vue_frontend/public/preview/collections.png) |
| Sort by count or name with cup size, age, and height filters plus optional avatars | Synced work/highlight collections separated from device-local ordered playback queues |

| Viewing Insights & Wrapped | Personalized Recommendations (`/recommendations`) |
| --- | --- |
| ![Viewing Insights](vue_frontend/public/preview/insights.png) | ![Recommendations](vue_frontend/public/preview/recommendations.png) |
| Effective watch time, daily trends, preference breakdown, and 2026 Wrapped | Tunable seed/actor/genre preference weights, external refresh, and feedback/blocklist metrics |

| Photo Library (`/photos`) | Batch Resource Import (`/add`) |
| --- | --- |
| ![Photo Library](vue_frontend/public/preview/photos.png) | ![Batch Import](vue_frontend/public/preview/addResource.png) |
| 4-column masonry gallery with All Photos, Favorites, Albums, and Recent views | Single or batch AVID entry with auto-dedup, keyboard shortcuts, region tags, and source selection |

| Download & Task Queue | System Settings & Remote Access |
| --- | --- |
| ![Download Manager](vue_frontend/public/preview/downloads.png) | ![System Settings](vue_frontend/public/preview/settings.png) |
| Live WebSocket tracking for active, queued, and total download jobs | Theme and font preview, avatar/title options, extensions, Cookies, storage, and Remote Access |

---

## Quick Start

> **Note**: NASSAV is currently on `v3.0-dev` and does not yet publish prebuilt binaries on GitHub Releases. Use one of the three source-based workflows below.

### 1. Docker-Free Windows Desktop App (Electron)

Recommended for local desktop use. Bundles Redis, Byparr, Django API, three Celery workers, FFmpeg, `N_m3u8DL-RE`, and the modern sidebar Vue UI without requiring Docker Desktop:

```powershell
cd desktop
corepack pnpm install
corepack pnpm run dev
```

First launch guides you through a 6-stage startup screen to pick your storage directory, set the administrator password (default username `nassav`), run migrations, and verify service health. See [Windows Desktop Guide](docs/desktop-windows.md) for packaging and importing existing data.

### 2. Full-Stack Docker Compose

Uses SQLite by default and runs the Nginx gateway, Django API, Redis, Byparr, and three dedicated workers. Prepare `.env`, `config.yaml`, and data directories per [Compose Deployment](django_backend/doc/compose-deployment.md), then run:

```bash
docker compose config --quiet
docker compose up -d --build
docker compose exec api python manage.py createsuperuser --username nassav
```

- Listens on `127.0.0.1:9780` by default. For remote access via reverse proxy, enforce same-origin HTTPS/WSS, trusted hosts, CSRF origins, and secure cookies.
- Enable the single Celery Beat instance with `--profile scheduler`. External PostgreSQL and GPU/Ollama overlays are documented in [Compose Deployment](django_backend/doc/compose-deployment.md).

### 3. Local Development

- **Windows one-command launcher**: Run `.\scripts\dev-local.ps1 -UseWindowsTerminal` from the repository root (see [Windows Local Dev Guide](docs/local-dev-windows.md)).
- **Manual backend & frontend**: Run the backend in `django_backend/` with `uv` ([Backend README](django_backend/README.md)) and the frontend in `vue_frontend/` with `pnpm run dev` ([Frontend README](vue_frontend/README.md)).
- **Single-writer boundary**: SQLite is the default database; never run local dev, Docker Compose, and the Electron desktop app against the same `db.sqlite3` simultaneously.

---

## Local AI Subtitle Engine

NASSAV ships a local Windows subtitle pipeline that runs without cloud speech or commercial translation APIs. ASR, timing alignment, and translation are layered and cached independently so interrupted runs can resume and re-translation can reuse existing Japanese source cues:

```mermaid
flowchart TD
    A["Local Media (AV / X Video)"] --> B["Whisper ASR<br/>CUDA / CPU · Window Cache · Local Retry · Checkpoints"]
    B --> C["Alignment & Smart Segmentation<br/>Timing Evidence Matching · Layered Timing Cache"]
    C --> D["Local Translation Pipeline<br/>Default Local / Ollama hy-mt3 Contextual · SQLite Stage Cache"]
    D --> E["Post-Processing & Character Dictionary<br/>Punctuation & Reflow · Revisions · Speaker Coloring"]
    E --> F["Bilingual Subtitle Output<br/>UTF-8 SRT · Provenance Manifest · Subtitle Center Playback"]
```

- **Local control & resilience**: Supports CUDA GPU acceleration with resource locking, bounded window timestamp retries, manual UTF-8 SRT import, and revision rollback.
- **Validation note**: Setup instructions, CUDA validation records, and known limits are documented in [Local AI Subtitles](django_backend/doc/subtitles.md) and [Subtitle Center UI](docs/subtitle-center.md). Comprehensive long-form quality benchmarking remains in progress.

---

## Architecture & Tech Stack

```mermaid
flowchart LR
    subgraph Clients["Access Layer (Same-Origin / P2P / Read-Only MCP)"]
        Desktop["Electron Desktop<br/>Local HTTP/WS Gateway"]
        Web["Web / Mobile PWA<br/>Vue 3 Sidebar App"]
        Remote["Remote Mobile Client<br/>WebRTC P2P + Service Worker"]
        MCP["External AI Agent<br/>Read-Only MCP Client"]
    end

    subgraph Core["Core Services (Django + Channels + Celery)"]
        API["Django REST API + Channels WebSocket<br/>Single-User Session · CSRF · Origin Check"]
        MCPServer["Optional MCP Process<br/>Bearer Token Read-Only"]
        Workers["Celery 3-Queue Workers + Single Beat<br/>default · scrape · download"]
    end

    subgraph Aux["Fetching, Local AI & Storage"]
        Byparr["Byparr 3.0.4<br/>Browser Page Fetcher"]
        AI["Local AI Runtime<br/>Whisper · Ollama"]
        DB["SQLite (default) / PostgreSQL (optional)<br/>Redis · Local Media & Photo Libraries"]
    end

    Desktop --> API
    Web --> API
    Remote -->|"P-256 Signed DataChannel"| API
    MCP --> MCPServer

    API --> Workers
    API --> DB
    MCPServer --> DB
    Workers --> Byparr
    Workers --> AI
    Workers --> DB
```

| Layer | Technologies |
| --- | --- |
| **Backend & Async** | Python `>=3.12` (`uv`) · Django · DRF · Channels (Daphne / Uvicorn) · Celery · Redis · `curl-cffi` · Byparr 3.0.4 |
| **Frontend & Mobile** | Vue 3 · Vite 5 · Pinia · Vue Router · Axios · Tailwind CSS v4 (`pnpm`) · PWA Service Worker |
| **Desktop & Remote** | Electron 38 · TypeScript · Node.js `>=22` · WebRTC DataChannel · Cloudflare Workers + Durable Objects |
| **Data & Local AI** | SQLite WAL (default) · PostgreSQL `psycopg` (optional) · Whisper · Ollama · FFmpeg · `N_m3u8DL-RE` · MCP Python SDK |

---

## Roadmap & Status

Implementation, local usability, and production validation are tracked separately:

| Module / Capability | Status | Notes |
| --- | --- | --- |
| Core media management, scraping, downloads & recommendations | **Implemented** | Single-user session, CSRF, and task WebSocket in place |
| Windows Docker-free desktop app (Electron) | **Usable** | Source and local packaging ready; no GitHub Release yet |
| Docker Compose full-stack deployment (SQLite) | **Implemented** | 3-queue workers, single Beat, optional Ollama/GPU profiles |
| Local AI subtitle system (Windows) | **Usable** | CUDA, checkpoints & dictionary ready; full quality benchmarks pending |
| Viewing insights, Home Feed, Photo Library & X Videos | **Implemented** | Integrated into the modern sidebar host |
| Read-only MCP library connector | **Implemented** | Optional `mcp` extra with dedicated Bearer token |
| WebRTC P2P remote access | **Pending Prod Validation** | Locally verified; cross-network NAT, TURN & mobile playback pending |
| PostgreSQL production cutover | **In Progress** | Dev DB imported; regression, restore drill & cutover pending |
| Byparr production rollout gate | **Switched Locally** | P4/P5 load sampling and rollback rehearsal pending |

See [ROADMAP.md](ROADMAP.md) for upcoming milestones and [CHANGELOG.md](CHANGELOG.md) for version history.

---

## Documentation

Browse the complete catalog of 50+ guides in **[Documentation Index (`docs/index.md`)](docs/index.md)** *(technical guides are primarily written in Chinese)*:

| Audience | Recommended Entry Points |
| --- | --- |
| **Users** | [Windows Desktop](docs/desktop-windows.md) · [Remote Access Guide](docs/remote-access-user-guide.md) · [Local AI Subtitles](django_backend/doc/subtitles.md) · [Subtitle Center](docs/subtitle-center.md) · [Viewing Insights](django_backend/doc/video-insights.md) · [Photo Library](docs/photo-library.md) · [Media Harvest Extension](docs/media-harvest-download.md) |
| **Deployers** | [Compose Deployment](django_backend/doc/compose-deployment.md) · [Windows Local Dev](docs/local-dev-windows.md) · [Config Contract](django_backend/doc/configuration-contract.md) · [Proxy Routing](django_backend/doc/proxy-routing.md) · [Database & Backup](django_backend/doc/database.md) · [PWA Setup](docs/pwa.md) · [Quality & Boundaries](docs/project-quality.md) |
| **Developers & AI Agents** | [Backend README](django_backend/README.md) · [Frontend README](vue_frontend/README.md) · [Remote Access README](remote-access/README.md) · [API Reference](django_backend/doc/interface.md) · [MCP Connector](django_backend/doc/mcp-connector.md) · [Repository Rules (AGENTS.md)](AGENTS.md) · [AI Dev Index](docs/ai/README.md) |

---

## License & Credits

### License & Scope

- The main project is open-sourced under the **MIT License** — see [LICENSE](LICENSE).
- `TwitterMediaHarvest/` retains its original **Mozilla Public License 2.0 (MPL-2.0)** — see [TwitterMediaHarvest/LICENSE](TwitterMediaHarvest/LICENSE).
- Nyxia is designed for **single-user, self-hosted personal use** in private environments. Users are responsible for complying with applicable laws and terms of service for any media they manage.

### Upstream Credits

Independently maintained by [HACHI_tw](https://github.com/huangian960209-design/NASSAV). Early architecture and foundational code trace back to these open-source projects:

- [Satoing/NASSAV](https://github.com/Satoing/NASSAV) — Original NASSAV project (MIT License)
- [Florenz0707/NASSAV](https://github.com/Florenz0707/NASSAV) — Django / Celery / Vue refactor foundation
- [EltonChou/TwitterMediaHarvest](https://github.com/EltonChou/TwitterMediaHarvest) — X (Twitter) media download browser extension upstream (Elton H.Y. Chou, MPL-2.0)
