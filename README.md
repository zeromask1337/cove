<img src="assets/icon.svg" width="64" height="64" alt="">

# Cove

Cove is a media player for LG webOS built around the **Cinema** design. The target is a 43-inch NanoCell running webOS 22 with a Toshiba USB drive attached to a Keenetic router.

Cove opens on **Choose a source**. The TV launch discovers DLNA servers on your home network. Select a server to browse its read-only library, or enter its address manually. The app and standalone export include no videos or photos. Cove requests a library only when you connect. Favorites and resume positions stay in memory until you change servers or reload the page.

## Run on this Mac

Open [app/index.html](app/index.html) or the standalone export in an ordinary browser for direct network access. **Run Cinema** in T3 Code, **Open Cove.command** and `npm start` launch the offline TV lab, where you can test the chooser and address form. The lab blocks network requests. There are no npm dependencies. The preview tests require FFmpeg on your PATH.

Use the arrows and Return to select an item, or click it. Escape acts as Back. For a partially watched video, choose **Resume** or **Start over**. In the [video player](docs/tv-playback.md), OK toggles playback. Down from the timeline reaches Play/Pause. Up from any button in that row hides the controls without changing playback. Press Left or Right with the controls hidden or the timeline focused to preview a seek, then OK to confirm or Back to cancel. From full screen, Up or Down reveals Play/Pause. Press Down once more to read the description, then Back to return to Play/Pause. More videos is on the left of the controls. Back closes panels, hides controls and returns to the library. In the photo viewer, OK toggles the slideshow and Left or Right changes the photo.

## Try the Toshiba on the TV

1. Connect the Mac, TV and media server to the same trusted home network. Enable the router’s DLNA media server and share the USB folders you want to see.
2. On the Mac, use Node 20+ and run `npm run tv -- --direct TV_IP` in this project. Replace `TV_IP` with the TV’s private IPv4 address. Allow local network access if macOS asks.
3. Open the printed address in the LG browser. Give Cove a few seconds to look for media servers. Use **Up/Down** and **OK** to choose the advertised name. For a USB drive on the router, look for the router’s name, which may differ from the drive label. **More servers** cycles through additional results.
4. Open **Browse Folders** or the equivalent folder in the server’s language. **Up/Down** select a row. **OK** opens it. **Left** goes to the featured actions. **Back** leaves the viewer or returns to the parent at the same row. The Cove logo reloads the server root. Use the source button to change servers.

If a server is missing, check DLNA sharing, the Mac’s local network permission and whether guest Wi-Fi isolates devices. Choose **Refresh** to search again. Discovery uses a local IPv4 UPnP multicast request from the Mac. It needs no router password and does not browse SMB shares.

**Manual fallback.** Select **Enter URL**, enter the UPnP device description URL shown by a UPnP client, then choose **Connect**. Alternatively choose **Use control URL** and enter a full version 1 ContentDirectory URL. Manual entries connect directly from the TV browser and require CORS. If blocked, stop Cove with **Ctrl+C** and run `npm run tv -- 'CONTROL_URL' TV_IP` with the complete version 1 control URL. Reload and select the configured network source. This mode skips discovery. In the device XML, resolve the service’s relative `controlURL` against `URLBase` or the description URL.

The ring beside the source name turns while Cove scans the folder tree in the background. Each folder opens as a single list once all of its entries are available. The counter shows your position in that list. **Folders** mixes files and folders. **Videos** and **Photos** filter the entire folder while keeping subfolders available. Previous, next and slideshow use files of the same kind throughout the folder.

**[Library previews](docs/library-previews.md)** appear beside files and behind the selected title. Selecting a folder displays its stack of up to three photos or video frames as overlapping prints above the folder name. For files without usable artwork, Cove samples the original automatically. Install FFmpeg on the Mac for WMV previews and the best results with large photos and other videos. Without it, decoding depends on the TV browser. Cove reuses up to 2 MiB of thumbnails in memory until reload. An icon means the preview is pending or unavailable. You can still open the file.

Both TV commands serve a temporary HTTP page on port 8788 for the specified peer. Use a trusted home network. Omitting `TV_IP` limits the page to this Mac and skips LAN multicast. For discovered or preconfigured servers, the Mac sends read-only catalog requests and can fetch bounded preview samples from listed resources. Full photo viewing and video playback go directly to the media server. Keep the command running for the session and press **Ctrl+C** to stop. No TV installation is involved.

The network path has been tested with a loopback fixture in Chromium 87. The actual DLNA service, browser access, Magic Remote behavior, media formats and seeking still need [verification on the TV](docs/media-player.md#5-acceptance-checks-for-cinema).

## Development

| Command | Purpose |
|---|---|
| `npm run setup` | Install pinned Blood on Linux x64 or Apple Silicon macOS. The Mac setup also installs the desktop runtime and requires Rosetta. |
| `npm run build` | Check and test the Blood app, compile it to WebAssembly, generate the browser bridge and export `dist/Cove.html`. |
| `npm run export` | Rebuild just the standalone HTML using the checked-in bridge and embedded WebAssembly. |
| `npm run test:unit` | Run Node tests against the current player bridge and lab module, including loopback DLNA fixtures. |
| `npm test` | On macOS, run unit checks, the offline chooser and the isolated DLNA playback suite in Chromium 87. |
| `npm run test:network` | Exercise both TV launch modes with a loopback DLNA fixture, [test-only media](tests/media/) and the pinned desktop runtime. |
| `npm run lab` | Open the separate benchmark and calibration dashboard. |
| `npm run lab:build` | Rebuild the benchmark module. |
| `npm run lab:test` | Check both TV profiles and the benchmark interface. |

### Continuous integration

[Cove CI](.github/workflows/ci.yml) runs on pull requests and pushes to `master`. It tests the checked-in player and lab, checks and tests both Blood packages, rebuilds their WebAssembly, exports `dist/Cove.html` and repeats the Node tests. The Linux and Mac toolchains can emit different bytes, so CI tests both builds for behavior. The Chromium 87 desktop and playback checks still require `npm test` on a Mac.

[zeromask-labs/cove](https://github.com/zeromask-labs/cove) uses [Blacksmith’s Ubuntu 24.04 x64 runner](https://docs.blacksmith.sh/blacksmith-runners/overview). Personal forks and organizations without the opt-in use GitHub-hosted `ubuntu-24.04`.

To enable Blacksmith in another [GitHub organization](https://docs.blacksmith.sh/introduction/quickstart), enable GitHub Actions, grant the [Blacksmith GitHub App](https://app.blacksmith.sh) access to the repository, then set the Actions repository variable `BLACKSMITH_ENABLED` to `true` under **Settings → Secrets and variables → Actions → Variables**. No repository secrets are needed. If a job stays queued for `blacksmith-2vcpu-ubuntu-2404`, check app access or remove the variable and start a new run.

To reproduce CI, use a fresh checkout on Ubuntu 24.04 x64 with Node 24 and npm. The builds overwrite `app/bridge.js` and `lab/engine.wasm`.

```sh
sudo apt-get update
sudo apt-get install -y --no-install-recommends ca-certificates curl perl clang lld libxml2-utils ffmpeg
npm run setup
npm run test:unit
npm run build
test -s dist/Cove.html
npm run lab:build
npm run test:unit
```

### Where to make changes

Cove's application logic lives in [Blood](controls/). [The event handler](controls/app.blood) owns remote input, navigation and screen transitions. [The library](controls/library.blood) tracks folders, favorites and saved positions. [The player](controls/player.blood) handles playback and slideshow events. [The DLNA client](controls/dlna.blood) builds SOAP requests and interprets XML. [The view](controls/view.blood) produces the markup and focus rows. [CSS](app/style.css) controls the layout.

Run `npm run build` after editing Blood. Commit the regenerated [bridge](app/bridge.js) alongside your source changes. The bridge is the only script loaded by [the player](app/index.html). It embeds the compiled module so both the local player and standalone export open without a server. Chromium 87 loads the module asynchronously.

The [generator](scripts/generate-bridge.cjs) reads [Blood's browser service declarations](controls/browser.blood) and the compiled module’s import table. It emits UTF-8 and numeric bindings and includes the [browser adapters](scripts/browser-host.cjs) for DOM updates, events, media, timers, HTTP, URLs and XML, plus the [preview loader](scripts/previews.cjs). To add a browser operation, declare it in the service and implement its primitive in the adapter. The build rejects unexpected imports and mismatched adapter argument counts. The [Node helper](scripts/tv.cjs) calls the same compiled Blood SOAP builder. [SSDP discovery](scripts/discovery.cjs) reads device descriptions with macOS’s built-in `/usr/bin/xmllint`. The [picker](controls/discovery.blood) handles discovery results and remote navigation.

The build targets wasm32 with SIMD disabled. Rebuilding requires Clang with wasm32 support and wasm-ld. The build script can use the linker from Rust. See the [integration notes](docs/media-player.md) for network behavior and acceptance checks.

## TV testing

For an existing macOS Cove Spaces setup, [update the simulator launcher](scripts/simulator/) to keep the LG remote beside the TV on fresh launches and reused workspaces.

The local calibration for the NanoCell measured a balanced CPU slowdown of **3.1×** on the original Mac. The UI target is 1920 × 1080. The profile belongs to this computer. Measurements, browser sessions and local tools are ignored by Git. Without a local profile the runner shows an uncalibrated 4× estimate. To measure a TV, open TV Lab, select **Calibrate TV**, and visit the displayed address on the TV.

The Electron 11 runtime is obsolete. Use it only with trusted offline code. The app runs without Node access or network access in this lab. Test streaming, media formats, RAM and hardware decoding on a real TV. See the [LG feature inventory and Keenetic integration notes](docs/media-player.md).
