# Claude Desktop Assistant

Claude Desktop Assistant is a macOS desktop app for managing MCP proxy servers, Claude 3p local MCP entries, and Claude skills in one place.

## Features

- Manage MCP proxy servers with per-tool allow/block policy
- Start, stop, and monitor upstream SSE / STDIO MCP connections
- View tool call statistics with persistent history
- Manage Claude 3p `mcpServers` entries for local STDIO servers
- Browse and edit personal Claude Skills, and inspect plugin/runtime skills
- Generate and trust local HTTPS certificates for Claude-to-local connections

## Current platform status

- macOS: supported in this release
- Windows: not fully adapted yet

## Important release note

The packaged app bundles the Node sidecar script and its dependencies, but still requires a system `node` runtime in `PATH` for now.

Recommended:

- Node.js 20+

## Development

```bash
npm install
cd server && npm install && cd ..
npm run tauri:dev
```

## Build

```bash
npm run tauri:build
```

That release build will:

- build the frontend
- build the sidecar server
- stage bundled sidecar resources into `src-tauri/resources-runtime/sidecar`
- produce the Tauri app bundle / installer

## Repository hygiene

This repository intentionally does not include:

- local Claude / Claude 3p config files
- local MCP runtime state
- generated certificates
- personal settings, stats, or cache files

## License

Private/internal for now unless you add a license before public redistribution.
