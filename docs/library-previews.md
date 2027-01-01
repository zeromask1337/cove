# Library previews on webOS 22

Cove opens a page in the LG browser. It installs no package on the TV. The [preview cache](../scripts/previews.cjs) uses page memory only. Reloading the page clears it. Cove never writes to the USB drive or keeps a copy of the playable library.

## How much space is available?

| Resource | What LG documents |
|---|---|
| TV storage and installation | On webOS 22, check **Settings → General → Devices → TV Management → TV Information → Internal Storage** for available and total device space. [LG’s instructions](https://www.lg.com/it/supporto/supporto-prodotto/risoluzione-anomalie/help-library/cs-CT52001071-20153761324997LST/) cover the 2022 menu. LG [refers IPK upload limits to Seller Lounge](https://forum.webostv.developer.lge.com/t/what-is-the-file-size-limit-for-uploading-ipk-files/2781). The cited guidance gives no fixed webOS 22 limit for an individual installed app or an IPK upload. Both limits are unknown here. |
| Browser and hosted content | LG lists [Chromium 87 and a cache tied to the engine lifetime](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine). The engine cache has no documented persistence guarantee across app termination. The per-origin localStorage and IndexedDB quotas and retention times for the 43NANO769QA are unverified. The [shared 10 MB DB8 limit](https://webostv.developer.lge.com/develop/guides/db8-faq) applies to a separate platform database service. Cove uses none of these stores, so disabled storage or a full quota needs no recovery step. |
| Runtime memory | LG developer support [recommends staying below 250 MB](https://forum.webostv.developer.lge.com/t/app-closed-app-killed-event/7232) for a hosted app. This is guidance for overall memory use. The browser's actual headroom and the point at which this TV will close a page are unknown. |

## What loads while browsing

1. The six-object page displays names and type icons immediately. Cove looks for same-origin DLNA album art, a thumbnail resource or a small image rendition. Cove processes visible rows one at a time, starting with the selected row. The selected thumbnail also fills the backdrop.
2. If art is missing or fails, resting on a file for 350 ms lets Cove try the first **384 KiB** of that file. Only the selected row gets this fallback. The decoder sees a bounded local blob. It reads a photo or the first available video frame without playing audio. Changing selections cancels a pending original read. Leaving the library cancels all preview work.
3. Preview reads time out after 4.5 seconds and accept at most 384 KiB each, even if a server ignores Range or omits Content-Length. A small file may fit entirely. The full viewer still opens the original URL directly. Catalog pages, streams and original photos are excluded from the thumbnail cache.
4. Generated JPEGs fit within **640 × 480** and **128 KiB each**. The least recently used entries are evicted at **48 entries or 2 MiB** of encoded thumbnails, whichever comes first. Eviction releases blob URLs. The budget excludes keys, network buffers, the canvas, decoded surfaces, Wasm and browser overhead. Cove checks the reported dimensions before drawing and skips images or frames above 12 megapixels. Decoding can consume additional memory before this check.
5. The key includes the source, object ID, kind, stream and art URLs, Browse UpdateID, date, reported size, resolution, duration and title. Cove expires successful entries on lookup after five minutes and failed attempts after 30 seconds. A server that replaces bytes without changing any metadata can show the previous preview until expiry or reload. Back restores a folder snapshot. Reopen the folder to read changed metadata.

For discovered and configured sources the [Mac helper](../scripts/preview-source.cjs) uses macOS **xmllint** to identify preview resources in its own Browse response. It returns opaque, server-specific handles for up to 24 candidates per page within an 8 KiB header. It retains up to 128 handles for ten minutes. The TV can request a fixed prefix by handle. It cannot provide a destination URL, range or upstream action. The helper checks the current server and peer, rejects redirects and limits reads to two at a time with a four-second timeout. It stores no media. If handles have expired, reopen the folder.

Direct manual connections and resources without a handle need CORS for preview reads, including permission for a Range header where required. A missing thumbnail, an incomplete photo, a video with its index at the end, a black first frame or a decoder without canvas support may yield an icon or a poor preview even when playback works.

## Verification

Run `npm run build` and `npm test`. The [unit fixtures](../tests/previews.test.cjs) check eviction, expiry, byte limits and helper access. The [Chromium 87 suite](../tests/network-renderer.cjs) exercises both TV modes and manual access, decoded video and photo thumbnails, reuse, blocked storage, source changes, rescans and cancelled reads.

The physical NanoCell and Keenetic server remain untested. Check a large mixed folder, switch sources, go Back, then play an original and return. Confirm the router's range behavior, photo and video decoding, canvas output and remote responsiveness, especially while paging repeatedly. Check memory on the device under normal load before increasing the cache budget.
