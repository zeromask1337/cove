<img src="assets/icon.svg" width="64" height="64" alt="">

# Cove

Cove is a media player for LG webOS built around the **Cinema** design. The target is a 43-inch NanoCell running webOS 22 with a Toshiba USB drive attached to a Keenetic router.

Cinema opens in **Toshiba via Keenetic · Demo**. The [sample library](app/SOURCES.md) has six video covers sharing one [36-second silent sailboat clip](app/media/sunset.webm), six photos, a slideshow and favorites. The source button at the top right also opens a **read-only DLNA browser**. No network request is made on behalf of the library until you select a network source and connect. Resume positions and favorites last for the session.

## Run on this Mac

Use **Run Cinema** in T3 Code, double-click **Open Cove.command**, or run `npm start` for the offline lab. For direct network access, open [app/index.html](app/index.html) or the standalone export in an ordinary browser. There are no npm dependencies.

Use the arrows and Return to select an item, or click it. Escape acts as Back. **After Hours** starts with a sample resume point at 0:08. Choose **Resume** or **Start over**. In the [video player](docs/tv-playback.md), OK toggles playback. Left and Right preview a seek. Press OK to confirm or Back to cancel. Down reaches the controls, then More videos. Back closes panels, hides controls and returns to the library. In the photo viewer, OK toggles the slideshow and Left or Right changes the photo.

## Try the Toshiba on the TV

The LG player already sees the disk. Cove needs the media server’s **UPnP device description URL** or its **ContentDirectory control URL**. Get the advertised location from a UPnP client’s device details. In the device XML, look for the service type ending in `ContentDirectory:1` and its `controlURL`. Resolve a relative path against `URLBase` or the description URL. Use the server’s actual LAN IP, port and path. Cove does no discovery, accepts no router password and does not browse SMB shares.

1. On the Mac, use Node 20+ in this project. Replace `TV_IP` with the TV’s private IPv4 address. Run `npm run tv -- --direct TV_IP` to serve just Cove to the TV.
2. Open the printed address in the LG web browser. From the featured action, press **Up**, **Right** three times, then **OK**. Choose **Toshiba via Keenetic**. Enter the description URL, or choose **Use control URL** for a version 1 endpoint. Select **Connect**.
3. If the browser blocks catalog requests, stop the command with **Ctrl+C**. Start the optional catalog helper with `npm run tv -- 'CONTROL_URL' TV_IP`, replacing `CONTROL_URL` with the complete version 1 control URL, including `http://` or `https://`. Reload the printed address and choose **Toshiba via Keenetic** again. The helper supplies the address.
4. Open **Browse Folders** or the equivalent folder in the server’s language. **Up/Down** select a row. **OK** opens it. **Left** goes to the featured actions and **Right** from the list reaches paging when available. **Back** leaves the viewer or returns to the parent at the same page and row. The Cove logo reloads the server root. Use the source button to return to the demo.

**Folders** mixes files and folders. **Videos** and **Photos** filter the current server page while keeping folders available. The range counts all server entries, including unsupported ones. Previous, next and slideshow use the visible page’s files of the same kind. Network favorites are separate from demo favorites.

Both TV commands serve a temporary HTTP page on port 8788 for the specified peer. Use a trusted home network. Omitting `TV_IP` limits the page to this Mac. The optional helper runs on the Mac and sends only bounded Browse requests to the configured endpoint. Photos, artwork and video still load directly from the media server. Keep the command running for the session and press **Ctrl+C** to stop. No TV installation is involved.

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

The [generator](scripts/generate-bridge.cjs) reads [Blood's browser service declarations](controls/browser.blood) and the compiled module’s import table. It emits UTF-8 and numeric bindings and includes the [browser adapters](scripts/browser-host.cjs) for DOM updates, events, media, timers, HTTP, URLs and XML. To add a browser operation, declare it in the service and implement its primitive in the adapter. The build rejects unexpected imports and mismatched adapter argument counts. The optional [Node helper](scripts/tv.cjs) calls the same compiled Blood SOAP builder.

The build targets wasm32 with SIMD disabled. Rebuilding requires Clang with wasm32 support and wasm-ld. The build script can use the linker from Rust. See the [integration notes](docs/media-player.md) for network behavior and acceptance checks.

## TV testing

The local calibration for the NanoCell measured a balanced CPU slowdown of **3.1×** on the original Mac. The UI target is 1920 × 1080. The profile belongs to this computer. Measurements, browser sessions and local tools are ignored by Git. Without a local profile the runner shows an uncalibrated 4× estimate. To measure a TV, open TV Lab, select **Calibrate TV**, and visit the displayed address on the TV.

The Electron 11 runtime is obsolete. Use it only with trusted offline code. The app runs without Node access or network access in this lab. Test streaming, media formats, RAM and hardware decoding on a real TV. See the [LG feature inventory and Keenetic integration notes](docs/media-player.md).
