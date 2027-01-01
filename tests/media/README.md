# DLNA test media

Only the loopback server in [dlna-fixture.cjs](../dlna-fixture.cjs) serves these files. The app and standalone export contain no test media.

- `sunset.webm` is Cove’s original silent sailboat animation, 36 seconds of 640 × 360 VP9 at 24 fps. Distinct resource URLs share the bytes so the tests can check HTTP range playback and independent resume positions.
- [cliff.webp](https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?fm=webp&w=1280&q=78&fit=max) and [car.webp](https://images.unsplash.com/photo-1473448912268-2022ce9509d8?fm=webp&w=1024&q=78&fit=max) are [Unsplash](https://unsplash.com/license) photos used for image decoding, retry and slideshow checks.
