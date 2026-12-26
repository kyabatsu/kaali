/**
 * Two fragmented-MP4 renditions into one file with two tracks.
 *
 * WHY THIS EXISTS. Twitter serves its video as CMAF: the master playlist
 * carries `#EXT-X-MEDIA:TYPE=AUDIO` pointing at an audio rendition, and each
 * `#EXT-X-STREAM-INF` names it with `AUDIO="group"`. The two are SEPARATE
 * media playlists with separate init segments, each holding one track. Fetch
 * the video rendition's segments and concatenate them — which is what this
 * extension did — and the result is a perfectly valid fMP4 with no audio
 * track in it at all. Not muted: absent. Reported as *"fragment based saving
 * on twitter (video) eliminates the audio"*, and reproduced against the real
 * `pickHlsVariant`/`parseHlsSegments` over an ffmpeg-built split ladder, which
 * ffprobe read back as `0,h264,video` and nothing else.
 *
 * WHAT IT DOES, AND WHAT IT DELIBERATELY DOES NOT. No transcoding and no
 * re-encoding: the samples are the bytes the CDN served. What changes is the
 * container — one `moov` carrying both tracks, and the fragments interleaved
 * in decode order with their track references renumbered. That is the whole
 * job, and it is why this is a few hundred lines rather than a wasm build.
 *
 * THE TRACK NUMBERING IS FORCED. Each rendition arrives as track 1 of its own
 * file, so the two collide by construction. Video becomes 1 and audio becomes
 * 2, everywhere both are named: `tkhd`, `trex`, and every fragment's `tfhd`.
 *
 * THE INTERLEAVE IS IN SECONDS AND NOT IN TICKS. The two renditions have their
 * own timescales — video is typically 15000 and audio 44100 — so comparing
 * `tfdt` directly would order a 90000-tick audio fragment after a 1000-tick
 * video one that plays much later. Each fragment's decode time is divided by
 * its own track's `mdhd` timescale before anything is sorted.
 */
(function (root) {
  'use strict';

  const u32 = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
  const put32 = (b, o, v) => {
    b[o] = (v >>> 24) & 0xff; b[o + 1] = (v >>> 16) & 0xff;
    b[o + 2] = (v >>> 8) & 0xff; b[o + 3] = v & 0xff;
  };
  //  Read a 64-bit field as a Number. Safe here: these are media times, and
  //  2^53 ticks at any real timescale is longer than anything anybody uploads.
  const u64 = (b, o) => u32(b, o) * 2 ** 32 + u32(b, o + 4);

  /*  The boxes that hold other boxes, and only the ones on the way to
      something this reads or rewrites. Anything not in here is carried
      through whole, which is the point: an unknown box is somebody else's
      business and copying it verbatim is how it stays correct. */
  const CONTAINER = new Set(['moov', 'trak', 'mdia', 'minf', 'mvex', 'moof', 'traf', 'edts']);

  /** Every box at this level, as {type, start, end, body, kids}. */
  function boxes(buf, start = 0, end = buf.length) {
    const out = [];
    let o = start;
    while (o + 8 <= end) {
      let size = u32(buf, o);
      const type = String.fromCharCode(buf[o + 4], buf[o + 5], buf[o + 6], buf[o + 7]);
      let head = 8;
      if (size === 1) { size = u64(buf, o + 8); head = 16; }
      else if (size === 0) size = end - o;
      if (size < head || o + size > end) break;
      const box = { type, start: o, end: o + size, body: o + head };
      if (CONTAINER.has(type)) box.kids = boxes(buf, box.body, box.end);
      out.push(box);
      o += size;
    }
    return out;
  }

  const find = (list, type) => list.find((b) => b.type === type) || null;
  const findAll = (list, type) => list.filter((b) => b.type === type);
  /** Walk a path of box types, e.g. path(tree, 'moov', 'trak', 'tkhd'). */
  function path(list, ...types) {
    let here = list, box = null;
    for (const t of types) {
      box = find(here, t);
      if (!box) return null;
      here = box.kids || [];
    }
    return box;
  }

  const slice = (buf, box) => buf.subarray(box.start, box.end);

  /*  ── WHERE EACH FIELD SITS ───────────────────────────────────────────────
      Offsets are from the box's BODY, after the size and type. Every one of
      these boxes is a FullBox, so its first four body bytes are a version and
      three flag bytes, and the version decides how wide the times are. */
  const trackIdOfTkhd = (buf, tkhd) => u32(buf, tkhd.body + (buf[tkhd.body] === 1 ? 20 : 12));
  const setTrackIdOfTkhd = (buf, tkhd, id) =>
    put32(buf, tkhd.body + (buf[tkhd.body] === 1 ? 20 : 12), id);
  const timescaleOfMdhd = (buf, mdhd) => u32(buf, mdhd.body + (buf[mdhd.body] === 1 ? 20 : 12));

  /** One rendition's init segment, read for what the merge needs. */
  function readInit(buf) {
    const tree = boxes(buf);
    const ftyp = find(tree, 'ftyp');
    const moov = find(tree, 'moov');
    if (!moov) throw new Error('init segment has no moov');
    const trak = find(moov.kids, 'trak');
    if (!trak) throw new Error('init segment has no trak');
    const tkhd = path(trak.kids, 'tkhd');
    const mdhd = path(trak.kids, 'mdia', 'mdhd');
    if (!tkhd || !mdhd) throw new Error('track is missing tkhd or mdhd');
    const mvex = find(moov.kids, 'mvex');
    return {
      buf, tree, ftyp, moov, trak,
      mvhd: find(moov.kids, 'mvhd'),
      mehd: mvex ? find(mvex.kids, 'mehd') : null,
      trex: mvex ? find(mvex.kids, 'trex') : null,
      trackId: trackIdOfTkhd(buf, tkhd),
      timescale: timescaleOfMdhd(buf, mdhd),
    };
  }

  /** A trak, copied out with its track_ID rewritten.
   *
   *  The copy's top level is the `trak` box itself, so the `tkhd` is one
   *  level down — and it is NOT optional. A miss here is the whole failure
   *  mode this merge has: the audio trak keeps the track_ID it had in its own
   *  file, which is 1, the same as video's, and every audio fragment then
   *  names a track no trak claims. A demuxer drops them without a word — the
   *  file plays, the stream is listed, and there is no sound. Loud instead.
   */
  function trakAs(init, id) {
    const copy = Uint8Array.from(slice(init.buf, init.trak));
    const trak = find(boxes(copy), 'trak');
    const tkhd = trak ? find(trak.kids, 'tkhd') : null;
    if (!tkhd) throw new Error('trak has no tkhd to renumber');
    setTrackIdOfTkhd(copy, tkhd, id);
    if (trackIdOfTkhd(copy, tkhd) !== id) throw new Error('track_ID did not take');
    return copy;
  }

  /** A trex, the same way. `track_ID` is its first field after the flags. */
  function trexAs(init, id) {
    if (!init.trex) return null;
    const copy = Uint8Array.from(slice(init.buf, init.trex));
    put32(copy, 8 + 4, id);
    return copy;
  }

  const box = (type, ...payloads) => {
    let n = 8;
    for (const p of payloads) n += p.length;
    const out = new Uint8Array(n);
    put32(out, 0, n);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    let o = 8;
    for (const p of payloads) { out.set(p, o); o += p.length; }
    return out;
  };

  /** Every (moof, mdat) pair in one rendition's segments, in file order.
   *
   *  A SEGMENT IS NOT ALWAYS ONE FRAGMENT. CMAF allows several moof/mdat
   *  pairs per segment and some packagers emit them, so this walks the boxes
   *  rather than assuming a shape — and an `styp`, `sidx` or `emsg` in front
   *  of them is dropped, because the output is one continuous file and those
   *  describe a segment that no longer exists.
   */
  function fragmentsOf(parts, timescale, trackId) {
    const out = [];
    for (const part of parts) {
      const buf = part instanceof Uint8Array ? part : new Uint8Array(part);
      const tree = boxes(buf);
      for (let i = 0; i < tree.length; i++) {
        if (tree[i].type !== 'moof') continue;
        const mdat = tree[i + 1];
        if (!mdat || mdat.type !== 'mdat') {
          throw new Error('a moof is not followed by an mdat');
        }
        const traf = path(tree[i].kids, 'traf');
        const tfdt = traf ? find(traf.kids, 'tfdt') : null;
        const tfhd = traf ? find(traf.kids, 'tfhd') : null;
        if (!tfhd) throw new Error('a fragment has no tfhd');
        /*  BASE-DATA-OFFSET IS AN ABSOLUTE FILE POSITION and this moves
            fragments, so one that uses it would point into the wrong place.
            Refused rather than silently corrupted: ffmpeg and every packager
            this was built against set `default-base-is-moof` instead, whose
            offsets are relative to the fragment and survive the move. */
        const flags = (buf[tfhd.body + 1] << 16) | (buf[tfhd.body + 2] << 8) | buf[tfhd.body + 3];
        if (flags & 0x000001) {
          throw new Error('fragment uses base-data-offset, which cannot be moved');
        }
        const at = tfdt
          ? (buf[tfdt.body] === 1 ? u64(buf, tfdt.body + 4) : u32(buf, tfdt.body + 4))
          : 0;
        out.push({
          seconds: at / timescale,
          trackId,
          bytes: buf.subarray(tree[i].start, mdat.end),
          //  Where to reach the two fields that have to be rewritten, as
          //  offsets into `bytes` rather than into the segment it came from.
          tfhdTrackAt: tfhd.body + 4 - tree[i].start,
          mfhdSeqAt: (() => {
            const mfhd = find(tree[i].kids, 'mfhd');
            return mfhd ? mfhd.body + 4 - tree[i].start : -1;
          })(),
        });
      }
    }
    return out;
  }

  /** One file, two tracks.
   *
   *  @param {{init: ArrayBuffer|Uint8Array, parts: Array}} video
   *  @param {{init: ArrayBuffer|Uint8Array, parts: Array}} audio
   *  @returns {Uint8Array}
   */
  function merge(video, audio) {
    const asU8 = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x));
    const v = readInit(asU8(video.init));
    const a = readInit(asU8(audio.init));

    const VIDEO_ID = 1, AUDIO_ID = 2;

    /*  THE NEW MOOV. The video's `mvhd` leads because its timescale is the
        movie's and its duration is the one a player shows; `next_track_ID` is
        the last field of that box whatever its version, which is why it is
        reached from the end rather than counted from the front. */
    const mvhd = Uint8Array.from(slice(v.buf, v.mvhd));
    put32(mvhd, mvhd.length - 4, AUDIO_ID + 1);

    const mvexParts = [];
    if (v.mehd) mvexParts.push(Uint8Array.from(slice(v.buf, v.mehd)));
    const trexV = trexAs(v, VIDEO_ID);
    const trexA = trexAs(a, AUDIO_ID);
    if (trexV) mvexParts.push(trexV);
    if (trexA) mvexParts.push(trexA);

    const moov = box('moov', mvhd, trakAs(v, VIDEO_ID), trakAs(a, AUDIO_ID),
                     ...(mvexParts.length ? [box('mvex', ...mvexParts)] : []));

    /*  THE FRAGMENTS, IN DECODE ORDER ACROSS BOTH TRACKS. Sorted in seconds
        for the reason in this file's header, and ties go to video so a player
        has a frame to show before the sound that belongs with it. */
    const frags = [
      ...fragmentsOf(video.parts.map(asU8), v.timescale, VIDEO_ID),
      ...fragmentsOf(audio.parts.map(asU8), a.timescale, AUDIO_ID),
    ].sort((x, y) => (x.seconds - y.seconds)
      || (x.trackId === VIDEO_ID ? -1 : 1));

    let seq = 1;
    const body = frags.map((f) => {
      const out = Uint8Array.from(f.bytes);
      put32(out, f.tfhdTrackAt, f.trackId);
      /*  AND THE SEQUENCE NUMBER IS THE FILE'S, not the rendition's. Both
          arrive numbered from one, so leaving them would hand a player two
          fragment #1s and a decoder's idea of a discontinuity. */
      if (f.mfhdSeqAt >= 0) put32(out, f.mfhdSeqAt, seq++);
      return out;
    });

    const ftyp = v.ftyp ? slice(v.buf, v.ftyp) : new Uint8Array(0);
    let n = ftyp.length + moov.length;
    for (const b of body) n += b.length;
    const file = new Uint8Array(n);
    let o = 0;
    for (const b of [ftyp, moov, ...body]) { file.set(b, o); o += b.length; }
    return file;
  }

  root.Fmp4Mux = { merge, boxes, readInit };
}(typeof self !== 'undefined' ? self : globalThis));
