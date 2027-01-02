# A media player for a Toshiba drive on Keenetic

**Cinema is the chosen design.** Start at the source chooser. Pair a focused file preview with a list of the current folder’s entries. Keep the selected file and playback position when navigating back. The original three-way prototype is preserved in Scratch.

This review covers the consumer **LG 43NANO769QA** and the European webOS 22 guide. It combines documented behavior, LG's published interface example and design judgments for a single shared disk. It is not a hands-on inspection of the installed player. Firmware, region, media source and file format affect which controls appear. LG lists [webOS 22 for this model](https://www.lg.com/de/tvs-und-soundbars/nanocell/43nano769qa/).

See [Cove’s video player](tv-playback.md) for the current remote and pointer controls, settings, caption support and autoplay rules.

## 1. Feature inventory

The rows below cover the Media Player functions in LG's guide, sections 5.8–5.11, with the related source and format rules. They describe the **existing LG software**. The Cinema prototype implements a subset. Live TV recordings, screen mirroring, input management and the separate art gallery are outside the player.

### Sources and library

See LG's [device selection and player controls, §§5.1, 5.7–5.8](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu04/eng.html#2923), [network sharing, §5.13](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu04/eng.html#3256) and [illustrated filter menu](https://www.lg.com/us/support/help-library/lg-tv-how-to-view-files-from-a-usb-storage-device--1441914011769).

| Area | What LG provides | Decision for this drive |
|---|---|---|
| Sources | Launch from Home, choose a device, open attached USB storage or browse a shared media source. Home Dashboard also exposes connected devices. | Remember the chosen server and folder. Keep Change source available. |
| Browsing | Open folders and files, see thumbnail tiles, file names and folder symbols. The USB example also shows the path and drive capacity. | Offer a list with a preview as well as a photo grid. Only show capacity when known. |
| Filtering | Everything, combined photos and videos, photos alone, videos alone or music alone. | Keep mixed folders. Make the active filter and its scope obvious. |
| Organization | Change the view and sort order. Group music by tags such as artist or album. | Remember the view and sort order per folder. Use natural order for numbered episodes. |
| Finding files | Launch LG Search. Its presence does not establish that it searches every shared filename. | Offer search scoped to the current source, with an explicit indication of coverage. |
| Batch operations | Select multiple items for playback. Delete selected items on eligible storage. LG excludes files shared from another device from deletion. | Keep the disk read-only. Add to queue and remove from favorites are local operations. |
| Player utilities | Jump back to now-playing music, open the guide, quit through the menu or close at the top. | Keep a single route back to playback, one exit path and contextual help. |

### Photos

LG describes the [viewer and slideshow, §5.9](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu04/eng.html#3004).

| Area | What LG provides | Decision |
|---|---|---|
| Viewing | Open the image, go to the previous or next item, rotate, zoom in or out and choose a display size. | Keep. Show the position in the album and restore it after Back. |
| Slideshow | Start a slideshow, set the interval and transition effect, select music from storage for accompaniment. | Put Start on the album. Put interval and effect with the slideshow. Defer soundtracks. |
| Panoramas | Optional interactive 360° viewing. Ordinary photos can look distorted in this mode. | Offer later for recognized panoramas on tested hardware. |

### Videos

LG documents the [transport and options, §5.10](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu04/eng.html#3068).

| Area | What LG provides | Decision |
|---|---|---|
| Transport | Play, pause, previous file, next file, ten-second jumps with Left and Right, fast reverse and fast forward at higher rates. | Keep the familiar jumps. Show the destination immediately. Check whether the stream can seek. |
| Continuity | Repeat settings and an option to continue from the last position. | Put Resume with a timestamp and Start over beside the title. Preserve distinct positions for duplicate names. |
| Playback choices | Adjust speed, change the audio track and configure subtitles. | Bring tracks and captions into one labeled panel. Show the current choice. Verify support file by file. |
| Orientation | Rotate a video or view a compatible spherical video in 360° mode on supported models. | Keep rotation as a secondary action. Defer spherical rendering. |

### Music

See [LG's music player, §5.11](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu04/eng.html#3149).

| Area | What LG provides | Decision |
|---|---|---|
| Listening | Choose and play a track, shuffle, repeat, return to the music screen and listen with the display switched off. | Keep basic transport and queue for a later music release. Check platform access before promising display power control. |
| Lyrics | Display supplied lyrics, jump from a timed line to the corresponding position on supported tracks and adjust synchronization. | Defer until music is a priority. The result depends on the file's metadata. |

### File compatibility is part of the feature set

- **Native player.** LG lists JPEG, PNG, BMP and selected HEIF, HEIC and AVIF images. Music includes MP3, PCM WAV, Vorbis in Ogg, WMA and FLAC. Video compatibility depends on the combination of container, video codec, audio codec, resolution, level and bitrate. For example, two MKV files can behave differently. See [LG's format tables, §§9.1–9.3](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu02/eng.html).
- **Captions.** The built-in guide lists external formats including SRT, SMI, SUB, ASS, SSA, TXT, PSB and DCS, plus some embedded MKV and MP4 subtitles. A server may omit the separate text file. LG's [webOS 22 app specification](https://webostv.developer.lge.com/develop/specifications/video-audio-220) lists WebVTT for web apps. Test a VTT track first. Consider local conversion only when the original text is actually available.
- **Network.** LG warns that a very large catalog can omit items beyond 40,000. [Keenetic's Media Server guide](https://support.keenetic.com/titan/kn-1811/en/19088.html) also warns that the client and stream can limit rewind, resume and subtitle choice. A faster interface cannot make a server expose missing files or tracks.

## 2. Functional changes in priority order

The priority reflects the cost of failure when browsing one shared drive with a remote. The proposed behaviors are design targets.

| Priority | Risk in this setup | Change and acceptance check |
|---|---|---|
| First | A router may advertise its own name. An empty index, missing disk and disconnected server can all leave someone looking for the same folder. | Show the server’s advertised name when available. Distinguish an unreachable host, a reachable library with no results and a failed item. Offer Retry or Change source. Say “indexing” only when the server confirms it. |
| First | A server catalog can be large, partial or slow to produce thumbnails. Fetching everything before showing the first folder wastes remote presses. | Scan in the background, publish complete folders, reuse visible rows and bound thumbnail memory. Test a large nested folder with images deliberately delayed. Never report a partial count as complete. |
| First | Stopping halfway through a movie is expensive if the next session starts at zero or resumes the wrong copy. | Remember server, stable object ID or path, duration and position locally. Validate identity after a rescan. If seek fails, keep the timestamp and offer playback from the beginning. Test two files with the same name. |
| First | An unsupported audio stream can look like a broken connection. The native player's capabilities exceed what a web app can assume. | Separate loading, buffering, failed fetch and decode failure. Retain the selected row on failure. Show alternate tracks only when available. Test an unsupported file beside a playable one. |
| First | Visiting a folder repeatedly or going Back after viewing a photo can force extra navigation if the row is lost. | Save the path, sort, filter, focused item and visible range. Restore the same object on Back, or its nearest neighbor if removed. |
| Next | Sorting human-numbered files alphabetically can put episode 10 before episode 2. Global search is a poor match for an individual disk. | Compare numeric chunks and scope results to this library. Show where a match came from and whether the search is incomplete. |
| Next | Selection playback is useful for a family album, but the order of the next items can be unclear. | Preview the queue, allow reorder and removal, and let the slideshow follow the displayed order. Save favorites independently of the files. |
| Later | Lyrics, background music, 360° viewing and advanced playback rates are specialized and source-dependent. | Preserve room for them without putting them in the primary navigation. Verify each on the actual set before offering it. |

## 3. Interface changes

The first five observations come from [LG's published device and filter example](https://www.lg.com/us/support/help-library/lg-tv-how-to-view-files-from-a-usb-storage-device--1441914011769) or its [control descriptions](https://kr.eguide.lgappstv.com/manual/w22_mr15/w22_eu04/eng.html#2923). The example shows a USB device. It establishes the interface pattern, not the precise appearance of your network view.

| Existing pattern | Why it can get in the way | Proposed replacement |
|---|---|---|
| Small labels underneath square tiles and an abbreviated device name | Similar filenames and long episode names are difficult to distinguish from the sofa. | Align names in a list. Give the selected item a separate title, full filename and metadata. Preserve the final episode number and extension. |
| A folder symbol over photographic artwork | A folder and a playable file can have similar covers. | Use a folder outline, an item count when known and an Open action. Give media a duration or photo position. |
| The type menu opens over the grid | It hides some of the very items whose visibility the setting changes. | Keep the current scope visible. Offer a compact, labeled filter row or a dedicated chooser that restores focus. |
| View, sort and selection share the overflow menu with help and exit | Frequent browsing actions compete with infrequent ones. | Place sort near the folder name and selection near the files. Keep one predictable Back path. |
| Several playback settings live behind OK, More and Options | A viewer may miss an available audio track or restart a long film unintentionally. | Put Resume and Start over on the selected item. Keep the primary transport short, with Audio and Subtitles visible when supported. |
| One grid must serve both photos and videos | A movie needs duration and progress. Photos benefit from seeing several related images at once. | Keep the path and controls consistent while changing density by content. Keep the Cinema layout for both tabs. |

**Remote acceptance criteria.** Use a high-contrast fill for focus and keep the current selection visible separately. Avoid outlines, borders and shadow rings as focus indicators. Arrow keys, OK and Back must reach every primary action without a pointer. A pointer click must update the same selection. Back dismisses a panel, then returns to the previous item, then goes up a folder. Test from the sofa and keep important UI clear of the screen edges. See LG's [Magic Remote guide](https://webostv.developer.lge.com/develop/guides/magic-remote), [design principles](https://webostv.developer.lge.com/develop/guides/design-principles) and [safe area](https://webostv.developer.lge.com/develop/guides/overscan).

## 4. What the Toshiba and Keenetic change

The drive plugs into the router. The TV can only see what the router shares. The exact Keenetic model, installed components and settings are unknown. No router configuration or personal files were accessed.

1. **Start with the existing media server if available.** [Keenetic Media Server](https://support.keenetic.com/titan/kn-1811/en/19088.html) indexes selected USB folders and advertises a DLNA library on the enabled home network. The advertised name can be the router model. Its **Browse Folders** hierarchy is the closest fit for this project. A folder omitted from the index may still exist on the Toshiba.
2. **Treat SMB separately.** [Keenetic's file sharing component](https://support.keenetic.com/hero/kn-1011/en/20533-troubleshoot-usb-drive-access-via-windows-network.html) exposes a filesystem share. If the disk is SMB-only, evaluate a small read-only adapter on an always-on LAN device that lists authorized folders and serves byte-range HTTP requests. This would add a dependency. Avoid requiring it if direct DLNA access works.
3. **Prove the network path early.** From a packaged test app on the TV, try a known server address, a folder listing, a photo, a playable video, a seek and a subtitle. Check discovery permissions, cross-origin access, stable IDs and byte ranges independently. The built-in LG app seeing a source does not prove a third-party app can use the same APIs. Keep router administration outside the media app.
4. **Use the calibrated lab for interaction.** The NanoCell preset approximates CPU and layout work at 3.1×. The lab blocks network requests to custom apps. Verify network throughput, video decoding, hardware overlays, subtitles, HDR and memory on the TV. No TV performance conclusion follows from a working mockup.

### Cove’s network implementation

The [TV launch instructions](../README.md#try-the-toshiba-on-the-tv) use the existing server. With `--direct TV_IP`, the source picker requests discovery on startup and on **Refresh**. The Mac sends a MediaServer:1 SSDP M-SEARCH to 239.255.255.250 on UDP port 1900 with TTL 1 over the TV-facing interface. The search lasts 2.3 seconds and considers up to 12 distinct description URLs. It does not scan addresses or ports. Standalone files and the fixed-URL helper skip this step.

Discovery requires a private IPv4 reply from the same subnet and an HTTP(S) location on the sender’s IP. The Mac reads each description (256 KiB maximum, three-second request timeout) and checks the advertised device ID, MediaServer type and ContentDirectory. It uses the friendly name, URL base and service version from the XML. The picker sends an opaque server ID with each Browse request. The Mac resolves IDs against its latest successful discovery results. Playback still flows from the server to the TV. The Mac can relay small preview samples. If multicast is blocked, **Enter URL** connects directly using the device description or a version 1 control URL. Starting from a description, Cove resolves the advertised ContentDirectory endpoint and service version. The configured URL, control endpoint, artwork and media must share an HTTP(S) origin. Use the same IP spelling and port the server advertises. Another host or port, redirected catalog requests and credentials in URLs are unsupported.

If the active server misses a search, the helper stops forwarding Browse requests to it. Choose **Change source**, select **Refresh**, then reopen the same server. If it advertises the same endpoint during this helper session, Cove keeps the current folder, favorites and resume positions.

Cove starts at object `0` and uses [ContentDirectory BrowseDirectChildren, §2.7.4](https://openconnectivity.org/wp-content/uploads/2015/11/UPnP-av-ContentDirectory-v1-Service.pdf). It initially focuses **Browse Folders** if that name is present in the root. All containers remain navigable by their opaque server IDs. The server supplies the tree. Cove has no access to the underlying filesystem.

- Cove requests up to 32 objects at a time. The offset advances by `NumberReturned`, including unsupported entries. When the total is unknown, an empty reply ends the listing. Failed or inconsistent responses never publish a partial list. The seven visible rows scroll across the completed folder.
- One catalog request runs at a time. Opening an uncached folder takes priority over background scanning. The scan follows each container ID once, skips failed branches and stops at 32,768 queued folders or 2 MiB of queued IDs. Each listing has a limit of 32,768 objects and 8 MiB of response text. The cache holds up to 4,096 completed listings within a 16 MiB response-text budget. Scanning continues when the cache fills. Other folders open on demand. These budgets exclude parsed objects, the current folder, Back history and browser overhead.
- Back restores the parent snapshot. Stale responses cannot replace a newer folder. Retry restarts a failed folder. Choose the Cove logo to refresh from the root after a server rescan. Blood selects the surviving object or its nearest row.
- The control URL and UPnP object ID identify each entry. Titles can repeat. A changed media URL resets the cached watch position on a fresh listing. Favorites, addresses and progress are kept in page memory. Network next/previous and slideshows use the full folder.
- For manually entered URLs the browser must be able to read the description, if used, and make the SOAP POST including its CORS preflight. The optional Node helper accepts requests from a single configured IPv4 peer. It builds the Browse envelope itself for a discovered service or one fixed version 1 control URL supplied on the Mac. The TV cannot supply an upstream URL to the helper. It has no write operations, file browser, wildcard proxy, media cache or playback transcoder. Requests have a timeout and catalog responses are capped at 2 MiB. The TV needs direct access to the media URLs, including range support for seeking.
- The hosted page listens for browser history Back as well as key code 461. See [LG’s Back button guide](https://webostv.developer.lge.com/develop/guides/back-button). The on-screen Back control is also available to the pointer.

## 5. Acceptance checks for Cinema

Verify that a viewer can resume a video, restart it intentionally, return to its original row and pick a photo from the same source. Test an unavailable server, a missing thumbnail, a very long filename, two folders with matching filenames and a stream without seeking. Verify the app with both the arrow keys and pointer.

**Local coverage.** [Discovery tests](../tests/discovery.test.cjs) simulate UDP replies and use loopback XML fixtures for names, service versions, invalid descriptions and origin checks. No multicast leaves the Mac during tests. `npm test` exercises the chooser and address form offline, then runs the exported player in an isolated Chromium 87 window restricted to ephemeral loopback origins. [The synthetic server](../tests/dlna-fixture.cjs) uses [test-only media](../tests/media/), escaped DIDL-Lite, opaque IDs, short pages, audio, slow and empty folders, a SOAP fault, missing artwork and range-served video. [The remote test](../tests/network-renderer.cjs) drives arrows, OK, Back, history and clicks through both launch modes. It checks actual decoded frames, seek, resume, duplicate titles, photo recovery, slideshow and restored focus. The separate lab continues to block network access.

**On the LG 43NANO769QA.** Verify that the server appears under its advertised name, refresh the list and choose the server without entering a URL. Try a known shared folder, then a deeper folder beyond the initial rows. Open a photo, advance the slideshow and go Back. Play a video, pause, jump ten seconds and resume after leaving. Check Back with both the pointer and the remote. If the catalog works but playback fails, verify that the TV can reach the returned resource and that its codec and range behavior work in the TV browser. The helper handles catalog access and bounded preview requests. The router’s actual protocol, CORS behavior, indexing, media compatibility and TV performance have not been verified by the fixture.
