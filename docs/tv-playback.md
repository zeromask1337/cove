# Watching videos in Cove

Cove follows the [YouTube TV watch page layout](https://support.google.com/youtube/thread/394085818/redesigned-youtube-watch-page-on-tvs?hl=en) for the YouTube app on TVs. The title stays at the upper left. Below the timeline, library and file actions sit on the left, playback in the middle, and favorites, captions and settings on the right. [Side panels](https://blog.youtube/news-and-events/designing-a-richer-youtube-experience-for-your-tvs/) leave the same video running. Cove uses its own icons. The focused action turns white. On the timeline, focus thickens the track and reveals a red played section and white handle. The next row previews the video description.

## Remote and pointer

| Goal | How |
| --- | --- |
| Pause, play or replay | Press OK on the timeline or with controls hidden. Click the video or use Play/Pause. Space activates the focused control like OK. |
| Show or hide controls | Move the pointer to reveal the overlay. From full-screen playback, Up or Down reveals it with Play/Pause focused. Press Up from any button in the Play/Pause row or Back from the row or timeline to hide the overlay. The video keeps playing or stays paused. The overlay hides automatically after four idle seconds of playback unless you’re seeking, reading the description or using a panel. |
| Seek | From the Play/Pause row, press Up to hide the controls. With controls hidden or the timeline focused, press Left or Right to preview a ten-second step. The time above the handle shows the proposed position. Holding accelerates through 30- and 60-second steps on remotes that generate key repeats. OK commits, Back cancels. Both preserve the previous play or pause state. Click or drag the timeline to preview and release to commit. |
| Navigate | Down from the timeline focuses Play/Pause. Left and Right move between actions. Press OK to select. In a panel use Up/Down, then OK. Back or Left returns one level. |
| Read the description | Press Down once from Play/Pause or click the description. The video fits above the expanded section and keeps its play or pause state. Down and Up page through long text. Up at the top, Back or OK returns to Play/Pause. When the server supplies neither a description nor a long description, the same row shows “No description available.” |
| Leave | Back cancels a preview or countdown, closes a panel, hides controls, then leaves from full-screen playback. The return arrow and Stop leave directly. Cove saves the current file’s resume time and restores its folder selection. |
| Change videos | Previous, Next and More videos (on the left of the controls) play another video from the current page, skipping folders and photos. The sequence stops at the last video. Each file has its own resume position. Photos keep their previous controls and wrapping slideshow. |

Where a remote supplies them, Cove also accepts [LG Play, Pause, Rewind, Fast-forward and Stop](https://webostv.developer.lge.com/develop/guides/magic-remote), and browser media keys for Play/Pause, Previous and Next. Some keys may be intercepted by the TV. YouTube documents [remote seeking with OK confirmation](https://support.google.com/youtube/answer/6308116?hl=en) for Jump Ahead. Cove uses ordinary time steps. The timeout, acceleration, cancellation and countdown timings are Cove choices.

## Settings and limits

- [Speed](https://support.google.com/youtube/answer/7509567?hl=en) offers 0.25× through 2× using the browser decoder. [Repeat video](https://support.google.com/youtube/answer/10788593?hl=en) takes priority over advancing. Both reset on a new file.
- [Autoplay](https://support.google.com/youtube/answer/6327615?hl=en) starts enabled for the page session. When playback finishes, choose Play now, Cancel or Back during the eight-second countdown. Disabling autoplay, seeking to the end while paused, reading the description, leaving a panel open or reaching the last video leaves Replay available. Hiding the page cancels pending advancement and pauses playback.
- [Captions](https://support.google.com/youtube/answer/15921047?hl=en) offers native subtitle and caption tracks, Off and three appearance presets. Cove also reads WebVTT resources advertised as `text/vtt` on the same origin as the DLNA source. Selecting one fetches it directly with a 10-second timeout and a 2 MiB limit. It needs CORS permission even in helper mode. A subtitle error leaves the video playable. The browser controls native cue styling and track support.
- [Audio track](https://support.google.com/youtube/answer/13339776?hl=en) appears when the browser exposes multiple audio tracks. The line below the title shows the file number and decoded resolution when available. The server and decoder determine format and seek support.
- Cove has no YouTube accounts, social actions, generated captions, recommendations, preview thumbnails or adaptive streaming. The timeline shows the preview time and buffered progress. Cove makes no extra video requests for frame previews. More videos and autoplay only use the current folder page.

## Verification

Run `npm run build` then `npm run test:network`. The isolated Chromium fixture exercises decoded video, pointer input, remote keys, timeout, cancellation, confirmation, description focus and scrolling, missing text, caption cues, speed, paging, repeat and autoplay. Audio selection uses a simulated track list because the sample is silent. Check real codec, audio track, caption styling, remote key delivery and seeking support on the target webOS browser.
