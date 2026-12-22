# Asai

A local sample browser for macOS and Windows. Search by tag, key or BPM, audition samples, and drag the original files into your DAW.

![Alt text](/asai_mac.png?raw=true "Asai on MacOS")

## Build from source

Install Node.js 22.18+ with npm, stable Rust, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

Run `npm ci` from the project root, then build on your target OS.

| Platform | Command | Output |
| --- | --- | --- |
| macOS | `npm run build:mac` | `src-tauri/target/release/bundle/macos/Asai.app` |
| Windows | `npm run tauri build -- --bundles nsis` | `src-tauri/target/release/bundle/nsis/` |

For development, run `npm run tauri dev`.
