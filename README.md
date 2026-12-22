# Asai

A local sample browser for macOS and Windows. Search by tag, key or BPM, audition samples, and drag the original files into your DAW.

![Asai sample browser on macOS](/asai_mac.png?raw=true)

## Download Asai

Open [Releases](https://github.com/athervg/AsaiAudioManager/releases) and expand **Assets** under the latest release. Choose the file for your computer.

- **macOS (Apple Silicon or Intel)** — Open `Asai-macOS-universal.dmg` and drag **Asai** into **Applications**.
- **Windows (x64)** — Run `Asai-Windows-x64-setup.exe` and follow the installer.

The Mac app is ad-hoc signed and hasn't been notarized by Apple. The Windows installer is unsigned. Your operating system may warn you or block the first launch.

Open Asai and click **Link folder** to index your samples, including all subfolders.

## Build from source

You can skip this section if you downloaded an installer.

Build on the computer where you want to use Asai. The first build downloads several components and can take a while. Keep your internet connection active until it finishes.

### 1. Install the tools

On either platform, download the [Node.js LTS installer](https://nodejs.org/en/download) (version 22.18 or newer). Keep the default options to include npm, which downloads Asai’s JavaScript dependencies.

Then follow the steps for your operating system.

**macOS**

1. Press **Command + Space**, search for **Terminal**, and open it.
2. Run `xcode-select --install` and follow the prompts. If Apple's Command Line Tools are already installed, continue to the next step.
3. Visit [Rustup](https://rustup.rs/), paste the Mac installation command into Terminal, and press Return. Choose the default installation.

**Windows**

1. Run the [Microsoft C++ Build Tools installer](https://visualstudio.microsoft.com/visual-cpp-build-tools/). Select **Desktop development with C++**, keep the recommended components checked, and click **Install**.
2. Most Windows PCs already have Microsoft Edge WebView2 Runtime. If yours is missing it, download and run the [Evergreen Bootstrapper](https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section).
3. Download and run `rustup-init.exe` from [Rustup](https://rustup.rs/). Choose the default installation.

### 2. Download and open the project

On this GitHub page, click **Code → Download ZIP**. Extract the ZIP and find the folder containing `package.json`. Open a fresh terminal in that folder so it picks up the tools you installed.

- **macOS** — Quit and reopen Terminal. Type `cd` followed by a space, drag the folder from Finder into Terminal, then press Return.
- **Windows** — Open the folder in File Explorer, type `powershell` in the address bar, and press Enter.

Run `node --version` and `cargo --version` separately. Both should print version numbers. If either command is missing, restart your computer and check the [Tauri setup guide](https://v2.tauri.app/start/prerequisites/).

### 3. Build and install

Run each line separately. Wait for it to finish before entering the next one. If a command reports an error, stop there.

**macOS**

```sh
npm ci
npm run build:mac
open src-tauri/target/release/bundle/macos
```

Drag **Asai.app** from the Finder window into **Applications**, then open it from there.

**Windows**

```powershell
npm.cmd ci
npm.cmd run tauri build -- --bundles nsis
explorer.exe .\src-tauri\target\release\bundle\nsis
```

Double-click the file ending in **-setup.exe** and follow the installer. Open **Asai** from the Start menu.

## Development

After installing dependencies with `npm ci`, run `npm run tauri dev` to launch Asai from source. In PowerShell, use `npm.cmd` in place of `npm`. Press **Ctrl + C** in the terminal to stop.

## Publishing a release

Use **Actions → Build installers → Run workflow** to test both builds without publishing. Download the results from the workflow run's **Artifacts** section.

To distribute Asai, publish a GitHub release from a commit containing the workflow. Use a tag like `v1.2.3` to set the app version. Other tag formats use the version in `src-tauri/tauri.conf.json`. Both installers appear under **Assets** once both builds pass. This requires [release immutability](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) to be off so GitHub Actions can attach files after publication.
