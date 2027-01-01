<img src="assets/icon.svg" width="64" height="64" alt="">

# Cove

Cove is a media player for LG webOS built around the **Cinema** design. The target is a 43-inch NanoCell running webOS 22 with a Toshiba USB drive attached to a Keenetic router.

Cinema opens in **Toshiba via Keenetic · Demo**. The [sample library](app/SOURCES.md) has six video covers sharing one [36-second silent sailboat clip](app/media/sunset.webm), six photos, a slideshow and favorites. The source button at the top right also opens a **read-only DLNA browser**. The TV launch with `--direct` searches for home media servers when the picker opens. Standalone files and the offline lab skip discovery. Resume positions and favorites last for the session.

## Run on this Mac

Use **Run Cinema** in T3 Code, double-click **Open Cove.command**, or run `npm start` for the offline lab. For direct network access, open [app/index.html](app/index.html) or the standalone export in an ordinary browser. There are no npm dependencies.

Use the arrows and Return to select an item, or click it. Escape acts as Back. **After Hours** starts with a sample resume point at 0:08. Choose **Resume** or **Start over**. In the viewer, OK toggles playback or the slideshow. Left and Right change the photo or jump ten seconds, even while paused. Down opens the other controls, and Up returns to the quick controls. The heart adds or removes a favorite. Back releases the video and restores focus to the originating tile.

## Try the Toshiba on the TV

1. Connect the Mac, TV and media server to the same trusted home network. Enable the router’s DLNA media server and share the USB folders you want to see.
2. On the Mac, use Node 20+ and run `npm run tv -- --direct TV_IP` in this project. Replace `TV_IP` with the TV’s private IPv4 address. Allow local network access if macOS asks.
3. Open the printed address in the LG browser. Give Cove a few seconds to look for media servers. Use **Up/Down** and **OK** to choose the advertised name. For a USB drive on the router, look for the router’s name, which may differ from the drive label. **More servers** cycles through additional results.
4. Open **Browse Folders** or the equivalent folder in the server’s language. **Up/Down** select a row. **OK** opens it. **Left** goes to the featured actions and **Right** from the list reaches paging when available. **Back** leaves the viewer or returns to the parent at the same page and row. The Cove logo reloads the server root. Use the source button to change servers.

If a server is missing, check DLNA sharing, the Mac’s local network permission and whether guest Wi-Fi isolates devices. Choose **Refresh** to search again. Discovery uses a local IPv4 UPnP multicast request from the Mac. It needs no router password and does not browse SMB shares.

**Manual fallback.** Select **Enter URL**, enter the UPnP device description URL shown by a UPnP client, then choose **Connect**. Alternatively choose **Use control URL** and enter a full version 1 ContentDirectory URL. Manual entries connect directly from the TV browser and require CORS. If blocked, stop Cove with **Ctrl+C** and run `npm run tv -- 'CONTROL_URL' TV_IP` with the complete version 1 control URL. Reload and select the configured network source. This mode skips discovery. In the device XML, resolve the service’s relative `controlURL` against `URLBase` or the description URL.

**Folders** mixes files and folders. **Videos** and **Photos** filter the current server page while keeping folders available. The range counts all server entries, including unsupported ones. Previous, next and slideshow use the visible page’s files of the same kind. Network favorites are separate from demo favorites.

Both TV commands serve a temporary HTTP page on port 8788 for the specified peer. Use a trusted home network. Omitting `TV_IP` limits the page to this Mac and skips LAN multicast. For discovered or preconfigured servers, the Mac sends read-only catalog requests to the selected endpoint. Photos, artwork and video still load directly from the media server. Keep the command running for the session and press **Ctrl+C** to stop. No TV installation is involved.

The network path has been tested with a loopback fixture in Chromium 87. The actual DLNA service, browser access, Magic Remote behavior, media formats and seeking still need [verification on the TV](docs/media-player.md#5-acceptance-checks-for-cinema).

## Development

| Command | Purpose |
|---|---|
| `npm run setup` | Install the pinned Blood and desktop tools locally on Apple Silicon macOS with Rosetta and Node 20+. |
| `npm run build` | Check and test the Blood app, compile it to WebAssembly, generate the browser bridge and export `dist/Cove.html`. |
| `npm run export` | Rebuild just the standalone HTML using the checked-in bridge and embedded WebAssembly. |
| `npm test` | Run unit checks, offline Cinema playback and the isolated network suite in Chromium 87. |
| `npm run test:network` | Exercise both TV launch modes with a loopback DLNA fixture and the pinned desktop runtime. |
| `npm run lab` | Open the separate benchmark and calibration dashboard. |
| `npm run lab:build` | Rebuild the benchmark module. |
| `npm run lab:test` | Check both TV profiles and the benchmark interface. |

### Where to make changes

Cove's application logic lives in [Blood](controls/). [The event handler](controls/app.blood) owns remote input, navigation and screen transitions. [The library](controls/library.blood) tracks folders, favorites and saved positions. [The player](controls/player.blood) handles playback and slideshow events. [The DLNA client](controls/dlna.blood) builds SOAP requests and interprets XML. [The view](controls/view.blood) produces the markup and focus rows. [CSS](app/style.css) controls the layout.

Run `npm run build` after editing Blood. Commit the regenerated [bridge](app/bridge.js) alongside your source changes. The bridge is the only script loaded by [the player](app/index.html). It embeds the compiled module so both the local player and standalone export open without a server. Chromium 87 loads the module asynchronously.

The [generator](scripts/generate-bridge.cjs) reads [Blood's browser service declarations](controls/browser.blood) and the compiled module’s import table. It emits UTF-8 and numeric bindings and includes the [browser adapters](scripts/browser-host.cjs) for DOM updates, events, media, timers, HTTP, URLs and XML. To add a browser operation, declare it in the service and implement its primitive in the adapter. The build rejects unexpected imports and mismatched adapter argument counts. The [Node helper](scripts/tv.cjs) calls the same compiled Blood SOAP builder. [SSDP discovery](scripts/discovery.cjs) reads device descriptions with macOS’s built-in `/usr/bin/xmllint`. The [picker](controls/discovery.blood) handles discovery results and remote navigation.

The build targets wasm32 with SIMD disabled. Rebuilding requires Clang with wasm32 support and wasm-ld. The build script can use the linker from Rust. See the [integration notes](docs/media-player.md) for network behavior and acceptance checks.

## TV testing

The local calibration for the NanoCell measured a balanced CPU slowdown of **3.1×** on the original Mac. The UI target is 1920 × 1080. The profile belongs to this computer. Measurements, browser sessions and local tools are ignored by Git. Without a local profile the runner shows an uncalibrated 4× estimate. To measure a TV, open TV Lab, select **Calibrate TV**, and visit the displayed address on the TV.

The Electron 11 runtime is obsolete. Use it only with trusted offline code. The app runs without Node access or network access in this lab. Test streaming, media formats, RAM and hardware decoding on a real TV. See the [LG feature inventory and Keenetic integration notes](docs/media-player.md).
