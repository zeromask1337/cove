<img src="assets/icon.svg" width="64" height="64" alt="">

# Cove

Cove is a media player for LG webOS built around the **Cinema** design. The target is a 43-inch NanoCell running webOS 22 with a Toshiba USB drive attached to a Keenetic router.

The current prototype opens directly in Cinema. It includes a video shelf, photo viewer, slideshow, favorites and session resume. Video controls operate a timed still preview. All content is from the [sample library](app/SOURCES.md). Connecting the router and decoding real video are the next milestones.

## Run on this Mac

Use **Run Cinema** in T3 Code, double-click **Open Cove.command**, or run `npm start`. For an ordinary browser, open [app/index.html](app/index.html). There are no npm dependencies.

Use the arrows and Return to select an item. Escape acts as Back. In the viewer, Left and Right change the photo or jump ten seconds. Down opens the other controls, and Up returns to the quick controls. The heart adds or removes a favorite.

## Development

| Command | Purpose |
|---|---|
| `npm run setup` | Install the pinned Blood and desktop tools locally on Apple Silicon macOS with Rosetta and Node 20+. |
| `npm run build` | Check and test the Blood controls, compile to WebAssembly, then export a single offline file in `dist/Cove.html`. |
| `npm run export` | Rebuild just the standalone HTML using the checked-in controls. |
| `npm test` | Run unit checks and exercise Cinema with keys and clicks in Chromium 87. |
| `npm run lab` | Open the separate benchmark and calibration dashboard. |
| `npm run lab:build` | Rebuild the benchmark module. |
| `npm run lab:test` | Check both TV profiles and the benchmark interface. |

The Blood source is in [controls/navigation.blood](controls/navigation.blood). The browser layer in [app](app/) connects remote input and the viewer to the compiled module. The build targets freestanding wasm32 with SIMD disabled. Rebuilding requires Clang with wasm32 support and wasm-ld. The build script can use the linker from Rust. Commit regenerated `app/controls.js` with any changes to the Blood code.

## TV testing

The local calibration for the NanoCell measured a balanced CPU slowdown of **3.1×** on the original Mac. The UI target is 1920 × 1080. The profile belongs to this computer. Measurements, browser sessions and local tools are ignored by Git. Without a local profile the runner shows an uncalibrated 4× estimate. To measure a TV, open TV Lab, select **Calibrate TV**, and visit the displayed address on the TV.

The Electron 11 runtime is obsolete. Use it only with trusted offline code. The app runs without Node access or network access in this lab. Test streaming, media formats, RAM and hardware decoding on a real TV. See the [LG feature inventory and Keenetic integration notes](docs/media-player.md).
