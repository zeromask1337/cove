(function () {
'use strict';

// Media time is in seconds. Cross the Blood boundary at millisecond precision.
const ms = seconds => Math.round(seconds * 1000);
const mediaErrors = {
  1:'Playback was interrupted.',
  2:'The video stopped loading. Check the connection to the source.',
  3:'The player could not decode this video.',
  4:'The file is unavailable or its format is unsupported.'
};

window.CovePlayback = class CovePlayback {
  static start(controls, item, fromStart=false) {
    return controls.start_ms(ms(item.at), ms(item.seconds), Number(fromStart)) / 1000;
  }

  constructor(item, controls, refresh, progress) {
    this.item = item;
    this.controls = controls;
    this.refresh = refresh;
    this.progress = progress;
    this.request = 0;
    this.ready = false;
    this.playWhenReady = false;
    this.closed = false;
    this.error = '';
    this.notice = 'Loading video…';
    const video = this.video = document.createElement('video');
    video.playsInline = true;
    video.preload = 'auto';
    if (item.poster) video.poster = item.poster;
    video.setAttribute('aria-label', item.title);

    // Events queued by a previous selection must never update its successor.
    const on = (name, fn) => video.addEventListener(name, () => {
      if (!this.closed && !this.error) fn();
    });
    on('loadedmetadata', () => this.prepare());
    on('canplay', () => {
      if (!this.ready) this.prepare();
      if (!this.error) this.status('');
    });
    on('durationchange', () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        item.seconds = video.duration;
        this.progress();
      }
    });
    on('timeupdate', () => this.sync());
    on('seeked', () => this.sync());
    on('play', refresh);
    on('playing', () => this.status(''));
    on('waiting', () => {
      if (this.ready && !video.seeking) this.status('Buffering…');
    });
    on('pause', () => {
      this.sync();
      if (this.ready) this.status('');
    });
    on('ended', () => {
      this.sync();
      this.status('');
    });
    on('error', () => {
      // Chromium 87 also dispatches error here for a missing poster, with no
      // MediaError. The stream can still be loading and perfectly playable.
      if (!video.error && video.poster) {
        video.removeAttribute('poster');
        return;
      }
      this.fail(mediaErrors[video.error?.code] || 'Unable to open this video.');
    });
  }

  open(host, fromStart, autoplay) {
    this.fromStart = fromStart;
    host.prepend(this.video);
    this.video.src = this.item.src;
    if (autoplay) this.play();
  }

  get playing() {
    return !this.error && (this.playWhenReady || (!this.video.paused && !this.video.ended));
  }

  get elapsed() {
    return this.ready ? this.video.currentTime :
      this.pending ?? CovePlayback.start(this.controls, this.item, this.fromStart);
  }

  status(notice) {
    this.notice = notice;
    this.refresh();
  }

  prepare() {
    const video = this.video;
    if (this.ready) return;
    if (Number.isFinite(video.duration)) this.item.seconds = video.duration;
    const target = this.elapsed;
    // Some sources first expose their seek ranges at canplay.
    if (target && !video.seekable.length && video.readyState < 3) return;
    this.ready = true;
    if (target) this.seek(target);
    else this.sync();
    if (this.playWhenReady && !this.error) this.play();
  }

  sync() {
    const v = this.video;
    if (!this.ready || v.readyState === 0 || v.error || this.error) return;
    if (!v.seeking || this.closed) this.item.at = v.ended ? this.item.seconds : v.currentTime;
    if (!this.closed) this.progress();
  }

  play() {
    // On a slow load, don't play the beginning before applying a resume point.
    this.playWhenReady = !this.ready && this.elapsed > 0;
    if (this.playWhenReady) return;
    const request = ++this.request;
    this.video.play().catch(error => {
      // pause(), switching items and Back can interrupt a pending play().
      if (this.closed || this.error || request !== this.request) return;
      this.fail(mediaErrors[this.video.error?.code] || (error.name === 'NotAllowedError'
        ? 'Playback was blocked. Press Retry to play.' : 'Playback could not start.'));
    });
  }

  pause() {
    this.playWhenReady = false;
    ++this.request;
    this.video.pause();
    this.sync();
  }

  toggle() {
    if (this.playing) this.pause();
    else if (this.video.ended) this.restart();
    else this.play();
  }

  jump(direction) {
    const target = this.controls.jump_ms(ms(this.elapsed), direction, ms(this.item.seconds));
    this.seek(target / 1000);
  }

  restart() {
    this.seek(CovePlayback.start(this.controls, this.item, true));
    if (!this.error) this.play();
  }

  seek(target) {
    if (!this.ready) {
      this.pending = target;
      this.progress();
      return;
    }
    // A media duration may have finer precision than the Blood clock.
    target = Math.min(target, this.item.seconds);
    const ranges = this.video.seekable;
    for (let i=0; i<ranges.length; i++) {
      if (target < ranges.start(i) || target > ranges.end(i)) continue;
      try {
        this.video.currentTime = target;
        this.progress();
        return;
      } catch (_) {
        break;
      }
    }
    this.fail('This video cannot seek to that position.', true);
  }

  fail(message, canRestart=false) {
    this.error = message;
    this.canRestart = canRestart;
    this.video.pause();
    this.refresh();
  }

  close() {
    this.closed = true;
    this.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.video.remove();
  }
};
})();
