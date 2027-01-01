<img src="assets/icon.svg" width="64" height="64" alt="">

# Cove

Cove is a media player for LG webOS built around the **Cinema** design. The target is a 43-inch NanoCell running webOS 22 with a Toshiba USB drive attached to a Keenetic router.

Cinema plays local video through an HTML video element. All six video covers use the same [36-second silent sailboat clip](app/media/sunset.webm), with separate resume positions for each title. The [sample library](app/SOURCES.md) also includes six photos, a slideshow and favorites. Watch positions and favorites last for the current session. The source labeled **Toshiba via Keenetic · Demo** uses only project files.

## Run on this Mac

Use **Run Cinema** in T3 Code, double-click **Open Cove.command**, or run `npm start`. For an ordinary browser, open [app/index.html](app/index.html). There are no npm dependencies.

Use the arrows and Return to select an item, or click it. Escape acts as Back. **After Hours** starts with a sample resume point at 0:08. Choose **Resume** or **Start over**. In the viewer, OK toggles playback or the slideshow. Left and Right change the photo or jump ten seconds, even while paused. Down opens the other controls, and Up returns to the quick controls. The heart adds or removes a favorite. Back releases the video and restores focus to the originating tile.

## Development

| Command | Purpose |
|---|---|
| `npm run setup` | Install the pinned Blood and desktop tools locally on Apple Silicon macOS with Rosetta and Node 20+. |
| `npm run build` | Check and test the Blood controls, compile to WebAssembly, then export a single offline file in `dist/Cove.html`. |
| `npm run export` | Rebuild just the standalone HTML using the checked-in controls. |
| `npm test` | Run unit checks and exercise real video playback, error recovery, focus and photos with keys and clicks in Chromium 87. |
| `npm run lab` | Open the separate benchmark and calibration dashboard. |
| `npm run lab:build` | Rebuild the benchmark module. |
| `npm run lab:test` | Check both TV profiles and the benchmark interface. |

[Blood](controls/navigation.blood) handles selection, ten-second jumps and resume boundaries. The player remembers positions from three seconds in until the last two seconds. [The browser layer](app/playback.js) uses media events for timing, checks seek ranges and keeps one video element mounted while [Cinema](app/ui.js) redraws the controls. Both the app and the standalone export work without a server.

[The demo source](app/source.js) lists the immediate children of a folder by ID. Media records carry stable IDs, parent IDs, artwork and playback URLs. This is a synchronous local catalog. A future Keenetic adapter still needs asynchronous folder browsing and real server URLs. See the [integration notes](docs/media-player.md).

The build targets freestanding wasm32 with SIMD disabled. Rebuilding requires Clang with wasm32 support and wasm-ld. The build script can use the linker from Rust. Commit regenerated `app/controls.js` with any changes to the Blood code.

## TV testing

The local calibration for the NanoCell measured a balanced CPU slowdown of **3.1×** on the original Mac. The UI target is 1920 × 1080. The profile belongs to this computer. Measurements, browser sessions and local tools are ignored by Git. Without a local profile the runner shows an uncalibrated 4× estimate. To measure a TV, open TV Lab, select **Calibrate TV**, and visit the displayed address on the TV.

The Electron 11 runtime is obsolete. Use it only with trusted offline code. The app runs without Node access or network access in this lab. Test streaming, media formats, RAM and hardware decoding on a real TV. See the [LG feature inventory and Keenetic integration notes](docs/media-player.md).
