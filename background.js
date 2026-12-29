/* ── THE CADENCE IS DELIBERATE AND STAYS ──────────────────────────────
   AND IT IS ABOUT THE ARCHIVE NOW, which is a correction rather than a
   change of mind. This poll was written for kaali and kept pointing at it
   after the autocomplete moved to the archive — so it has been returning on
   its first line, warming a machine nobody asks any more, while the one that
   answers every keystroke went cold between sessions. That is the exact
   fault it was built to prevent, reintroduced by leaving it alone.
   WHAT IS COLD IS THE CONNECTION, not the query. Over a tailnet an idle
   tunnel costs a handshake before the first byte, which is where the seconds
   came from; the measurement below is left exactly as it was because it is
   the record of why this exists, and it holds for whichever machine is being
   asked. It stops entirely when there is no archive configured.
   Ten seconds looks like a lot and it was proposed for removal; it survives
   on evidence. The first autocomplete after a quiet spell used to take
   SECONDS, and so did one in the middle of typing — a new prefix is a fresh
   query, and `tagCache` only covers a prefix already asked for. This poll,
   with the server's own pragmas, is what fixed that.
   MEASURED, so the reasoning is on the record rather than in somebody's
   memory: `/api/tags/search` runs at 4.9 ms per prefix over 30,352 tags with
   the pages warm, and the server already opens the database with
   `cache_size = -64000` and `mmap_size = 256 MB`. Nothing in the QUERY
   explains seconds; what explains seconds is reading a 196 MB file cold.
   This is what keeps it from being cold. It is not a workaround for a slow
   query — there is no slow query.
   WHAT CHANGES IS THE NOISE. Three log lines per call, every ten seconds,
   is twenty-six thousand lines a day accumulating in the background
   console, and when the server is off every tick printed a failure about a
   machine that is simply not switched on. It speaks on the EDGES now —
   when the answer changes — which is the only time there is news. */
let warmOk = null;

async function warmupServer() {
  //  Or it knocks on the extension's own origin until the settings land.
  await settingsReady;
  /*  NOTHING TO WARM. A blank base would make this fetch the extension's own
      origin six times a minute for ever. */
  const base = String(settings.flatfoxUrl || '').trim().replace(/\/+$/, '');
  if (!base) {
    if (warmOk !== null) {
      warmOk = null;
      console.log('Flatfox: not configured');
    }
    return;
  }
  let ok = false;
  try {
    /*  NO TOKEN ON PURPOSE, and it is the whole reason this route is the
        right one to knock on. `/api/health` answers {ok:true} and touches no
        table when there is no session; the SAME route with a bearer runs ten
        COUNT queries to build the archive's census. Warming a tunnel should
        cost a round trip, not a page of SQL.
        `no-store` for the same reason: a cached 200 would keep answering
        while the connection it is supposed to be holding open went cold. */
    const response = await fetch(`${base}/api/health`, {
      method: 'GET', cache: 'no-store',
    });
    ok = response.ok;
  } catch { ok = false; }
  if (ok !== warmOk) {
    warmOk = ok;
    console.log(ok ? 'Flatfox: reachable' : 'Flatfox: not answering');
  }
}

// Load settings or use defaults
let settings = {
  autoDetect: true,
  notificationsEnabled: true,
  /* WHICH PANEL F2 OPENS ON A SITE THAT HAS BOTH. Only pawchive has, today:
     a post is a creator's drop of one to thirty files, and the contact sheet
     is the surface for that. Off, F2 on a pawchive post does what it does on
     any other page — the single panel, one picture at a time — so a sheet
     that misbehaves is one checkbox from being out of the way rather than
     something to roll back. */
  postSheet: true,
  //  8, as the options page, the archive and both call sites have it. This
  //  was the fourth spelling of the number and the only one saying 10.
  similarityThreshold: 8,
};

// Load settings from storage
async function loadSettings() {
  try {
    const result = await browser.storage.local.get('settings');
    if (result.settings) {
      settings = {...settings, ...result.settings};
    }
  } catch (error) {
    console.error("Error loading settings:", error);
  }
}

/* ── THE LOAD IS A PROMISE, NOT A SIDE EFFECT ─────────────────────────────
 *
 * `settings` used to be filled by an `await loadSettings()` inside the boot
 * block at the foot of this file, and everything that read it simply assumed
 * that had already happened. Under MV3 it has not: `background` here is a
 * NON-PERSISTENT service worker, so the browser reaps it when idle and starts
 * it again on the next event — and the next event is usually the message that
 * wants the settings. The worker evaluates this module, registers
 * `onMessage` (which is why that listener is registered at module level in
 * the first place), and can dispatch the waking message before
 * `storage.local.get` has come back.
 *
 * In that window `settings` is the literal above, which has no `flatfoxUrl`
 * and no `flatfoxToken` in it at all — so `flatfoxFetch` answered
 * `unconfigured` and the panel said "flatfox is not configured", on an
 * extension that is configured. Reported as: occasional, on switching back to
 * a tab, and fixed by closing and reopening the overlay. All three are that
 * race — the second request arrives after the load has landed.
 *
 * ONE PROMISE, AWAITED BY THE READERS. Started here at module evaluation so
 * it is already in flight by the time any listener runs, and awaited rather
 * than assumed by the three places whose answer is wrong without it. It
 * resolves once; after that an `await` on it costs a microtask.
 * `storage.onChanged` below still keeps it current, which is a different
 * question and was never broken. */
const settingsReady = loadSettings();

/* `apiRequest` WAS HERE, and every caller it had now asks the archive: the
   save, the tag search, the duplicate probe, the pool id and the place in a
   sequence. What is left of kaali in this file is the warmup above, which
   wants no JSON and no timeout.
   IT SURVIVED `unused.mjs` because the comment over it said its own name, so
   the scan counted two mentions against one declaration and called it
   reached. Worth knowing about the scan rather than worth working around. */

/*  KNOWN EXTENSIONS ARE NOT SNIFFED. The HEAD doubles the requests a batch
    makes of a host, and a host that is rate-limiting a batch of eighty-six
    is the one place that matters — a `.png` has already told us. */
const PLAIN_EXT = { png: 'image', jpg: 'image', jpeg: 'image', webp: 'image',
                    avif: 'image', bmp: 'image', gif: 'gif',
                    mp4: 'video', webm: 'video', mov: 'video' };
async function detectContentType(url) {
  const ext = String(url).split('.').pop().toLowerCase().split(/[?#]/)[0];
  if (PLAIN_EXT[ext]) return PLAIN_EXT[ext];
  try {
    const response = await fetchWithCeiling(url, { method: 'HEAD' }, 30000);
    const contentType = response.headers.get('Content-Type');
    
    if (contentType) {
      if (contentType.includes('image/gif')) return 'gif';
      if (contentType.includes('video/')) return 'video';
      if (contentType.includes('image/')) return 'image';
    }
    
    // Fallback to extension detection
    const extension = url.split('.').pop().toLowerCase().split('?')[0];
    if (['gif'].includes(extension)) return 'gif';
    if (['mp4', 'webm', 'mov'].includes(extension)) return 'video';
    
    return 'image'; // Default
  } catch (error) {
    console.error("Error detecting content type:", error);
    return 'image'; // Default on error
  }
}

/* ---------------------------------------------------------------
 *  Twitter video lookup
 *
 *  A tweet's video is played through MSE, so the page only ever
 *  holds a blob: handle — the list of real files lives behind the
 *  syndication endpoint Twitter's own embeds use. It takes a status
 *  id and a token derived from it, and needs no login.
 *
 *  This has to run here rather than in the content script: a content
 *  script's fetch is bound by x.com's CORS, which will not let it
 *  read cdn.syndication.twimg.com.
 * ------------------------------------------------------------- */

function syndicationToken(statusId) {
  return ((Number(statusId) / 1e15) * Math.PI).toString(6 ** 2).replace(/(0+|\.)/g, '');
}

/**
 * Flatten whichever variant list the response carries into one shape:
 * { url, type, bitrate }. When the tweet has several media and we
 * know which poster was clicked, only that one's variants count.
 */
function collectVideoVariants(data, posterUrl) {
  const out = [];
  const push = (list) => {
    if (!Array.isArray(list)) return;
    for (const v of list) {
      const url = v.url || v.src;
      const type = v.content_type || v.type;
      if (url && type) out.push({ url, type, bitrate: v.bitrate || 0 });
    }
  };

  const details = (data && data.mediaDetails) || [];

  if (posterUrl && details.length > 1) {
    const key = posterUrl.split('/').pop().split(/[.?#]/)[0];
    const hit = details.find(m => (m.media_url_https || '').includes(key));
    if (hit && hit.video_info) {
      push(hit.video_info.variants);
      if (out.length) return out;
    }
  }

  push(data && data.video && data.video.variants);
  for (const m of details) push(m.video_info && m.video_info.variants);
  for (const m of ((data && data.extended_entities && data.extended_entities.media) || [])) {
    push(m.video_info && m.video_info.variants);
  }
  return out;
}

async function lookupTwitterEmbed(statusId, posterUrl) {
  if (!/^\d+$/.test(String(statusId || ''))) {
    return { success: false, error: 'no status id' };
  }

  const endpoint = 'https://cdn.syndication.twimg.com/tweet-result' +
                   `?id=${statusId}&lang=en&token=${syndicationToken(statusId)}`;

  try {
    const response = await fetch(endpoint, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      return { success: false, error: `lookup returned ${response.status}` };
    }

    const data = await response.json();
    const variants = collectVideoVariants(data, posterUrl);

    // Printed on every lookup: if the endpoint ever changes shape,
    // this is the line that says so instead of a bare "no video".
    console.log('[kaali] lookup', statusId, response.status, {
      keys: Object.keys(data || {}),
      typename: data && data.__typename,
      mediaDetails: ((data && data.mediaDetails) || []).map(m => m.type),
      video: data && data.video ? Object.keys(data.video) : null,
      variants
    });

    // The embed endpoint answers as an anonymous caller, and a
    // sensitive or age-restricted tweet is not shown to one: it comes
    // back as a tombstone rather than a tweet. Worth saying plainly —
    // "no video" would be a lie about a tweet that has one.
    if (data && data.__typename && data.__typename !== 'Tweet' && !variants.length) {
      const why = (data.tombstone && data.tombstone.text && data.tombstone.text.text) ||
                  data.__typename;
      return { success: false, error: `gated to anonymous lookups — ${String(why).slice(0, 90)}` };
    }

    // Highest bitrate mp4 wins — the same thing the player would pick
    // on a fast connection, and the only shape we can save as one file.
    const mp4 = variants
      .filter(v => /mp4/i.test(v.type))
      .sort((a, b) => b.bitrate - a.bitrate)[0];

    if (mp4) return { success: true, url: mp4.url, bitrate: mp4.bitrate, via: 'embed' };

    // No progressive file on offer means none exists — the variant
    // list is everything Twitter encoded. The playlist is then the
    // real answer, and fetchMediaBlob knows how to assemble one, so
    // there is no point making the probe guess at files that aren't
    // there.
    const stream = variants.find(v => /mpegurl|m3u8/i.test(v.type));
    if (stream) return { success: true, url: stream.url, via: 'embed-hls' };

    return { success: false, error: 'no video in that tweet' };
  } catch (error) {
    console.error('Twitter video lookup failed:', error);
    return { success: false, error: error.message };
  }
}

/* ---------------------------------------------------------------
 *  Route two: derive the file from the poster
 *
 *  A poster and its video share both the media id and the base
 *  name, and differ only in the directory:
 *    pbs.twimg.com/amplify_video_thumb/<id>/img/<name>.jpg
 *    video.twimg.com/amplify_video/<id>/vid/avc1/<WxH>/<name>.mp4
 *  So the only unknown is the rendition, and that can be probed.
 *
 *  This route needs no login, which is the point: the embed
 *  endpoint above refuses sensitive and age-restricted tweets, but
 *  the CDN serves their files to anyone who asks for the right path.
 * ------------------------------------------------------------- */

// Renditions Twitter actually encodes to, largest first within each
// aspect. Probing stops at the first batch that answers, so a common
// 16:9 clip costs one round.
const TWIMG_RENDITIONS = [
  [1920, 1080], [1280, 720], [1152, 648], [960, 540], [640, 360], [480, 270], [320, 180],
  [1080, 1920], [720, 1280], [540, 960], [480, 852], [320, 568],
  [1080, 1080], [720, 720], [540, 540], [480, 480], [320, 320]
];

function posterToVideoBase(posterUrl) {
  /*  THE NAME ENDS AT A DOT, A `?`, OR THE END OF THE STRING. X serves a
      poster two ways — `…/img/<name>.jpg` and `…/img/<name>?format=webp&
      name=medium` — and which one you get varies by client: a Firefox on
      macOS is handed the query form where the same account on Windows gets
      the dotted one. Requiring the dot made this return null there, and
      `posterToVideoBase` is the way in for TWO of the three ways a
      video is resolved (the probe, and the seed from the player's own
      traffic), so a video save simply said "no media found". */
  const m = (posterUrl || '').match(
    /^https?:\/\/pbs\.twimg\.com\/(amplify_video|ext_tw_video)_thumb\/(\d+)\/((?:[a-z]+\/)*)img\/([^/.?#]+)(?:[.?#]|$)/i
  );
  if (!m) return null;

  const middle = m[3] || '';
  return {
    kind: m[1],
    mediaId: m[2],
    name: m[4],
    base: `https://video.twimg.com/${m[1]}/${m[2]}/${middle}vid/`
  };
}

/**
 * Candidate URLs, largest rendition first. `seed` is what the page's
 * own player was seen fetching for this media — when we have it the
 * directory shape is known rather than guessed, which halves the work.
 */
function probeCandidates(info, seed) {
  const codecDirs = (seed && typeof seed.codecDir === 'string') ? [seed.codecDir] : ['avc1/', ''];
  const seen = new Set();
  const out = [];

  for (const [w, h] of TWIMG_RENDITIONS) {
    for (const dir of codecDirs) {
      const url = `${info.base}${dir}${w}x${h}/${info.name}.mp4`;
      if (seen.has(url)) continue;
      seen.add(url);
      out.push({ url, pixels: w * h });
    }
  }
  return out.sort((a, b) => b.pixels - a.pixels);
}

async function rangeExists(url) {
  try {
    const r = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' } });
    return r.ok || r.status === 206;
  } catch (error) {
    return false;
  }
}

async function probeTwitterVideo(posterUrl, seed) {
  const info = posterToVideoBase(posterUrl);
  if (!info) return { success: false, error: 'poster is not a twimg video thumbnail' };

  const candidates = probeCandidates(info, seed);

  // Descending batches: the first batch with a hit holds the largest
  // rendition that exists, so there is no reason to probe past it.
  const BATCH = 4;
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    const results = await Promise.all(batch.map(async (c) => (await rangeExists(c.url)) ? c : null));
    const hits = results.filter(Boolean).sort((a, b) => b.pixels - a.pixels);
    if (hits.length) return { success: true, url: hits[0].url, via: 'probe' };
  }
  return { success: false, error: `no rendition answered (${candidates.length} tried)` };
}

/* ---------------------------------------------------------------
 *  Route three: what the player itself fetched
 *
 *  Whatever the page is allowed to play, it has already downloaded.
 *  Watching those requests gives an exact URL with no guessing and
 *  no auth — at the cost of needing the video to have been played
 *  (X autoplays muted clips, so often it already has been), and of
 *  giving back a playlist rather than a file when the clip is
 *  streamed over HLS.
 * ------------------------------------------------------------- */

// tabId -> Map(mediaId -> { mp4, pixels, codecDir, hls })
const playerFetches = new Map();

function noteVideoFetch(tabId, url) {
  const mp4 = url.match(
    /\/(?:amplify_video|ext_tw_video)\/(\d+)\/(?:[a-z]+\/)*vid\/((?:avc1\/)?)(\d+)x(\d+)\//
  );
  const hls = url.match(/\/(?:amplify_video|ext_tw_video)\/(\d+)\/.*\.m3u8/);
  if (!mp4 && !hls) return;

  let perTab = playerFetches.get(tabId);
  if (!perTab) {
    perTab = new Map();
    playerFetches.set(tabId, perTab);
  }

  const mediaId = mp4 ? mp4[1] : hls[1];
  const entry = perTab.get(mediaId) || {};

  if (mp4) {
    const pixels = Number(mp4[3]) * Number(mp4[4]);
    // The player switches rendition with bandwidth; keep the best one
    // it ever reached for.
    if (!entry.mp4 || pixels > entry.pixels) {
      entry.mp4 = url;
      entry.pixels = pixels;
      entry.codecDir = mp4[2];
    }
  } else if (!entry.hls) {
    // The master playlist is requested before the variant it selects,
    // so the first one seen is the one that lists every quality.
    entry.hls = url;
  }

  perTab.set(mediaId, entry);

  // A long scroll through a video-heavy timeline shouldn't grow this
  // without bound.
  if (perTab.size > 24) perTab.delete(perTab.keys().next().value);
}

function observedFor(tabId, posterUrl) {
  const info = posterToVideoBase(posterUrl);
  if (!info || tabId === null || tabId === undefined) return null;

  const perTab = playerFetches.get(tabId);
  return (perTab && perTab.get(info.mediaId)) || null;
}

/**
 * The three routes in order of how good their answer is: the embed
 * endpoint names the best rendition outright, the probe finds the
 * largest one that exists, and the player's own traffic is whatever
 * it happened to pick. On a total miss the error says what each
 * route had to say, because which one failed is the whole diagnosis.
 */
async function resolveTwitterVideo(statusId, posterUrl, tabId) {
  const tried = [];
  const seed = observedFor(tabId, posterUrl);

  const viaEmbed = await lookupTwitterEmbed(statusId, posterUrl);
  if (viaEmbed.success) return viaEmbed;
  tried.push(`embed: ${viaEmbed.error}`);

  // Having watched the player stream this one and never reach for a
  // file is evidence enough that Twitter encoded none: probing would
  // be dozens of ranged misses to confirm what we already know, and
  // a burst of 404s is exactly what we don't want to look like.
  if (seed && seed.hls && !seed.mp4) {
    tried.push('probe: skipped, the player streamed this one');
  } else {
    const viaProbe = await probeTwitterVideo(posterUrl, seed);
    if (viaProbe.success) {
      console.log('[kaali] resolved by probe', viaProbe.url);
      return viaProbe;
    }
    tried.push(`probe: ${viaProbe.error}`);
  }

  if (seed && seed.mp4) {
    console.log('[kaali] resolved from the player\'s own traffic', seed.mp4);
    return { success: true, url: seed.mp4, via: 'player' };
  }
  if (seed && seed.hls) {
    console.log('[kaali] falling back to the stream the player was given', seed.hls);
    return { success: true, url: seed.hls, via: 'player-hls' };
  }
  tried.push('player: nothing fetched yet — play it once and retry');

  const full = tried.join(' | ');
  console.warn('[kaali] every route failed', { statusId, posterUrl, tried });
  return { success: false, error: full.slice(0, 180) };
}

/* ---------------------------------------------------------------
 *  Assembling a stream into a file
 *
 *  Amplify videos — promoted and publisher posts — are frequently
 *  encoded for streaming only: there is no progressive file to find,
 *  which is why a probe comes back empty on them and the player is
 *  seen fetching a playlist instead.
 *
 *  Twitter's playlists are fragmented MP4: an init segment carrying
 *  the moov box, then a run of .m4s pieces. Those bytes concatenated
 *  in order are a playable mp4 — no muxer, no ffmpeg, nothing but
 *  fetches. Older streams use MPEG-TS pieces, which concatenate into
 *  a .ts; that gets named .ts rather than dressed up as an mp4 it
 *  isn't.
 * ------------------------------------------------------------- */

const HLS_MAX_SEGMENTS = 900;
const HLS_MAX_BYTES = 400 << 20;

function resolveHlsUrl(ref, baseUrl) {
  try {
    return new URL(ref, baseUrl).toString();
  } catch (error) {
    return null;
  }
}

/**
 * The best variant in a master playlist, or null when this playlist
 * is already a media playlist (segments rather than qualities).
 */
function pickHlsVariant(text, baseUrl) {
  if (!text.includes('#EXT-X-STREAM-INF')) return null;

  const lines = text.split(/\r?\n/);
  let best = null;

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;

    const bandwidth = Number((lines[i].match(/BANDWIDTH=(\d+)/) || [])[1] || 0);
    const res = lines[i].match(/RESOLUTION=(\d+)x(\d+)/);
    const rank = res ? Number(res[1]) * Number(res[2]) : bandwidth;

    const ref = (lines[i + 1] || '').trim();
    if (!ref || ref.startsWith('#')) continue;

    const url = resolveHlsUrl(ref, baseUrl);
    if (url && (!best || rank > best.rank)) best = { url, rank };
  }
  return best ? best.url : null;
}

/**
 * The audio rendition the chosen variant names, or null when it carries its
 * own sound.
 *
 * THE HALF THAT WAS NEVER READ, and the whole of why a Twitter video saved
 * silent. A CMAF master lists audio as its OWN rendition —
 * `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g",URI="…"` — and each
 * `#EXT-X-STREAM-INF` points at it with `AUDIO="g"`. `pickHlsVariant` reads
 * the stream lines only, so the save fetched a video-only playlist and
 * concatenated it: a valid fMP4 with no audio track in it at all.
 *
 * NULL IS A REAL ANSWER AND NOT A FAILURE. An older Twitter ladder muxes
 * sound into the video segments and names no group, and that one is already
 * correct — which is why this returns null rather than throwing, and why the
 * caller treats null as "nothing more to fetch".
 *
 * `pickHlsVariant` IS LEFT ALONE ON PURPOSE. Its contract is a URL string and
 * `_etc/testkit/lookup.mjs` holds that down; widening it to an object to save
 * one pass over a twenty-line playlist would break a tested promise for
 * nothing.
 */
function pickHlsAudio(text, baseUrl, variantUrl) {
  if (!variantUrl || !text.includes('#EXT-X-MEDIA')) return null;

  const lines = text.split(/\r?\n/);
  const groups = new Map();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('#EXT-X-MEDIA') || !/TYPE=AUDIO/.test(line)) continue;
    const id = (line.match(/GROUP-ID="([^"]*)"/) || [])[1];
    const uri = (line.match(/URI="([^"]*)"/) || [])[1];
    //  A group with no URI is the audio already inside the video segments,
    //  which is the muxed case wearing a label.
    if (!id || !uri) continue;
    /*  DEFAULT=YES WINS when a group names several, which is how a ladder
        offers more than one language. Anything else would pick whichever the
        packager happened to list first. */
    if (!groups.has(id) || /DEFAULT=YES/.test(line)) groups.set(id, uri);
  }
  if (!groups.size) return null;

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF')) continue;
    const ref = (lines[i + 1] || '').trim();
    if (!ref || ref.startsWith('#')) continue;
    if (resolveHlsUrl(ref, baseUrl) !== variantUrl) continue;
    const group = (lines[i].match(/AUDIO="([^"]*)"/) || [])[1];
    const uri = group ? groups.get(group) : null;
    return uri ? resolveHlsUrl(uri, baseUrl) : null;
  }
  return null;
}

function parseHlsSegments(text, baseUrl) {
  const segments = [];
  let init = null;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith('#EXT-X-MAP')) {
      const uri = (line.match(/URI="([^"]+)"/) || [])[1];
      if (uri) init = resolveHlsUrl(uri, baseUrl);
      continue;
    }
    if (line.startsWith('#')) continue;

    const url = resolveHlsUrl(line, baseUrl);
    if (url) segments.push(url);
  }
  return { init, segments };
}

async function fetchHlsBlob(playlistUrl, baseFilename) {
  try {
    const first = await fetch(playlistUrl);
    if (!first.ok) throw new Error(`playlist returned ${first.status}`);

    let text = await first.text();
    let mediaUrl = playlistUrl;

    /*  KEPT, because `text` is about to become the variant's playlist and the
        audio rendition is named on the MASTER. */
    const masterText = text;

    const variant = pickHlsVariant(text, playlistUrl);
    if (variant) {
      const res = await fetch(variant);
      if (!res.ok) throw new Error(`variant playlist returned ${res.status}`);
      text = await res.text();
      mediaUrl = variant;
    }

    /*  THE SOUND, WHICH IS ITS OWN RENDITION — see `pickHlsAudio`. Null means
        the video segments carry their own, which is the older ladder and
        already right. */
    const audioUrl = variant ? pickHlsAudio(masterText, playlistUrl, variant) : null;

    const { init, segments } = parseHlsSegments(text, mediaUrl);
    if (!segments.length) throw new Error('the playlist listed no segments');

    /*  ONE LANE-FETCHER FOR BOTH RENDITIONS. It was inline and video-only;
        the sound needs the same six lanes and the same by-index writes, and
        two copies of a concurrency loop is two places to get the ordering
        wrong. The caps are checked across the PAIR by the caller, because a
        limit counted per rendition is not the limit anybody meant. */
    const grab = async (urls) => {
      const parts = new Array(urls.length);
      let bytes = 0, next = 0, failure = null;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < urls.length && !failure) {
          const i = next++;
          try {
            const res = await fetch(urls[i]);
            if (!res.ok) throw new Error(`segment returned ${res.status}`);
            const buf = await res.arrayBuffer();
            bytes += buf.byteLength;
            parts[i] = buf;
          } catch (error) {
            failure = error;
          }
        }
      }));
      if (failure) throw failure;
      return { parts, bytes };
    };

    /*  THE AUDIO'S SEGMENTS ARE READ BEFORE ANYTHING IS FETCHED, so the caps
        are judged on the whole file rather than on the video half of it. A
        long clip that used to squeak under them with sound missing is now
        refused honestly instead. */
    let audio = null;
    if (audioUrl && init) {
      try {
        const res = await fetch(audioUrl);
        if (!res.ok) throw new Error(`audio playlist returned ${res.status}`);
        const got = parseHlsSegments(await res.text(), audioUrl);
        if (got.init && got.segments.length) audio = got;
        else console.warn('[kaali] the audio rendition listed no fragments');
      } catch (error) {
        //  Carried on without, and said out loud: a save with no sound beats
        //  no save, but it must not be silent about being silent.
        console.warn('[kaali] could not read the audio rendition:', error.message);
      }
    } else if (audioUrl && !init) {
      /*  TS CANNOT BE MERGED THIS WAY. Two transport streams have their own
          programme tables and PIDs, so interleaving them needs a demuxer
          rather than box surgery. Said rather than attempted. */
      console.warn('[kaali] this stream has separate audio but is not fragmented mp4');
    }

    const total = segments.length + (audio ? audio.segments.length : 0);
    if (total > HLS_MAX_SEGMENTS) {
      throw new Error(`${total} segments is past the cap`);
    }

    // Fetched in lanes but written by index, so the order the player
    // would have played them in is the order they end up in.
    const vUrls = init ? [init].concat(segments) : segments;
    const v = await grab(vUrls);
    const a = audio ? await grab([audio.init].concat(audio.segments)) : null;

    const bytes = v.bytes + (a ? a.bytes : 0);
    if (bytes > HLS_MAX_BYTES) throw new Error(`${bytes} bytes is past the cap`);

    const extension = init ? 'mp4'
                           : (/\.ts(\?|#|$)/i.test(segments[0]) ? 'ts' : 'mp4');

    /*  AND THE TWO BECOME ONE FILE. `Fmp4Mux` builds a single `moov` holding
        both tracks and interleaves the fragments in decode order; the samples
        are the CDN's own bytes, unre-encoded. If it refuses — a shape it was
        not built for — the video still goes, because losing the save is worse
        than losing the sound. */
    let parts = v.parts;
    let merged = false;
    if (a) {
      try {
        parts = [Fmp4Mux.merge({ init: v.parts[0], parts: v.parts.slice(1) },
                               { init: a.parts[0], parts: a.parts.slice(1) })];
        merged = true;
      } catch (error) {
        console.error('[kaali] could not merge the audio in:', error.message);
      }
    }

    console.log('[kaali] assembled a stream', {
      segments: segments.length, bytes, extension, fragmented: !!init,
      audio: audio ? (merged ? 'merged' : 'found but not merged') : 'none offered',
    });

    return {
      blob: new Blob(parts, { type: extension === 'ts' ? 'video/mp2t' : 'video/mp4' }),
      mediaType: 'video',
      suggestedFilename: `${baseFilename}.${extension}`
    };
  } catch (error) {
    console.error('Stream assembly failed:', error);
    return null;
  }
}

// Check for duplicate by hash
//  8, like every other spelling of this number. The default here said 10,
//  which no caller ever reached — both pass one — so it was a third opinion
//  waiting for a caller that forgot to.
async function checkForDuplicateImage(imageHash, similarityThreshold = 8) {
  if (!imageHash) return { isDuplicate: false };

  try {
    /* THE ARCHIVE'S OWN WORD FOR THE THRESHOLD IS `gap`, and it is the same
       number: bits of difference, capped at sixteen over there. */
    const result = await flatfoxSeen(imageHash, similarityThreshold);
    if (!result.ok) {
      console.error('Duplicate check failed:', result.reason);
      return { isDuplicate: false };
    }
    /* EXACT IS NOT A FIELD OVER THERE, IT IS A DISTANCE OF NOTHING. kaali
       answered a boolean; flatfox answers every twin inside the gap with how
       far away each one is, nearest first, so the boolean is arithmetic. The
       sort is the route's contract — `phashPick` ties-breaks on id — so the
       first row is a decision rather than whatever the database handed back. */
    const matches = result.matches ?? [];
    return {
      isDuplicate: matches.length > 0,
      exactMatch: matches[0]?.distance === 0,
      //  The server chose its answer by this number and used to throw it
      //  away; at threshold 8, two bits apart and eight are not the same
      //  news.
      distance: typeof matches[0]?.distance === 'number' ? matches[0].distance : null,
      //  And every twin inside the threshold, nearest first. The overlay
      //  needs more than the closest one to tell a pool sibling from a
      //  real duplicate.
      matches,
      originalRecord: matches[0] ?? null,
    };
  } catch (error) {
    console.error("Duplicate check failed:", error);
    return { isDuplicate: false };
  }
}

// Download image
/**
 * Fetch the media bytes. Same Pixiv arcana as before — we keep using
 * the Referer header trick because the extension is the only thing
 * that can cookie-attach to the source site. Returns:
 *   { blob, mediaType, suggestedFilename }
 * or null on hard failure. The server is responsible for writing
 * the bytes to disk; this function only obtains them.
 *
 * `suggestedFilename` is a hint for the server to pick an extension
 * — it's not a final filename. The server controls the naming.
 */
/** How long any one fetch of somebody else's file may take before it is
 *  abandoned.
 *
 *  THERE WAS NO CEILING AT ALL, and in a loop of eighty-six that is the
 *  difference between one slow file and a batch that never ends: a `fetch`
 *  with no signal waits on the socket for as long as the other end keeps it
 *  open, the loop is sequential, and nothing downstream was ever reached. The
 *  symptom is a panel that says "Saving…" for ever with no error, no outbox
 *  entry and no way to tell a stalled transfer from a finished one.
 *  GENEROUS, because the point is to catch a STALL and not to refuse a big
 *  file: a 400MB video over a slow line is legitimate and two minutes is well
 *  past anything an image should need.
 */
const FETCH_CEILING_MS = 120000;

/** `fetch`, with a deadline. Same arguments, same result, and an abort that
 *  says what happened rather than surfacing as a bare `AbortError`. */
/*  A HOST SAYING "NOT SO FAST" IS NOT A FAILURE, it is an instruction. 429
    and 503 are the two that mean come back, and a batch of eighty-six files
    off one CDN will collect them — observed on pawchive at the tenth file.
    `Retry-After` when the host names a delay, and a doubling one when it
    does not. Three attempts fits inside the per-item ceiling with room for
    the transfer itself. */
const AGAIN = new Set([429, 503]);
const FETCH_TRIES = 3;
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOnce(url, init, ms) {
  const ctl = new AbortController();
  const bell = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`gave up after ${Math.round(ms / 1000)}s — the file did not finish arriving`);
    }
    throw err;
  } finally { clearTimeout(bell); }
}

async function fetchWithCeiling(url, init = {}, ms = FETCH_CEILING_MS) {
  for (let n = 1; ; n++) {
    const res = await fetchOnce(url, init, ms);
    if (!AGAIN.has(res.status) || n >= FETCH_TRIES) return res;
    const said = Number(res.headers?.get?.('Retry-After'));
    const wait = Number.isFinite(said) && said > 0
      ? Math.min(said * 1000, 30000)
      : Math.min(1000 * 2 ** (n - 1), 15000);
    console.log(`${res.status} on ${url} — waiting ${wait}ms (try ${n + 1}/${FETCH_TRIES})`);
    await nap(wait);
  }
}

async function fetchMediaBlob(mediaUrl, baseFilename) {
  try {
    // A playlist is not a file; it has to be assembled from the
    // pieces it lists. Short-circuited before the content-type sniff,
    // which would fetch the playlist text and call it an image.
    if (/\.m3u8(\?|#|$)/i.test(mediaUrl)) {
      return await fetchHlsBlob(mediaUrl, baseFilename);
    }

    const contentType = await detectContentType(mediaUrl);
    const isPixivUrl = mediaUrl.includes('pximg.net');

    // Default extension from URL
    let extension = mediaUrl.split('.').pop().split(/[?#]/)[0] || 'jpg';
    if (isPixivUrl && mediaUrl.includes('_p0')) {
      const m = mediaUrl.match(/_p0\.([^.?]+)/);
      if (m && m[1]) extension = m[1];
    }

    if (contentType === 'video') {
      const fetchOptions = isPixivUrl
        ? { headers: { 'Referer': 'https://www.pixiv.net/' } }
        : {};
      const response = await fetchWithCeiling(mediaUrl, { method: 'GET', ...fetchOptions });
      if (!response.ok) {
        throw new Error(`Failed to fetch video: ${response.status} ${response.statusText}`);
      }
      const blob = await response.blob();
      return {
        blob,
        mediaType: 'video',
        suggestedFilename: `${baseFilename}.${extension}`,
      };
    }

    if (isPixivUrl) {
      // Pixiv image with Referer-header arcana, plus PNG fallback.
      console.log("Fetching Pixiv image with Referer header:", mediaUrl);
      let response = await fetchWithCeiling(mediaUrl, {
        headers: { 'Referer': 'https://www.pixiv.net/' },
      });

      if (!response.ok) {
        // Pixiv often returns 404 on .jpg when the original is .png
        if (mediaUrl.endsWith('.jpg') || mediaUrl.endsWith('_p0.jpg')) {
          const pngUrl = mediaUrl.replace(/\.jpg$|_p0\.jpg$/, '_p0.png');
          console.log("Trying PNG instead:", pngUrl);
          response = await fetchWithCeiling(pngUrl, {
            headers: { 'Referer': 'https://www.pixiv.net/' },
          });
          if (!response.ok) {
            throw new Error(`Pixiv PNG fetch also failed: ${response.status}`);
          }
          extension = 'png';
        } else {
          throw new Error(`Pixiv fetch failed: ${response.status} ${response.statusText}`);
        }
      }

      const blob = await response.blob();
      return {
        blob,
        mediaType: 'image',
        suggestedFilename: `${baseFilename}.${extension}`,
      };
    }

    // Generic branch — was URL-only via browser.downloads.download.
    // Now needs a fetch to obtain bytes.
    const response = await fetchWithCeiling(mediaUrl);
    if (!response.ok) {
      throw new Error(`Fetch failed: ${response.status} ${response.statusText}`);
    }
    const blob = await response.blob();
    return {
      blob,
      mediaType: contentType || 'image',
      suggestedFilename: `${baseFilename}.${extension}`,
    };
  } catch (err) {
    console.error(`fetchMediaBlob error for ${mediaUrl}:`, err);
    /*  AND THE REASON TRAVELS WITH IT. Swallowing the error here made a
        403, a timeout and a dead socket all read "Failed to fetch media
        bytes" in the panel — one sentence for three faults, none of them
        actionable without opening the worker console. */
    throw err;
  }
}

/* ══ FLATFOX ═══════════════════════════════════════════════════════════
 *
 * The archive. Everything above this line talks to the local kaali server;
 * this block talks to flatfox, and the two are deliberately separate — one
 * is being retired and the other is not.
 *
 * IT ASKS AND DOES NOT WRITE, this round. `POST /api/tags/resolve` reads two
 * alias tables and answers; nothing here mints, attaches or uploads.
 */

/* WHICH HOST IS WHICH SITE, and the one piece of the archive's vocabulary
   that has to live out here: a mapping is keyed on a site NAME and a browser
   only knows a hostname.
   CHECKED AGAINST `/api/sites` RATHER THAN TRUSTED. A name the archive has
   never heard of resolves nothing — which looks exactly like a dictionary
   that does not know the word, and is the failure this list could otherwise
   cause silently. `flatfoxSiteFor` returns null for anything not here, and
   the caller says so out loud.
   Suffix matching on a dot boundary, the same rule the archive's own host
   list uses: `x.com.evil.tld` is not x.com and `www.x.com` is. */
const FLATFOX_SITE_OF_HOST = {
  'x.com': 'twitter',
  'twitter.com': 'twitter',
  'danbooru.donmai.us': 'danbooru',
  'gelbooru.com': 'gelbooru',
  'rule34.xxx': 'rule34',
  'paheal.net': 'rule34paheal',
  'e621.net': 'e621',
  'e926.net': 'e621',
  'konachan.com': 'konachan',
  'konachan.net': 'konachan',
  'yande.re': 'yandere',
  'pixiv.net': 'pixiv',
  /*  A MIRROR, KEYED AS ITSELF. The post says `data-service="patreon"` and
      keying on the service would be tidier in theory — one creator, one
      alias, however many mirrors carry them. In practice it is one mirror,
      the numeric ids are ITS, and the archive's `SOURCE_SITES` has the
      matching entry. The cost of being wrong is one alias row per creator,
      which is the trade that was taken. */
  'pawchive.pw': 'pawchive',
};

/* THE HANDLE IS USUALLY IN THE ADDRESS, and on X that is the only place it
   is: `extractTags` only ever pushed an artist it could already name, which
   is the hardcoded map this bridge exists to retire. `x.com/ok1teru/status/1`
   carries the handle in its first segment.
   THE RESERVED WORDS ARE THE ARCHIVE'S, mirrored rather than invented — see
   `SITE_READERS.twitter.reserved` over there, which is the authority. A share
   sheet produces `/i/web/status/…` and `i` is not a person; guessing wrong
   here would ask the archive about a word nobody owns and, worse, offer to
   map it. Only twitter for now: every other site in the table above puts the
   artist in the page rather than in the path. */
/* THE TWO COLLECTIONS, IN THE ARCHIVE'S OWN WORDS. `SNIPPET_KINDS` over
   there, and the order is the order the chip cycles in — the first is the
   default, because a picture is what this extension is mostly pointed at.
   A THIRD ONE IS AN ENTRY HERE and nothing else, which is the whole argument
   for a cycle over a segmented control. */
const FLATFOX_KINDS = ['gallery', 'snippet'];

const FLATFOX_HANDLE_RESERVED = new Set(
  ['i', 'home', 'search', 'hashtag', 'intent', 'share', 'explore',
   'notifications', 'messages', 'settings', 'compose']);

function flatfoxHandleIn(pageUrl) {
  if (flatfoxSiteFor(pageUrl) !== 'twitter') return null;
  let seg = '';
  try { seg = (new URL(pageUrl).pathname.split('/')[1] || '').toLowerCase(); }
  catch { return null; }
  if (!seg || FLATFOX_HANDLE_RESERVED.has(seg)) return null;
  //  A handle is what X allows one to be; anything else is some other page.
  return /^[a-z0-9_]{1,15}$/.test(seg) ? seg : null;
}

function flatfoxSiteFor(pageUrl) {
  let host = '';
  try { host = new URL(pageUrl).hostname.toLowerCase().replace(/\.$/, ''); }
  catch { return null; }
  for (const [h, site] of Object.entries(FLATFOX_SITE_OF_HOST)) {
    if (host === h || host.endsWith(`.${h}`)) return site;
  }
  return null;
}

/* THE EXTRACTORS ALREADY SPEAK THIS FORMAT, which is the whole reason the
   bridge is small: every extractor pushes `category:tag`, and that is the
   archive's `ns:key` exactly as `readContentKey` parses it.
   THE ONE SPLIT is `artist:`. A handle lives in its own table over there
   because a handle says who MADE a picture and a key says what it is OF, so
   the two travel in two lists. Everything else goes as a key, prefix
   included — a bare word is `general`, which is what an unmarked tag is. */
function flatfoxSplitTags(tags) {
  const handles = [], keys = [];
  for (const raw of tags || []) {
    const t = String(raw ?? '').trim();
    if (!t) continue;
    if (/^artist:/i.test(t)) handles.push(t.slice(t.indexOf(':') + 1));
    else keys.push(t);
  }
  return { handles, keys };
}

/** One request at the archive, or why there was not one.
 *
 *  THE TOKEN IS A BEARER AND IS NEVER LOGGED. It is read per call rather
 *  than captured, so changing it in the options page takes effect on the
 *  next request instead of the next browser restart.
 */
async function flatfoxFetch(path, init = {}) {
  //  Before the config is read, or a woken worker calls itself unconfigured.
  await settingsReady;
  const base = String(settings.flatfoxUrl || '').trim().replace(/\/+$/, '');
  const token = String(settings.flatfoxToken || '').trim();
  if (!base || !token) {
    return { ok: false, kind: 'unconfigured',
             reason: 'flatfox is not configured — set its URL and token in Settings' };
  }
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    });
  } catch (err) {
    //  The message and not the request: a thrown fetch here means the host
    //  is unreachable, and the URL is the one thing worth repeating.
    return { ok: false, kind: 'unreachable',
             reason: `could not reach ${base}: ${err.message}` };
  }
  let body = null;
  try { body = await res.json(); } catch { /* not json */ }
  if (!res.ok) {
    /* THE BODY RIDES ALONG WITH THE REFUSAL. `reason` is a sentence for a
       person and `kind` is a word for a caller, and neither can carry the
       third thing some refusals have: a fact to act on. A 415 from the
       upload route says WHICH collection the file belongs in, and a caller
       reading that out of the English would be the coupling `kind` exists to
       avoid. */
    return { ok: false, kind: 'refused', status: res.status, body,
             reason: body?.error || `the archive answered ${res.status}` };
  }
  return { ok: true, status: res.status, body };
}

/** Put a file in the archive. `{ok:true, body}` or a `kind` saying why not.
 *
 *  THE BODY IS THE FILE AND THE METADATA IS IN HEADERS, which is the route's
 *  arrangement and not a preference: it streams video through a Transform and
 *  must not start buffering, so multipart would mean a parser and JSON would
 *  mean base64 inflating every byte by a third.
 *
 *  `x-upload-meta` CARRIES THE SAME THREE THINGS THE RESOLVE ASKS ABOUT —
 *  `site`, `handles`, `keys` — because over there they go through the same
 *  function. A key the archive cannot answer is PARKED for review rather than
 *  dropped, which is the whole reason the save sends words rather than the
 *  names the overlay drew: names would arrive already decided.
 *
 *  `pool_key` AND NOT `pool`. `pool` is a flatfox pool id and the extension
 *  has never held one — it mints its own eight characters and the archive maps
 *  the name to a sequence. Sending the key as an id would mint a second pool
 *  beside the one it was supposed to join, which is why the route refuses
 *  both at once rather than guessing from the shape.
 */
/** One panel word, in the shape the archive takes.
 *
 *  THE COLON IS SPLIT HERE AND NOWHERE ELSE. The panel carries a kind as a
 *  prefix — `artist:Hanabasami Kyo` — because that is what every pill, the
 *  category dropdown and `hasArtist` already read. The archive slugifies a
 *  taglet, and `artist:hanabasami kyo` slugifies to `artist-hanabasami-kyo`,
 *  which is nothing it has. So the prefix comes off at the boundary and goes
 *  on as its own field.
 *
 *  WHAT THE KIND IS FOR: a word the vocabulary does not have is MINTED by
 *  the upload, and without this it was minted `general` however the pill was
 *  categorised. A word the archive already has keeps the kind it was curated
 *  under — the far end only reads this when it mints.
 *
 *  A BARE WORD STAYS A BARE STRING, so a save with no categories on it sends
 *  exactly what it sent before and every older caller is untouched.
 */
function flatfoxTaglet(word) {
  const s = String(word ?? '').trim();
  const at = s.indexOf(':');
  if (at < 1) return s;
  const kind = s.slice(0, at).toLowerCase();
  const name = s.slice(at + 1).trim();
  //  The archive's own five. Anything else is part of the name — a title
  //  with a colon in it is a name, not a category.
  if (!name || !['artist', 'character', 'copyright', 'meta', 'general']
        .includes(kind)) return s;
  return kind === 'general' ? name : { name, kind };
}

async function flatfoxUpload({ kind, blob, filename, meta }) {
  /*  LATIN-1 OR ENCODED, for both headers: a filename with a Japanese
      character in it is an ordinary filename and `fetch` will not send one
      raw. The route decodes if it decodes and uses it as sent if it does
      not, so an ASCII name lands identically either way. */
  const headers = {
    'content-type': blob?.type || 'application/octet-stream',
    'x-upload-kind': kind,
    'x-upload-name': encodeURIComponent(String(filename || '')),
    'x-upload-meta': encodeURIComponent(JSON.stringify(meta || {})),
  };
  return flatfoxFetch('/api/uploads', { method: 'POST', headers, body: blob });
}

/** Does the archive already have something that looks like this?
 *
 *  ONE HASH THROUGH THE ROUTE THAT TAKES SIXTY-FOUR. `/api/pictures/seen` was
 *  written for a booru listing — twenty thumbnails hashed in a canvas, asked
 *  about in one request — and the overlay's question is the same question
 *  about one picture. A route of its own for the single case would be two
 *  implementations of one disclosure rule.
 *
 *  THE ANSWER CARRIES THE SEQUENCE each twin sits in, which is what
 *  `dupVerdict` runs on: a near twin inside the pool being saved to is a
 *  sibling, and six pages of one comic are supposed to look alike.
 */
/** Has the archive got these pictures? Many at a time, which is what the
 *  route has always taken.
 *
 *  SIXTY THUMBNAILS WERE SIXTY ROUND TRIPS. `/api/pictures/seen` accepts
 *  `hashes` and answers `pictures`, and this asked for one and read
 *  `pictures[0]` — so the highlight manager, which has a whole gallery in
 *  hand, spent a tailnet round trip per picture. Batching the HASHING without
 *  batching the ASKING shortened the queue and not the queueing.
 *
 *  64 IS THE ARCHIVE'S OWN CAP and it is enforced over there with a 400, so
 *  the chunking lives here rather than being discovered in production.
 *
 *  ANSWERED AS A MAP, keyed by the hash that was asked. A list would make
 *  every caller trust that the archive answered in order, which it has no
 *  reason to promise and which nothing would notice if it stopped.
 */
const SEEN_MAX = 64;

async function flatfoxSeenMany(hashes, gap) {
  /*  LOWERCASED HERE, because the archive lowercases what it is sent and
      answers with that — so a map keyed on the caller's spelling would miss
      the moment anything upstream produced a capital. `toString(16)` does
      not today; this does not depend on it. */
  const want = [...new Set((hashes || [])
    .map((h) => String(h ?? '').trim().toLowerCase()).filter(Boolean))];
  if (!want.length) return { ok: true, seen: new Map() };
  const seen = new Map();
  for (let i = 0; i < want.length; i += SEEN_MAX) {
    const chunk = want.slice(i, i + SEEN_MAX);
    const r = await flatfoxFetch('/api/pictures/seen', {
      method: 'POST',
      /*  ZERO IS A GAP AND NOT AN ABSENT ONE. It means "only the identical
          picture", which is the one end of that slider that says something
          exact — and `gap ? …` read it as nothing and let the archive fall
          back to its own eight. Sent whenever it is a number. */
      body: JSON.stringify({ hashes: chunk,
                             ...(Number.isFinite(gap) ? { gap } : {}) }),
    });
    /*  A CHUNK THAT FAILED FAILS THE CALL. Half an answer about a gallery is
        worse than none: the pictures in the missing half would be drawn as
        strangers, which is the one thing this is for. */
    if (!r.ok) return r;
    const pics = r.body?.pictures ?? [];
    for (const pic of pics) {
      if (!pic || !pic.hash) continue;
      /*  A PER-HASH REFUSAL IS KEPT, not skipped. The route answers rather
          than refuses one bad hash in a page of twenty — "not a hash" comes
          back on that entry alone — and dropping it here turned the
          archive's own words into a generic "no answer for that hash" by the
          time the overlay said anything. The gallery ignores these; the
          single-picture road reports them. */
      seen.set(pic.hash, pic.error
        ? { seen: false, matches: [], error: pic.error }
        : { seen: !!pic.seen, matches: pic.matches ?? [] });
    }
  }
  return { ok: true, seen };
}

/** One of them, for the overlay — which has exactly one picture in front of
 *  it and wants the matches rather than a map. */
async function flatfoxSeen(hash, gap) {
  const r = await flatfoxSeenMany([hash], gap);
  if (!r.ok) return r;
  const pic = r.seen.get(String(hash ?? '').trim().toLowerCase()) ?? null;
  if (!pic || pic.error) {
    return { ok: false, kind: 'refused',
             reason: pic?.error || 'no answer for that hash' };
  }
  return { ok: true, seen: pic.seen, matches: pic.matches };
}

/* WHICH SITES THE ARCHIVE KNOWS, cached for ten minutes.
   It is configuration rather than content — the list changes when somebody
   edits the archive's code — so asking once per overlay would be a round
   trip for an answer that cannot have moved. Cleared when the settings
   change, because a different archive is a different vocabulary. */
let flatfoxVocab = null, flatfoxVocabAt = 0;
const FLATFOX_VOCAB_TTL = 10 * 60 * 1000;

async function flatfoxSites() {
  const t = Date.now();
  if (flatfoxVocab && t - flatfoxVocabAt < FLATFOX_VOCAB_TTL) return flatfoxVocab;
  const r = await flatfoxFetch('/api/sites');
  if (!r.ok) return r;
  flatfoxVocab = r;
  flatfoxVocabAt = t;
  return r;
}

/** What this page's words mean in the archive.
 *
 *  `tags` is whatever the extractor produced; `handles` is for a site where
 *  the handle is not a tag — on X it is read off the post, which is the
 *  case this whole bridge exists for.
 *
 *  THE ANSWER IS THE ARCHIVE'S, PASSED THROUGH. Every entry carries what was
 *  asked, the tag if there is one, its ancestors, and `via` — the dictionary
 *  that answered, which is `kaali` when a site has not been taught a word
 *  the shared vocabulary already knows. Nothing is reshaped here: a caller
 *  drawing pills wants the archive's own words for the three refusals
 *  (`ignored`, `refused`, unknown) and not this function's summary of them.
 */
async function flatfoxResolve({ url, tags = [], handles = [] }) {
  const site = flatfoxSiteFor(url);
  /* `kind` AND NOT A SENTENCE TO MATCH ON. A caller deciding how loudly to
     say this — a quiet note for "nothing is configured", a warning for "it
     did not answer" — would otherwise be reading English with a regex, which
     is the kind of coupling that breaks on a reworded message. */
  if (!site) {
    return { ok: false, kind: 'unmapped',
             reason: 'this page is not a site the archive maps' };
  }

  const known = await flatfoxSites();
  if (!known.ok) return known;
  const names = (known.body?.vocabulary || []).map((v) => v.site);
  if (names.length && !names.includes(site)) {
    /* Said rather than sent. A resolve under a name the archive does not
       have comes back empty, which is indistinguishable from a dictionary
       that simply does not know these words. */
    return { ok: false, kind: 'unmapped',
             reason: `the archive has no site named "${site}"` };
  }

  const split = flatfoxSplitTags(tags);
  /* THE `@` COMES OFF HERE. The archive strips it too — the resolve route
     and the alias route both do — but sending it means the answer's `asked`
     carries a character its `key` does not, and a caller zipping the reply
     against what it sent would have to know which of the two it is holding.
     Clean input beats a lenient reader. */
  /*  AND THIS IS WHOEVER THE PAGE NAMED, THROUGH EITHER DOOR. The gate below
      used to test the `handles` PARAMETER, and the only caller sends
      `{url, tags}` — the handle rides in as an `artist:` tag and comes back
      out through `flatfoxSplitTags`. So the address was asked every time, on
      top of whoever the page had already named, and `@BingoPanic` off the
      tweet plus `bingopanic` out of the path drew the origin offer TWICE.
      The save road has always gated on `split.handles`; this is the preview
      catching up to it. */
  const named = [...handles, ...split.handles]
    .map((h) => String(h ?? '').trim().replace(/^@+/, '')).filter(Boolean);
  //  The address is asked only when the caller named nobody: a site where the
  //  handle is in the page will have passed it, and should win.
  const fromUrl = named.length ? null : flatfoxHandleIn(url);
  /*  DEDUPED THE WAY THE ARCHIVE KEYS, which is `lower(handle)` — a Set keeps
      two spellings of one person apart and the archive does not. The first
      spelling is the one kept, so `asked` still echoes what was on the page. */
  const askHandles = [...new Map([...named, ...(fromUrl ? [fromUrl] : [])]
    .map((h) => [h.toLowerCase(), h])).values()];
  const askKeys = [...new Set(split.keys)];
  if (!askHandles.length && !askKeys.length) {
    return { ok: true, site, handles: [], keys: [] };
  }

  const r = await flatfoxFetch('/api/tags/resolve', {
    method: 'POST',
    body: JSON.stringify({ site, handles: askHandles, keys: askKeys }),
  });
  if (!r.ok) return r;
  return { ok: true, site, shared: known.body?.shared ?? null,
           handles: r.body?.handles ?? [], keys: r.body?.keys ?? [] };
}

/** The vocabulary, for the box you type a tag into.
 *
 *  ROWS, AND NOT STRINGS ANY MORE — `{ word, name, kind }`. `word` is what
 *  gets SAVED and `name` is what gets SHOWN, which is the same split
 *  `buildPill` has always made for a key the archive resolved. A tag arriving
 *  by autocomplete had no way to carry the second half, so it drew its slug
 *  while an identical tag read off the page drew "Castlevania: Belmont's
 *  Curse" — two spellings of one tag in one row of pills.
 *
 *  `kind` IS THE PREFIX ON `word`, and `general` stays bare. An unmarked tag
 *  IS general — the pill's own `splitCategoryTag` says so at this end and
 *  `readContentKey` at the other — so writing the
 *  prefix out would change the string that gets SAVED for every ordinary
 *  word.
 *
 *  THE SLUG IS STILL WHAT TRAVELS, because the slug is what the archive reads
 *  a key back as: `tenma-maemi` is matched and "Tenma Maemi" is only ever
 *  looked at.
 */
async function searchTags(prefix, opts = {}) {
  const q = String(prefix ?? '').trim();
  if (!q) return [];
  const r = await flatfoxFetch(
    `/api/tags?q=${encodeURIComponent(q)}&limit=${opts.limit || 30}`
    + (opts.kind ? `&kind=${encodeURIComponent(opts.kind)}` : ''));
  if (!r.ok) {
    console.error('Tag search failed:', r.reason);
    return [];
  }
  return (r.body?.tags ?? [])
    .map((t) => {
      const slug = t.slug || t.name;
      if (!slug) return null;
      const prefix = t.kind && t.kind !== 'general' ? t.kind : null;
      /*  `name` FALLS BACK TO THE SLUG rather than to nothing. A row with no
          display name is a row whose name IS its slug, and a pill drawing an
          empty string would be worse than one drawing a hyphenated word. */
      return { word: prefix ? `${prefix}:${slug}` : slug,
               name: t.name || slug,
               kind: t.kind || 'general' };
    })
    .filter(Boolean);
}

/** The same vocabulary, as rows, for a picker that has to show names.
 *
 *  WHY NOT ONE FUNCTION. The tag dropdown inserts a word and the origin
 *  picker names a PERSON: "Okiteru", with the slug underneath and a mint row
 *  when nothing matches at all. A shape that served both would be the richer
 *  one, and then the dropdown would be carrying four fields to draw one.
 */
async function searchArtists(prefix) {
  const q = String(prefix ?? '').trim();
  if (!q) return { ok: true, tags: [] };
  const r = await flatfoxFetch(
    `/api/tags?q=${encodeURIComponent(q)}&limit=12&kind=artist`);
  if (!r.ok) return r;
  /*  `kind` RIDES ALONG, where this used to drop it. The picker lights each
      row in its kind's colour, and a row with no kind fell back to the base
      grey — so the archive's own answer drew generic while the mint row below
      it, which sets the artist colour on itself, drew as the artist. The one
      real answer looked like the weaker of the two. */
  return { ok: true, tags: (r.body?.tags ?? []).map((t) => ({
    id: t.id, name: t.name, slug: t.slug, kind: t.kind ?? 'artist',
    uses: t.uses ?? 0 })) };
}

/* ── SAVES THAT DID NOT GO THROUGH ────────────────────────────────────────
 *
 * EXTENSION STORAGE AND NOT A VARIABLE, because the event page is
 * idle-terminated after about thirty seconds of quiet — a queue held in memory
 * would be emptied by the thing that makes a queue necessary.
 *
 * CAPPED, AND THE OLDEST GOES. A queue that grows without limit against a
 * machine that has been off for a week is a queue nobody will ever face; the
 * cap is what keeps it a list of things to do rather than a log.
 */
const OUTBOX_KEY = 'kaaliOutbox';
const OUTBOX_MAX = 50;

async function outboxRead() {
  try {
    const got = await browser.storage.local.get(OUTBOX_KEY);
    return Array.isArray(got[OUTBOX_KEY]) ? got[OUTBOX_KEY] : [];
  } catch {
    return [];
  }
}

/** Put a save by, with everything needed to make it again.
 *
 *  KEYED ON THE PAGE, so saving the same picture twice after two failures
 *  leaves one entry rather than two — somebody pressing Save again on a tab
 *  that is still open is retrying, not queueing a second copy.
 */
async function outboxAdd(entry) {
  const held = await outboxRead();
  const page = entry.pageUrl || entry.sourceUrl || '';
  const kept = held.filter((e) => (e.pageUrl || e.sourceUrl || '') !== page);
  kept.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    ...entry,
  });
  //  Oldest first in the array, so trimming the front drops the stalest.
  const next = kept.slice(-OUTBOX_MAX);
  try { await browser.storage.local.set({ [OUTBOX_KEY]: next }); } catch { /* full */ }
  return next.length;
}

async function outboxDrop(id) {
  const held = await outboxRead();
  const next = held.filter((e) => e.id !== id);
  try { await browser.storage.local.set({ [OUTBOX_KEY]: next }); } catch {}
  return next.length;
}

/** Push one again, from what was put by. `{ok}` or `{ok:false, reason}`.
 *
 *  NO TAB. Everything a save needs is in the entry but the bytes, and those
 *  re-fetch from the URL the entry holds — which is the whole reason the
 *  queue holds a URL rather than a file.
 *
 *  WHICH COSTS THE DUPLICATE CHECK, and only that: the hash is computed in a
 *  tab by a canvas and there is no tab here. The upload is unaffected and the
 *  archive still answers what the picture looks like once it arrives; what is
 *  missing is the warning BEFORE sending, on a picture somebody has already
 *  decided to save once. `reopen` is the road for anything that wants eyes.
 */
async function outboxRetry(id) {
  const held = await outboxRead();
  const want = held.find((e) => e.id === id);
  if (!want) return { ok: false, reason: 'that one is not waiting any more' };
  if (!want.imageUrl) {
    return { ok: false, reason: 'nothing to upload — reopen the page instead' };
  }
  const r = await handleSaveData({
    url: want.sourceUrl || want.pageUrl,
    tags: want.tags || [],
    //  A save that was put by with its artist taken off comes back the same
    //  way. Without this a retry re-reads the handle out of the address and
    //  quietly undoes the decision the panel is no longer around to make.
    ...(want.noArtist && { noArtist: true }),
    imageUrl: want.imageUrl,
    mediaType: want.mediaType || 'image',
    timestamp: new Date().toISOString(),
    ...(want.posterUrl && { hashUrl: want.posterUrl }),
    ...(want.destination && { destination: want.destination }),
    ...(want.poolId && { poolId: want.poolId, poolIndex: want.poolIndex }),
    //  No `sender`, so no hash is asked for. See the note above.
  });
  if (r.success) {
    const left = await outboxDrop(id);
    return { ok: true, left };
  }
  /*  THE REASON IS REWRITTEN rather than appended: what matters is why it
      failed THIS time, and a list of every attempt is a log inside a queue. */
  const next = (await outboxRead()).map((e) => (e.id === id
    ? { ...e, error: r.error || 'the save did not go through', tried: new Date().toISOString() }
    : e));
  try { await browser.storage.local.set({ [OUTBOX_KEY]: next }); } catch {}
  return { ok: false, reason: r.error || 'the save did not go through',
           ...(r.belongs ? { belongs: r.belongs } : {}) };
}

/** Hand the oldest one back to the page it came from.
 *
 *  THE PAGE AND NOT THE PICTURE. The stored `imageUrl` was resolved when the
 *  save was attempted and can have gone stale — a twimg URL outlives a
 *  session, a booru's does not always — so the tab re-resolves its own media
 *  and only the WORDS are restored. Those are the part that cost somebody
 *  time; the URL is something the page can work out again.
 */
/*  WAIT FOR THE CONTENT SCRIPT, not just for the tab. `complete` is the
    document; the overlay's own IIFEs run on it, and a message sent before
    they do is a message nobody hears — which is the same fault the tab
    sweep reports as a deaf tab.
    SHARED with the hand-off below, which opens a tab for the same reason and
    would otherwise have its own copy of this to keep in step. */
async function tabReady(tabId, ms = 20000) {
  await new Promise((resolve) => {
    const onDone = (id, info) => {
      if (id !== tabId || info.status !== 'complete') return;
      browser.tabs.onUpdated.removeListener(onDone);
      resolve();
    };
    browser.tabs.onUpdated.addListener(onDone);
    setTimeout(() => {
      browser.tabs.onUpdated.removeListener(onDone);
      resolve();
    }, ms);
  });
  await new Promise((r) => setTimeout(r, 500));
}

async function outboxReopen(id) {
  const held = await outboxRead();
  const want = id ? held.find((e) => e.id === id) : held[0];
  if (!want) return { ok: false, reason: 'nothing waiting' };
  const url = want.pageUrl || want.sourceUrl;
  if (!url) { await outboxDrop(want.id); return { ok: false, reason: 'no page to reopen' }; }

  const tab = await browser.tabs.create({ url, active: true });
  await tabReady(tab.id);

  try {
    await browser.tabs.sendMessage(tab.id, {
      action: 'show-overlay-queued',
      queued: want,
    });
  } catch (err) {
    return { ok: false, reason: `the page did not answer: ${err.message}` };
  }
  /*  DROPPED ONCE IT IS IN SOMEBODY'S HANDS. If the save fails again it is
      queued again by the same road that queued it the first time, so keeping
      it here as well would make two entries for one picture. */
  const left = await outboxDrop(want.id);
  return { ok: true, left, url };
}

/* ══ WHAT THE ARCHIVE COULD NOT FETCH, FETCHED HERE ════════════════════════
 *
 * THE ARCHIVE CANNOT HAVE THESE BYTES AND NO HOST LIST WILL CHANGE THAT. A
 * post on X that is adult-flagged answers a signed-out caller with a sign-in
 * shell whatever user-agent it sends, and a video is not an address at all —
 * it is an API answer the player asks for. The recorder has no cookies and
 * neither does an editor pasting a link.
 *
 * THIS BROWSER IS THE ONLY LOGGED-IN THING IN THE SYSTEM. So the archive
 * parks what it failed to fetch, publishes the list at `/api/handoff`, and
 * this takes it: open the post out of sight, let the extractor that already
 * works on x.com read it, hand the bytes back onto THE SAME ROW. Not a new
 * upload — the submitter's credit, title and tags are already on that row and
 * a second row would take the credit with it.
 *
 * OUT OF SIGHT AND NOT HEADLESS, which is a real distinction and worth being
 * honest about: `active: false` means no window steals focus and nothing has
 * to be clicked, but the tab does load. It has to. A Twitter video's address
 * is recorded off the PLAYER'S OWN TRAFFIC in that tab — see
 * `resolveTwitterVideo` — so a version with no tab at all would be the
 * GraphQL road rebuilt in here, with a bearer token and query ids that go
 * stale on somebody else's schedule.
 *
 * ONE AT A TIME AND FEW PER PASS. Opening nine tabs at once to scrape a site
 * that rate-limits is how an account gets a timeout, and the list is not
 * going anywhere.
 */
/*  OFF, AND IT STAYS OFF UNTIL IT WORKS. This opened a Twitter tab every
    fifteen minutes, failed, closed it and said nothing — a flash on the
    screen, a number on the icon that would not go down, and no way to find
    out why. A loop that does not do its job does not get to keep running;
    `run-handoff` still does a pass by hand, and that pass now reports. */
const HANDOFF_AUTO = false;
const HANDOFF_EVERY_MS = 15 * 60 * 1000;
const HANDOFF_PER_PASS = 3;
//  How long to let a post RENDER before giving up on it. `tabs.onUpdated`
//  says `complete` when the shell has loaded, which on x.com is well before
//  the post is on the page — so asking once at that moment reads an empty
//  page and blames the sign-in. Asked again every second instead.
const HANDOFF_RENDER_MS = 15000;
//  Only what this extension has an extractor and a cookie for. The archive
//  lists everything it could not fetch; which of those are THIS browser's
//  problem is a question only this side can answer.
const HANDOFF_HOSTS = /(?:^|\.)(?:twitter\.com|x\.com)$/i;
let handoffBusy = false;

/** What the archive is waiting on, narrowed to what this browser can get. */
async function handoffList() {
  const r = await flatfoxFetch('/api/handoff?limit=50');
  if (!r.ok) return { ok: false, reason: r.reason };
  const all = Array.isArray(r.body?.waiting) ? r.body.waiting : [];
  return { ok: true,
           waiting: all.filter((w) => HANDOFF_HOSTS.test(String(w.host || ''))) };
}

/** The count on the toolbar icon. Nothing else reports this, and a silent
 *  background job is one nobody can tell is working. */
function handoffBadge(n) {
  try {
    browser.action.setBadgeText({ text: n > 0 ? String(n) : '' });
    if (browser.action.setBadgeBackgroundColor) {
      browser.action.setBadgeBackgroundColor({ color: '#8e1f2e' });
    }
  } catch { /* no action in this context */ }
}

/** Open one parked post out of sight, read it, hand the bytes over. */
async function handoffOne(job) {
  let tab = null;
  try {
    tab = await browser.tabs.create({ url: job.url, active: false });
    await tabReady(tab.id);
    /*  ASKED UNTIL THERE IS SOMETHING TO ANSWER WITH. One ask half a second
        after `complete` is an ask before x.com has drawn the post, and an
        empty page is indistinguishable from a signed-out one — which is what
        this reported, every time, for fifteen minutes at a stretch. */
    let said = null, lastErr = null;
    const until = Date.now() + HANDOFF_RENDER_MS;
    for (;;) {
      try {
        said = await browser.tabs.sendMessage(tab.id, { action: 'describe-page' });
        lastErr = null;
      } catch (err) {
        said = null;
        lastErr = err;
      }
      if (said?.imageUrl) break;
      if (Date.now() >= until) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (lastErr) {
      return { ok: false, reason: `the page did not answer: ${lastErr.message}` };
    }
    if (!said?.supported) {
      return { ok: false, reason: said?.error || 'nothing this extension can read' };
    }
    if (!said.imageUrl) {
      /*  THE SIGN-IN SHELL, SEEN FROM IN HERE. A post this browser is not
          logged in for reads as a page with no media on it, which is exactly
          what the archive already said about it — so saying so is the only
          useful thing left. */
      return { ok: false,
               reason: `no media on that page after ${HANDOFF_RENDER_MS / 1000}s`
                       + ' — is this browser signed in, and did the post load?' };
    }
    //  IT THROWS, it does not report: see `fetchMediaBlob`. A 429 from the
    //  CDN and a sign-in redirect both arrive as an exception, and swallowing
    //  it here would file the row as unfetchable for a reason nobody can read.
    let got;
    try {
      got = await fetchMediaBlob(said.imageUrl, `handoff-${job.id}`);
    } catch (err) {
      return { ok: false, reason: `could not fetch the media — ${err.message}` };
    }
    if (!got?.blob) return { ok: false, reason: 'the media came back empty' };
    /*  ONTO THE ROW, and the only header is the content type: the title, the
        tags and the uploader are already there and sending them would be this
        browser overwriting a person's work with an extractor's guess. */
    const put = await flatfoxFetch(
      `/api/snippets/${encodeURIComponent(job.id)}/media`,
      { method: 'POST',
        headers: { 'content-type': got.blob.type || 'application/octet-stream',
                   'x-upload-name': encodeURIComponent(got.suggestedFilename || '') },
        body: got.blob });
    if (!put.ok) return { ok: false, reason: put.reason };
    return { ok: true, duplicate: put.body?.duplicate ?? null };
  } finally {
    //  The tab was opened for this and nothing else, open or not.
    if (tab?.id != null) { try { await browser.tabs.remove(tab.id); } catch { /* gone */ } }
  }
}

/** The post number out of an X address, which is the only part that is
 *  stable: `x.com` and `twitter.com`, `/photo/1`, a tracking query and a
 *  handle that has since changed all name the same post. */
function handoffKey(url) {
  const s = String(url || '');
  const m = s.match(/\/status(?:es)?\/(\d+)/);
  if (m) return `x:${m[1]}`;
  try {
    const u = new URL(s);
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname}${u.search}`;
  } catch { return s; }
}

/** Is THIS page one the archive is waiting for? `{waiting, id}`.
 *
 *  Asked by the overlay as it opens, which is the moment the answer is
 *  wanted and the only moment it is cheap: the list is small and this is one
 *  request to the archive, not one per row.
 */
async function handoffFor(url) {
  const want = handoffKey(url);
  if (!want) return { waiting: false };
  const list = await handoffList();
  if (!list.ok) return { waiting: false, reason: list.reason };
  const hit = list.waiting.find((w) => handoffKey(w.url) === want);
  return hit ? { waiting: true, id: hit.id, url: hit.url } : { waiting: false };
}

/** The bytes off the tab somebody is LOOKING AT, onto a row that is waiting.
 *
 *  THE WHOLE POINT OF THE REWRITE. The background pass opened its own tab and
 *  read it before the post had rendered, could not tell an empty page from a
 *  signed-out one, and reported the wrong reason either way. This reads a tab
 *  that a person opened, signed in, with the post in front of them — so the
 *  two failure modes that killed the automatic version cannot happen.
 */
/** What the panel is holding, in the shape the archive's hand-over takes.
 *
 *  THE SAME THREE QUESTIONS THE SAVE ASKS — `site`, `handles`, `keys` — plus
 *  the panel's own words as `taglets`, because over there they go through the
 *  same two functions. Nothing here REPLACES: the route adds what it is given
 *  and ignores a word the row already has, which is what makes pressing the
 *  button twice harmless.
 *
 *  THE HANDLE IS IN THE ADDRESS ON X and nowhere else — nobody types it — so
 *  the fallback that the save road uses is here too, and it defers the same
 *  way: if the panel named an artist, or typed one of its own, the address is
 *  not asked. Taking the artist pill off and having the URL put it back is
 *  the bug that rule exists for.
 */
function handoffMeta(words, pageUrl) {
  if (!words) return null;
  const site = flatfoxSiteFor(pageUrl || '');
  const split = flatfoxSplitTags(words.tags || []);
  const named = split.handles
    .map((h) => String(h ?? '').trim().replace(/^@+/, '')).filter(Boolean);
  const tagletArtist = flatfoxSplitTags(words.taglets || []).handles.length > 0;
  const fromUrl = (named.length || tagletArtist) ? null : flatfoxHandleIn(pageUrl || '');
  const handles = [...new Map([...named, ...(fromUrl ? [fromUrl] : [])]
    .map((h) => [h.toLowerCase(), h])).values()];
  const taglets = (words.taglets || []).map(flatfoxTaglet);
  const meta = {
    //  The site's words are unanswerable without the site to answer them
    //  against, so they travel together or not at all.
    ...(site ? { site } : {}),
    ...(site && handles.length ? { handles } : {}),
    ...(site && split.keys.length ? { keys: split.keys } : {}),
    ...(taglets.length ? { taglets } : {}),
    ...(words.title ? { title: String(words.title).slice(0, 300) } : {}),
  };
  //  Nothing to say is said by not sending the header at all: the route
  //  reads it only when it is there, and an empty object is still a parse.
  return Object.keys(meta).length ? meta : null;
}

async function handoffFromTab(tabId, id, words = null) {
  let said;
  /*  THE SAME MEDIA THE SAVE WOULD SEND. This asked `describe-page`, which
      resolves the page from scratch with no hint — a second resolution of
      something the overlay had already resolved when it opened. For a still
      the hintless pass finds the same file and nobody noticed; for a video it
      finds nothing and answered "No image found on this tweet." while the
      overlay sat there showing the resolved playlist.
      So: take what the tab already has, and only fall back to resolving when
      there is nothing — which is the background sweep's case, where no
      overlay has opened and there is no hint to be had either way. */
  try {
    said = await browser.tabs.sendMessage(tabId, { action: 'current-media' });
  } catch { said = null; }
  if (!said?.imageUrl) {
    try {
      said = await browser.tabs.sendMessage(tabId, { action: 'describe-page' });
    } catch (err) {
      return { ok: false, reason: `this page did not answer: ${err.message}` };
    }
  }
  if (!said?.imageUrl) {
    return { ok: false, reason: said?.error || 'no media found on this page' };
  }
  let got;
  try {
    got = await fetchMediaBlob(said.imageUrl, `handoff-${id}`);
  } catch (err) {
    return { ok: false, reason: `could not fetch the media — ${err.message}` };
  }
  if (!got?.blob) return { ok: false, reason: 'the media came back empty' };
  const meta = handoffMeta(words, said.pageUrl || '');
  const put = await flatfoxFetch(
    `/api/snippets/${encodeURIComponent(id)}/media`,
    { method: 'POST',
      headers: { 'content-type': got.blob.type || 'application/octet-stream',
                 'x-upload-name': encodeURIComponent(got.suggestedFilename || ''),
                 ...(meta ? { 'x-upload-meta': encodeURIComponent(JSON.stringify(meta)) } : {}) },
      body: got.blob });
  if (!put.ok) return { ok: false, reason: put.reason };
  handoffRun.lastSent = id;
  return { ok: true, duplicate: put.body?.duplicate ?? null };
}

/** One pass over the list. Safe to call from anywhere; it will not overlap. */
async function handoffRun({ max = HANDOFF_PER_PASS } = {}) {
  if (handoffBusy) return { ok: false, reason: 'already running' };
  handoffBusy = true;
  try {
    const list = await handoffList();
    if (!list.ok) return list;
    handoffBadge(list.waiting.length);
    const done = [], failed = [];
    for (const job of list.waiting.slice(0, max)) {
      const r = await handoffOne(job);
      (r.ok ? done : failed).push({ id: job.id, url: job.url, reason: r.reason });
      //  A gap between posts, for the reason the pass is small.
      await new Promise((r2) => setTimeout(r2, 1500));
    }
    handoffBadge(Math.max(list.waiting.length - done.length, 0));
    /*  OUT LOUD. The timed pass threw its result away, so a row that failed
        every quarter of an hour for a week left no trace anywhere. */
    console.log(`[kaali] handoff: ${list.waiting.length} waiting,`
                + ` ${done.length} handed over, ${failed.length} failed`);
    for (const f of failed) console.warn(`[kaali] handoff failed ${f.url} — ${f.reason}`);
    return { ok: true, waiting: list.waiting.length,
             handed: done.length, done, failed };
  } finally {
    handoffBusy = false;
  }
}

/* ── WHICH TABS ARE EVEN CANDIDATES ───────────────────────────────────────
 *
 * READ OFF THE MANIFEST RATHER THAN LISTED HERE. The content-script blocks
 * already name every site with an extractor, so a second list in this file
 * would be a list to forget: adding a booru would leave the sweep blind to it
 * with nothing failing anywhere.
 *
 * `<all_urls>` IS EXCLUDED, which is the whole trick. The core tier matches
 * everything — that is how F2 works on a page nobody wrote an extractor for —
 * so counting it would make every open tab a candidate. What is wanted is the
 * SITE-SPECIFIC blocks, and those are exactly the ones that name hosts.
 *
 * A deaf tab is judged by its URL because there is nobody in it to ask. That
 * is a guess, and it is the right way round: a tab this list is wrong about
 * costs one line in a panel, while a missing one costs a picture.
 */
let flatfoxTabHosts = null;

function tabHostPatterns() {
  if (flatfoxTabHosts) return flatfoxTabHosts;
  const out = [];
  for (const block of browser.runtime.getManifest().content_scripts || []) {
    for (const m of block.matches || []) {
      if (m === '<all_urls>') continue;
      /*  A match pattern is not a regex and must not be fed to one as it
          stands: the dots are literal and only `*` is a wildcard. */
      const host = m.replace(/^\*:\/\//, '').replace(/\/.*$/, '');
      const rx = '^' + host.split('*').map((p) =>
        p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
      out.push(new RegExp(rx, 'i'));
    }
  }
  flatfoxTabHosts = out;
  return out;
}

function tabLooksSupported(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return tabHostPatterns().some((rx) => rx.test(host));
}

/** Every open tab that has something to save, and every one that cannot say.
 *
 *  ASKED RATHER THAN GUESSED, for the tabs that can answer: the content
 *  script runs the site's own extractor and knows whether it found anything,
 *  which a URL cannot. The guess is only for the tabs that do not answer at
 *  all, where there is nobody to ask.
 */
async function collectSupportedTabs() {
  const tabs = await browser.tabs.query({});
  const ready = [], deaf = [];
  for (const t of tabs) {
    if (!t.id || !t.url || !/^https?:/i.test(t.url)) continue;
    let said = null;
    try {
      said = await browser.tabs.sendMessage(t.id, { action: 'describe-page' });
    } catch {
      /*  NOBODY HOME. The page loaded before this extension did — or before
          its last reload — so no content script was ever injected into it.
          Only worth mentioning for a tab we would have had something to say
          about; the other forty are somebody's email. */
      if (tabLooksSupported(t.url)) {
        deaf.push({ tabId: t.id, url: t.url, title: t.title || t.url });
      }
      continue;
    }
    if (said && said.supported && said.imageUrl) {
      ready.push({ tabId: t.id, title: t.title || said.pageUrl, ...said });
    }
  }
  return { ready, deaf };
}

/** Reload the tabs that could not answer, and wait for them to come back.
 *
 *  ONLY WHEN ASKED. A reload throws away whatever was typed into a page, so
 *  this is a button in the panel rather than something the sweep does on its
 *  own when it meets a tab it cannot talk to.
 */
async function reloadTabs(ids, timeoutMs = 20000) {
  const waiting = new Set(ids);
  if (!waiting.size) return { reloaded: 0 };
  const done = new Promise((resolve) => {
    const onDone = (tabId, info) => {
      if (!waiting.has(tabId) || info.status !== 'complete') return;
      waiting.delete(tabId);
      if (!waiting.size) {
        browser.tabs.onUpdated.removeListener(onDone);
        resolve();
      }
    };
    browser.tabs.onUpdated.addListener(onDone);
    //  A tab that never finishes must not hold the panel for ever.
    setTimeout(() => {
      browser.tabs.onUpdated.removeListener(onDone);
      resolve();
    }, timeoutMs);
  });
  for (const id of ids) {
    try { await browser.tabs.reload(id); } catch { waiting.delete(id); }
  }
  await done;
  /*  A CONTENT SCRIPT IS NOT READY THE INSTANT A TAB IS. `complete` is the
      document, and the script's own IIFEs run on it — a short settle rather
      than a race the panel would report as "still deaf". */
  await new Promise((r) => setTimeout(r, 400));
  return { reloaded: ids.length };
}

// Handle data saving
async function handleSaveData(data) {
  const startTime = performance.now();

  //  THE WHOLE ROAD, not just the half that talks to flatfox. The duplicate
  //  check below reads `similarityThreshold` and runs before any
  //  `flatfoxFetch`, so a woken worker would judge against the default while
  //  the real settings were still arriving. One await at the door.
  await settingsReady;
  try {
    console.log("🔄 handleSaveData starting...", data); // ✅ Add debugging
    
    // Generate filenames
    const timestamp = new Date().getTime();
    let urlParts;
    try {
      urlParts = new URL(data.url);
    } catch (e) {
      console.error("Invalid URL:", data.url);
      urlParts = { hostname: "unknown" };
    }
    const domain = urlParts.hostname ? urlParts.hostname.replace(/^www\./, '') : "unknown";
    /*  THE CALLER'S NAME WHEN IT HAS ONE. A page gives a domain and a clock
        and nothing else, which is why that was the fallback; a post's anchor
        gives the file's real name in `?f=`, and the archive names an upload
        from exactly this. */
    /*  THE EXTENSION COMES OFF FIRST. `fetchMediaBlob` appends one of its
        own — from the url, then from the content type — so a base that
        still carried `.png` would arrive as `Baesquat.png.png`. */
    const baseFilename = data.filename
      ? String(data.filename).replace(/\.[a-z0-9]{1,8}$/i, '')
          .replace(/[\\/:*?"<>|]+/g, '_').trim().slice(0, 200) || `${domain}_${timestamp}`
      : `${domain}_${timestamp}`;
    
    // ✅ INITIALIZE variables at function level
    let imageHash = null;
    let duplicateWarning = null;
    
    // Calculate hash if we have an image URL
    if (data.imageUrl) {
      try {
        // Request hash calculation from content script
        if (data.sender && data.sender.tab && data.sender.tab.id) {
          console.log("Requesting hash calculation from content script");
          const response = await browser.tabs.sendMessage(data.sender.tab.id, {
            action: "compute-image-hash",
            imageUrl: data.imageUrl,
            mediaType: data.mediaType || 'image',
            hashUrl: data.hashUrl || null
          });
          
          if (response && response.success) {
            imageHash = response.hash;
            console.log("Hash computed successfully:", imageHash);
            
            // ✅ Check for duplicates if we have a hash and duplicate detection is enabled
            if (settings.duplicateDetection !== false && imageHash) {
              console.log("Checking for duplicates with hash:", imageHash);
              const duplicateCheck = await checkForDuplicateImage(
                imageHash,
                /*  8, like the overlay's probe, the server and the
                    options page. This used to say 10 on its own.
                    `??` AND NOT `||`: zero is the strictest setting the
                    slider offers and `||` read it as unset, so the one end
                    that means something exact behaved like the middle. */
                settings.similarityThreshold ?? 8
              );
              
              if (duplicateCheck.isDuplicate) {
                console.log("Duplicate found, but continuing with save:", duplicateCheck);
                duplicateWarning = {
                  isDuplicate: true,
                  exactMatch: duplicateCheck.exactMatch,
                  distance: duplicateCheck.distance,
                  originalRecord: duplicateCheck.originalRecord
                };
                // ✅ Continue with save operation instead of returning early
              }
            }
          } else {
            console.warn("Hash computation failed:", response);
          }
        } else {
          console.warn("Cannot compute hash - no sender tab information");
        }
      } catch (error) {
        console.error("Error during hash calculation:", error);
        // Continue even if hash calculation fails
      }
    }
    
    // ---- Fetch media bytes ----
    let blobInfo = null;
    if (data.imageUrl) {
      try {
        blobInfo = await fetchMediaBlob(data.imageUrl, baseFilename);
      } catch (err) {
        return { success: false, error: `could not fetch the file — ${err.message}` };
      }
      if (!blobInfo) {
        return { success: false, error: 'Failed to fetch media bytes' };
      }
    }

    /* ---- POST to flatfox: the file as the body, the rest in headers ----
       THE WORDS AND NOT THE NAMES. A `categorizedTags` dictionary of
       category to list used to be built right here, because that is what
       kaali's sidecar wanted; flatfox takes the words as the extractor wrote
       them, because it resolves them itself through the same function the
       overlay's pills were drawn from, and a word it cannot answer is PARKED
       for review rather than lost. So the split here is the bridge's own,
       not a second format — and the dictionary was computed for nobody from
       the day the sidecar stopped being written until it was removed. */
    const site = flatfoxSiteFor(data.url);
    const split = flatfoxSplitTags(data.tags || []);
    //  Same fallback as the resolve: on X the artist is in the address.
    const named = split.handles
      .map((h) => String(h ?? '').trim().replace(/^@+/, '')).filter(Boolean);
    /*  AN EMPTY LIST IS TWO DIFFERENT ANSWERS and this used to read them as
        one. The fallback exists because on X the handle is only ever in the
        address — nobody types it — so "no artist named" meant "look there".
        But taking the artist pill OFF the row also leaves the list empty, and
        the address then put the handle straight back: the panel said one tag
        and the archive got two, with the artist arriving as something to
        unpick in Review. `noArtist` is the panel saying it on purpose, which
        is the only thing that can tell the two apart from here.
        ABSENT MEANS THE OLD BEHAVIOUR, which is what the sweep and the outbox
        retry want: those carry a stored list and never had a row to clear. */
    /*  AND A PANEL-TYPED ARTIST COUNTS AS NAMING ONE. `named` is built from
        `data.tags`, so an artist the panel supplied arrives in `taglets` and
        was invisible here -- the row said Luci, the list looked empty, and
        the address put the uploader back as a second artist to unpick in
        Review. Only the GUARD reads these: a taglet is this archive's word,
        matched by slug, and must not join `handles` and be asked as a site
        handle. */
    const tagletArtist = flatfoxSplitTags(data.taglets || []).handles.length > 0;
    const fromUrl = (named.length || data.noArtist || tagletArtist)
      ? null : flatfoxHandleIn(data.url);
    //  And the same dedupe, on the word the archive keys on rather than on
    //  the spelling: two roads that have to agree are written the same way.
    const handles = [...new Map([...named, ...(fromUrl ? [fromUrl] : [])]
      .map((h) => [h.toLowerCase(), h])).values()];

    if (!blobInfo) {
      //  There is no road into the archive that is not bytes. kaali would
      //  write a sidecar with no picture beside it; this cannot, and saying
      //  so beats writing a row nobody can look at.
      return { success: false, error: 'nothing to upload — no media on this page' };
    }
    if (!site) {
      /* REPORTED BEFORE THE UPLOAD rather than after it. The archive would
         take the bytes and answer `refused: no site named "..."` for the tags
         alone, leaving a picture with none — and the words are most of why
         anybody saves from a booru. */
      return { success: false,
               error: 'flatfox has no name for this site, so its tags cannot be filed' };
    }

    const meta = {
      site,
      ...(handles.length && { handles }),
      ...(split.keys.length && { keys: split.keys }),
      /*  AND THE WORDS THIS PANEL'S OWN FIELD PUT THERE, which are not the
          site's words and must not be asked as though they were. The archive
          matches a taglet on `slugify(name)` against the vocabulary — no
          site, no alias table — so a name picked out of its own autocomplete
          attaches instead of parking as a mapping question about a word that
          was never on the page. Omitted when empty, so a save with no hand
          tags sends exactly what it sent before. */
      ...(Array.isArray(data.taglets) && data.taglets.length
          && { taglets: data.taglets.map(flatfoxTaglet) }),
      /*  WHAT TO CALL IT. The route takes `title` in the meta and applies it
          over the name it derived from the filename, so sending one is the
          difference between a clip called "Tenma loses to a vending machine"
          and one called "mandelbrot-240". Omitted when the panel had none:
          absent means "name it the way you always did", and '' would mean
          "call it nothing". Every destination may carry one now — the panel
          offers the field whatever the chip says. */
      ...(data.title && { title: String(data.title).slice(0, 300) }),
      /* WHERE IT CAME FROM, under the archive's own name for the field. It
         is inert over there — nothing scans for it — and it is the one thing
         that cannot be recovered from the file later. */
      ...(data.url && { source_url: data.url }),
      ...(data.poolId && {
        pool_key: String(data.poolId).trim(),
        poolIndex: parseInt(data.poolIndex, 10) || 0,
      }),
    };

    const saveStartTime = performance.now();
    const sent = await flatfoxUpload({
      //  Pictures to the Gallery, moving pictures to Snippets — which is a
      //  GUESS from the url and the player, and the archive decides from the
      //  codecs. See the destination chip: a refusal names the right one.
      kind: data.destination === 'snippet' || data.destination === 'gallery'
        ? data.destination
        : (blobInfo.mediaType === 'image' ? 'gallery' : 'snippet'),
      blob: blobInfo.blob,
      filename: blobInfo.suggestedFilename,
      meta,
    });
    const saveTime = performance.now() - saveStartTime;

    if (!sent.ok) {
      /* THE RIGHT FILE IN THE WRONG PANEL IS ITS OWN ANSWER over there, and
         the only failure worth a second press rather than a shrug. The
         archive names the collection the file belongs in; the chip moves to
         it so the next Save is the one that works. */
      const belongs = sent.status === 415 && sent.body?.media
        ? (sent.body.media === 'still' ? 'gallery' : 'snippet')
        : null;
      console.error('flatfox save failed:', sent.reason);
      return { success: false, error: sent.reason, kind: sent.kind,
               ...(belongs ? { belongs } : {}) };
    }

    const totalTime = performance.now() - startTime;
    console.log(`📊 SAVE PERFORMANCE: archive=${saveTime.toFixed(2)}ms total=${totalTime.toFixed(2)}ms`);

    return {
      success: true,
      mediaSuccess: true,
      mediaType: blobInfo.mediaType,
      jsonSuccess: true,
      imageHash,
      duplicateWarning,
      //  The archive's own receipt: the row, what it was parked for, and the
      //  sequence it joined. `already` when the bytes were already here.
      archive: sent.body ?? null,
    };
    
  } catch (error) {
    console.error("❌ Error in handleSaveData:", error);
    return { success: false, error: error.message };
  }
}

function setupContextMenu() {
  // "page" alone is suppressed over a video element, which is why
  // right-clicking a video used to offer nothing at all. Listing
  // "video" too keeps the picker reachable there.
  browser.contextMenus.create({
    id: "select-image-mode",
    title: "Select Images for Tag Saver",
    contexts: ["page", "video"]
  });

  browser.contextMenus.create({
    id: "save-specific-image",
    title: "Save this Image with Tags",
    contexts: ["image"]
  });

  browser.contextMenus.create({
    id: "save-specific-video",
    title: "Save this Video with Tags",
    contexts: ["video"]
  });
}

// Get pool highest index
/** The highest place taken in a sequence, or -1 for one nobody has started.
 *
 *  ASKED BY THE NAME THE EXTENSION MINTED, because that is the only name it
 *  has: `pool_key` goes up with every save and the archive maps it to a pool
 *  of its own, whose id never comes back down. `GET /api/pools?key=` answers
 *  `next` — where the following picture goes — so the highest taken place is
 *  one less, and a name nobody has used answers nothing at all rather than
 *  bringing a sequence into being.
 */
async function getPoolHighestIndex(poolId) {
  const key = String(poolId ?? '').trim();
  if (!key) return -1;
  const r = await flatfoxFetch(`/api/pools?key=${encodeURIComponent(key)}`);
  if (!r.ok) {
    console.error('Pool lookup failed:', r.reason);
    return -1;
  }
  const pool = r.body?.pools?.[0] ?? null;
  /*  `next` IS THE NUMBER THE ARCHIVE ACTUALLY COMPUTES and this returns the
      one before it, because every caller here adds one back. Going through
      `next` rather than asking for a maximum keeps one arithmetic in one
      place: a pool with a HOLE in it has fewer members than places, and
      counting would land the next picture on top of somebody. */
  return typeof pool?.next === 'number' ? pool.next - 1 : -1;
}

/*  EIGHT CHARACTERS OF THE ARCHIVE'S OWN ALPHABET, minted here. kaali handed
    these out from a route; under flatfox the extension never learns the
    archive's id for a sequence anyway — it sends a NAME and the archive maps
    it — so the round trip was buying nothing. `POST /api/pools/mint` over
    there asks `tag.attach` and spends a credit, for an id that is only ever
    compared against other ids this extension sent.
    THE ALPHABET MATTERS A LITTLE: a key pasted out of one of the archive's
    own panels and one minted here should look like the same kind of string,
    or the field reads as two different things depending on where it came
    from. Crockford's, as the archive mints its pool ids with — no I, L, O or
    U, so nothing in it can be misread aloud or mistyped for a digit. */
const POOL_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

async function generatePoolId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let out = '';
  //  & 31 and not % 32: the alphabet is exactly 32 long, so the mask is the
  //  modulo and every character is equally likely without a retry loop.
  for (const b of bytes) out += POOL_ALPHABET[b & 31];
  return { success: true, poolId: out, source: 'client' };
}

// Handle context menu clicks
browser.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "select-image-mode") {
    // Send message to content script to activate selection mode
    browser.tabs.sendMessage(tab.id, {
      action: "start-selection-mode"
    });
  } 
  else if (info.menuItemId === "save-specific-image") {
    // Save this specific image with tags
    const imageUrl = info.srcUrl;
    
    // Send message to content script to show the overlay with this image
    browser.tabs.sendMessage(tab.id, {
      action: "show-overlay-with-image",
      imageUrl: imageUrl
    });
  }
  else if (info.menuItemId === "save-specific-video") {
    // A video's srcUrl is the blob: handle its player is playing, not
    // anything that can be downloaded. The content script uses it to
    // identify which player was clicked and resolves the real file.
    browser.tabs.sendMessage(tab.id, {
      action: "show-overlay-with-video",
      videoSrc: info.srcUrl
    });
  }
});

// Open overlay via hotkey or icon click
browser.commands.onCommand.addListener((command) => {
  if (command === "open-overlay") {
    // Send explicit message to trigger the smart overlay
    browser.tabs.query({active: true, currentWindow: true}).then(tabs => {
      browser.tabs.sendMessage(tabs[0].id, {
        action: "smart-overlay-shortcut"
      });
    });
  }
});

//browser.action.onClicked.addListener(() => {
//  showContentOverlay();
//});

async function showContentOverlay() {
  try {
    // Get current tab
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    
    // Send message to content script
    const response = await browser.tabs.sendMessage(tab.id, {
      action: "show-overlay"
    });
    
    return response;
  } catch (error) {
    console.error("Error showing overlay:", error);
    return { success: false, error: error.message };
  }
}


/* ── AND THE PUSH ─────────────────────────────────────────────────────────
 *
 * ONE AT A TIME AND NOT AT ONCE. The archive counts pending uploads per
 * collection and refuses past the cap, so forty in flight is the shape that
 * trips it — and a sequence wants its places in order anyway. Sequential also
 * means a failure is attributable: the summary can say WHICH tab.
 *
 * NOTHING IS REFETCHED HERE. Each tab already resolved its own media when it
 * answered `describe-page`, and `handleSaveData` asks that tab for the hash —
 * so the picture is fetched once, by the background, exactly as a single save
 * fetches it.
 */
/** Every file the sheet picked, one at a time, with one set of words.
 *
 *  `sweepTabs` WITH A DIFFERENT SOURCE OF ITEMS, and deliberately the same
 *  shape: `handleSaveData` per item, the outbox for anything that does not
 *  land, and a result row per file so the panel can name what failed rather
 *  than count it. What it does NOT share is where the items come from — a
 *  sweep asks each tab what it is holding, and here the tab is the one the
 *  panel is open in and the extractor has already read it.
 *
 *  ONE SEQUENCE IS THE POST'S OWN ORDER, which is why the pool id is minted
 *  once up here and the index is the position in `items`: the archive's
 *  count would renumber a batch whose third file failed.
 *
 *  THE HASH IS COMPUTED IN THE TAB, same as the sweep — `sender.tab.id` is
 *  the tab the port came from, which is the tab the pictures are on, which
 *  is the only context that can fetch them without a CORS argument.
 */
/*  Longer than the fetch's own deadline, because an item is a fetch plus a
    hash plus an upload and the point is to catch a WEDGE rather than to race
    a slow one. */
const ITEM_CEILING_MS = 180000;

async function savePostFiles({ items = [], tags = [], taglets = [], pool = false,
                               destination = null, pageUrl = '', key = null,
                               tabId = null }, say) {
  const out = [];
  let poolId = null;
  /*  ONE FILE STILL JOINS A NAMED SEQUENCE. `items.length > 1` alone is the
      right rule for a caller with no key — a lone save is not a sequence —
      but here the key names a sequence that may already hold nine rows, and
      refusing to pool the tenth is how a batch saved three at a time ends
      with its last file loose and re-pooled by hand. */
  if (pool && (items.length > 1 || key)) {
    /*  THE POST'S OWN KEY WHEN THERE IS ONE, AND A MINTED ONE ONLY AS A
        FALLBACK. This minted a fresh key per RUN, and that is what split
        one post across two sequences: a first save of two files, a second
        save of the other eleven, and two keys for one post. `poolForKey`
        over there maps a key to a sequence and JOINS the existing one — so
        a key derived from the post id makes any number of partial saves
        land in the same sequence, which is the behaviour anybody pressing
        Save twice expects. */
    poolId = key || null;
    if (!poolId) {
      try { poolId = (await generatePoolId())?.poolId || null; } catch { poolId = null; }
    }
  }
  /*  AND ONCE A HOST HAS SAID IT, THE REST OF THE RUN BELIEVES IT. The
      per-fetch backoff handles one burst; a host that rate-limits at the
      tenth file will do it again at the eleventh, so a gap opens between
      items after the first hard 429 and widens if they keep coming. Nothing
      is waited at all until one arrives. */
  let cool = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    if (cool && i) await nap(cool);
    say({ type: 'progress', at: i, of: items.length, title: it.name || '' });
    let r;
    try {
      /*  A CEILING ON THE WHOLE ITEM, not only on its fetch. The fetch has
          its own deadline now, but this loop awaits a chain — a content
          type sniff, the bytes, a hash computed back in the tab, the
          upload — and ONE of them hanging stops all eighty-six with no
          error and no outbox entry, which is exactly what it did. A file
          that cannot finish in three minutes is a file to come back to;
          the batch goes on without it and it is queued like any other
          failure. */
      r = await Promise.race([
        handleSaveData({
        url: pageUrl,
        tags,
        ...(taglets.length && { taglets }),
        imageUrl: it.full,
        mediaType: 'image',
        /*  THE FILE'S OWN NAME, off the anchor's `?f=`. Without it every
            upload is named `pawchive.pw_<epoch>` — see `handleSaveData`,
            which falls back to exactly that. */
        ...(it.name && { filename: it.name }),
        timestamp: new Date().toISOString(),
        ...(destination && { destination }),
        /*  `it.at` IS THE FILE'S PLACE ON THE PAGE and `i` is its place in
            this run. Saving files three to thirteen on a second pass would
            otherwise seat them at 0..10 and land them on top of the two
            already at 0 and 1. The archive takes the place the caller
            names for exactly this reason — see its note on holes where the
            failures were. */
        ...(poolId && { poolId, poolIndex: Number.isInteger(it.at) ? it.at : i }),
        sender: { tab: { id: tabId } },
        }),
        new Promise((_, no) => setTimeout(
          () => no(new Error('gave up after 3 minutes — nothing came back')),
          ITEM_CEILING_MS)),
      ]);
    } catch (err) {
      r = { success: false, error: err.message };
    }
    /*  THE SAME RULE THE SWEEP USES: queue a failure, but never a 415. The
        right file in the wrong collection is answered by moving the chip,
        and putting it by would store the wrong destination with it. */
    if (!r.success && !r.belongs) {
      await outboxAdd({
        pageUrl, sourceUrl: pageUrl, imageUrl: it.full, mediaType: 'image',
        posterUrl: null, tags, title: it.name || null,
        ...(poolId && { poolId, poolIndex: Number.isInteger(it.at) ? it.at : i }),
        destination, error: r.error || 'the save did not go through',
      });
    }
    const rec = { name: it.name || null, url: it.full, ok: !!r.success,
                  error: r.success ? null : r.error,
                  queued: !r.success && !r.belongs,
                  already: !!r.archive?.already };
    if (!rec.ok && /\b(429|503)\b/.test(rec.error || '')) {
      cool = Math.min(cool ? cool * 2 : 1000, 8000);
    }
    out.push(rec);
    /*  AND SAID OUT LOUD, ONE AT A TIME. The results used to arrive only as
        a batch at the end, so a worker reaped mid-run told the panel
        nothing — every file still looked unsent and pressing Save again
        re-downloaded the ones already on the server. A file is reported the
        moment it is settled; the batch at the end is then only a
        reconciliation. */
    say({ type: 'item', result: rec });
  }
  return out;
}

async function sweepTabs({ tabs = [], pool = null, destination = null }, say) {
  const out = [];
  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    say({ type: 'progress', at: i, of: tabs.length, title: t.title });
    let r;
    try {
      r = await handleSaveData({
        url: t.sourceUrl || t.pageUrl,
        tags: t.tags || [],
        imageUrl: t.imageUrl,
        mediaType: t.mediaType || 'image',
        timestamp: new Date().toISOString(),
        ...(t.posterUrl && { hashUrl: t.posterUrl }),
        ...(destination && { destination }),
        /*  THE PLACE IS THE TAB'S POSITION IN THE SWEEP and not the archive's
            count, which is what makes a batch keep its shape however the
            uploads land — the route's own note about offsetting once. */
        ...(pool && { poolId: pool, poolIndex: i }),
        //  So the hash is computed in the tab the picture is in.
        sender: { tab: { id: t.tabId } },
      });
    } catch (err) {
      r = { success: false, error: err.message };
    }
    /*  A SWEEP IS THE CASE THE OUTBOX WAS BUILT FOR. Nobody is looking at
        the fourteenth tab when it fails — there is no panel to keep open and
        no tags on screen to protect — so the queue is the only thing between
        a failure and silently not having that picture.
        NOT A 415, THOUGH. The right file in the wrong collection is answered
        by moving the chip and pressing again; queueing it would put the same
        wrong destination by for later. */
    if (!r.success && !r.belongs) {
      await outboxAdd({
        pageUrl: t.pageUrl, sourceUrl: t.sourceUrl, imageUrl: t.imageUrl,
        mediaType: t.mediaType, posterUrl: t.posterUrl || null,
        tags: t.tags || [], title: t.title,
        ...(pool && { poolId: pool, poolIndex: i }),
        destination, error: r.error || 'the save did not go through',
      });
    }
    out.push({ tabId: t.tabId, title: t.title, ok: !!r.success,
               error: r.success ? null : r.error,
               queued: !r.success && !r.belongs,
               already: !!r.archive?.already,
               parked: r.archive?.source?.unresolved?.length || 0 });
  }
  return out;
}

browser.runtime.onConnect.addListener((port) => {
  /*  THE SWEEP HOLDS A PORT, for the reason a long download does
      does: fourteen uploads is a minute of work and Firefox idle-terminates
      the event page after about thirty seconds without API activity. */
  /*  THE SHEET HOLDS ONE TOO, and for the same reason — thirty files is
      minutes of work and the event page is reaped after about thirty
      seconds of quiet. */
  if (port.name === 'post-sheet') {
    const heartbeat = setInterval(() => {
      try { port.postMessage({ type: 'heartbeat' }); } catch {}
    }, 20000);
    const tabId = port.sender?.tab?.id ?? null;
    port.onMessage.addListener(async (msg) => {
      if (msg?.action !== 'post-sheet-save') return;
      try {
        const results = await savePostFiles({ ...msg, tabId }, (m) => {
          try { port.postMessage(m); } catch {}
        });
        try { port.postMessage({ type: 'done', results }); } catch {}
      } catch (err) {
        try { port.postMessage({ type: 'error', error: err.message }); } catch {}
      } finally {
        clearInterval(heartbeat);
        /*  AND THIS END DOES NOT HANG UP. It used to `port.disconnect()`
            here, immediately after posting the result — and a disconnect
            races the message it follows, so the panel's `onDisconnect`
            could fire first and report a run that had in fact finished.
            That is what "the last one failed" with an EMPTY OUTBOX was:
            every file was saved, nothing was queued because nothing had
            failed, and the panel was reading the hang-up rather than the
            answer. The panel closes the port once it has the result. */
      }
    });
    port.onDisconnect.addListener(() => clearInterval(heartbeat));
    return;
  }
  if (port.name === 'tab-sweep') {
    const heartbeat = setInterval(() => {
      try { port.postMessage({ type: 'heartbeat' }); } catch {}
    }, 20000);
    port.onMessage.addListener(async (msg) => {
      if (msg.action !== 'start') return;
      try {
        const results = await sweepTabs(msg, (m) => {
          try { port.postMessage(m); } catch {}
        });
        try { port.postMessage({ type: 'result', results }); } catch {}
      } catch (err) {
        try { port.postMessage({ type: 'result', error: err.message, results: [] }); } catch {}
      } finally {
        clearInterval(heartbeat);
        try { port.disconnect(); } catch {}
      }
    });
    port.onDisconnect.addListener(() => clearInterval(heartbeat));
    return;
  }
});

// Listen for messages from content script
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "save-data") {
    const dataWithSender = {
      ...message.data,
      sender: sender
    };
    handleSaveData(dataWithSender)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Required for async sendResponse
  }
  /*  THE GALLERY'S DOOR. One call for a page of thumbnails rather than one
      per thumbnail — see `flatfoxSeenMany`. A plain object rather than a Map
      because `sendMessage` serialises as JSON and a Map arrives as {}. */
  else if (message.action === "check-image-hashes") {
    flatfoxSeenMany(message.hashes, message.gap)
      .then((r) => {
        if (!r.ok) return sendResponse({ ok: false, reason: r.reason });
        /*  A HASH THE ARCHIVE REFUSED IS LEFT OUT, not sent as `false`:
            the gallery caches what it is told, and caching a malformed hash
            as "not seen" would be a verdict nobody reached. */
        const seen = {};
        for (const [hash, v] of r.seen) if (!v.error) seen[hash] = v.seen;
        sendResponse({ ok: true, seen });
      })
      .catch((error) => sendResponse({ ok: false, reason: error.message }));
    return true;
  }
  else if (message.action === "search-tags") {
    searchTags(message.query)
      .then(results => sendResponse(results))
      .catch(error => {
        console.error("Error searching tags:", error);
        sendResponse([]);
      });
    return true; // Required for async sendResponse
  }
  /*  No longer a round trip: see `generatePoolId`. The branch stays because
      the overlay's button asks for one by message, and whether that is a
      request or a local mint is not the button's business. */
  else if (message.action === "generate-pool-id") {
    generatePoolId()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  } 
  else if (message.action === "get-pool-highest-index") {
    getPoolHighestIndex(message.poolId)
      .then(index => sendResponse({ success: true, highestIndex: index }))
      .catch(error => {
        console.error("Error getting pool index:", error);
        sendResponse({ success: false, error: error.message });
      });
    return true; // Required for async sendResponse
  }
  /*  A PASS BY HAND, for the popup and for a person who does not want to
      wait fifteen minutes to find out whether this works. */
  /*  IS THIS PAGE WAITING, and the press that answers it. Two messages and
      not one: the overlay asks as it opens so the button can be there or not,
      and sends only when somebody presses it. */
  else if (message.action === "handoff-for") {
    handoffFor(message.url || (sender && sender.tab && sender.tab.url) || '')
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ waiting: false, reason: err.message }));
    return true;
  }
  else if (message.action === "handoff-send") {
    const tabId = (sender && sender.tab) ? sender.tab.id : null;
    if (!tabId || !message.id) {
      sendResponse({ ok: false, reason: 'no tab or no row' });
      return false;
    }
    handoffFromTab(tabId, message.id, message.words || null)
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "run-handoff") {
    handoffRun({ max: Number(message.max) || HANDOFF_PER_PASS })
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "twitter-resolve-video") {
    // The tab matters: the player's own traffic is recorded per tab.
    const tabId = (sender && sender.tab) ? sender.tab.id : null;
    resolveTwitterVideo(message.statusId, message.posterUrl, tabId)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  else if (message.action === "flatfox-artist") {
    flatfoxArtist(message)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ ok: false, reason: error.message }));
    return true;
  }
  else if (message.action === "flatfox-resolve") {
    flatfoxResolve(message)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ ok: false, reason: error.message }));
    return true;
  }
  /*  WHERE THE NEXT PICTURE GOES, remembered. Not a per-tab fact: somebody
      filling a gallery has two boorus open and means the same thing in both,
      and a chip that reset per overlay would be set forty times.
      THE ARCHIVE'S OWN WORDS for the two, `gallery` and `snippet`, so the
      value goes into `x-upload-kind` untranslated — a third collection over
      there is a string in a list here and nothing else. */
  /*  ONE ROW IN `artist_alias`, which is the whole feature. The archive takes
      a `name` instead of a `tag_id` and resolves it itself — slug match first,
      then a mint under the caller's own authority — so this does not have to
      know whether the name picked is a tag that exists.
      IT CAN BE REFUSED AND THAT IS REPORTED, not smoothed over: the route asks
      `tag.rule`, which is a heavier door than the resolve beside it, and a
      token scoped to uploading alone will be told so in the archive's own
      words rather than seeing a tick that does nothing. */
  else if (message.action === "flatfox-map") {
    flatfoxFetch('/api/artist-aliases', {
      method: 'POST',
      body: JSON.stringify({ site: message.site,
                             handle: String(message.handle ?? '').replace(/^@+/, ''),
                             ...(message.tagId ? { tag_id: message.tagId }
                                               : { name: message.name }) }),
    }).then((r) => {
      /*  A MAPPING CHANGES WHAT EVERY LATER RESOLVE ANSWERS, so the cached
          vocabulary is not the thing to drop — that is the site list — but a
          caller holding an answer from before this is holding a stale one.
          Nothing caches resolves today; this is the line that says so. */
      sendResponse(r.ok
        ? { ok: true, alias: r.body?.alias ?? null, minted: r.body?.minted ?? null }
        : { ok: false, kind: r.kind, reason: r.reason,
            pending: !!r.body?.pending });
    }).catch((err) => sendResponse({ ok: false, kind: 'unreachable', reason: err.message }));
    return true;
  }
  else if (message.action === "flatfox-artists") {
    searchArtists(message.query)
      .then((r) => sendResponse(r.ok ? { ok: true, tags: r.tags } : r))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "outbox-count") {
    outboxRead()
      .then((q) => sendResponse({ ok: true, n: q.length, oldest: q[0] ?? null }))
      .catch(() => sendResponse({ ok: true, n: 0, oldest: null }));
    return true;
  }
  else if (message.action === "outbox-add") {
    outboxAdd(message.entry || {})
      .then((n) => sendResponse({ ok: true, n }))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "outbox-list") {
    outboxRead()
      .then((q) => sendResponse({ ok: true, items: q }))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "outbox-retry") {
    outboxRetry(message.id)
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "outbox-reopen") {
    outboxReopen(message.id || null)
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "outbox-drop") {
    outboxDrop(message.id)
      .then((n) => sendResponse({ ok: true, n }))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "tabs-collect") {
    collectSupportedTabs()
      .then((r) => sendResponse({ ok: true, ...r }))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "tabs-reload") {
    reloadTabs(message.ids || [])
      .then(() => collectSupportedTabs())
      .then((r) => sendResponse({ ok: true, ...r }))
      .catch((err) => sendResponse({ ok: false, reason: err.message }));
    return true;
  }
  else if (message.action === "post-sheet-enabled") {
    //  `settingsReady` for the reason the destination below gives: a woken
    //  worker has not read storage yet, and answering out of the defaults
    //  would open the wrong panel once per wake.
    settingsReady.then(() => sendResponse({ on: settings.postSheet !== false }));
    return true;
  }
  else if (message.action === "flatfox-destination") {
    /*  ASYNC NOW, for the reason written at `settingsReady`: this answered
        out of `settings` the moment it was asked, and a woken worker had not
        read them yet — so the panel opened on the first collection in the
        list rather than on the one that was chosen. `return true` is what
        keeps the channel open for a reply that is a tick late. */
    settingsReady.then(() => sendResponse({
      destination: FLATFOX_KINDS.includes(settings.destination)
        ? settings.destination : FLATFOX_KINDS[0] }));
    return true;
  }
  else if (message.action === "flatfox-destination-set") {
    const want = FLATFOX_KINDS.includes(message.destination)
      ? message.destination : FLATFOX_KINDS[0];
    settings = { ...settings, destination: want };
    /*  Written through storage rather than held in memory: the background can
        be unloaded between two overlays, and a destination that forgot itself
        on a quiet afternoon would look like the chip not working. The
        `onChanged` listener below reads it back into `settings`. */
    browser.storage.local.get('settings')
      .then((r) => browser.storage.local.set({
        settings: { ...(r.settings || {}), destination: want } }))
      .catch((err) => console.error('could not remember the destination:', err));
    sendResponse({ destination: want });
    return false;
  }
  else if (message.action === "flatfox-sites") {
    flatfoxSites()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ ok: false, reason: error.message }));
    return true;
  }
  else if (message.action === "check-image-hash") {
    //  `??`, for the reason written out at the save's own call: zero is the
    //  strictest setting and `||` turned it into the default.
    //  AND AFTER THE SETTINGS, or a woken worker compares against 8 whatever
    //  the options page says — a wrong verdict rather than a visible error.
    settingsReady
      .then(() => checkForDuplicateImage(message.hash,
                                         settings.similarityThreshold ?? 8))
      .then(result => sendResponse({
        exists: result.isDuplicate,
        exactMatch: result.exactMatch,
        distance: result.distance,
        matches: result.matches,
      }))
      .catch(error => sendResponse({ exists: false, error: error.message }));
    return true;
  }
});

browser.runtime.onInstalled.addListener(async (details) => {
  console.log("Extension installed or updated:", details.reason);
  
  // Only initialize settings once at install time
  if (details.reason === 'install') {
    try {
      // Check if settings exist
      const result = await browser.storage.local.get('settings');
      
      // If no settings exist, initialize with defaults
      if (!result.settings || Object.keys(result.settings).length === 0) {
        // Import the default settings from options.js
        const defaultSettings = {
          autoDetect: true,
          notificationsEnabled: true,
          duplicateDetection: true,
          similarityThreshold: 8
        };
        
        // Save defaults to storage
        await browser.storage.local.set({ settings: defaultSettings });
        console.log("Default settings initialized:", defaultSettings);
      }
    } catch (error) {
      console.error("Error initializing settings:", error);
    }
  }
});

// Watch the video CDN so a save can fall back on what the player
// already fetched. Observing only — nothing is blocked or altered.
browser.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return;
    noteVideoFetch(details.tabId, details.url);
  },
  { urls: ['*://video.twimg.com/*'] }
);

browser.tabs.onRemoved.addListener((tabId) => {
  playerFetches.delete(tabId);
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings?.newValue) {
    settings = { ...settings, ...changes.settings.newValue };
    //  A different archive is a different vocabulary, and a stale list is
    //  the kind of wrong that looks like the feature not working.
    flatfoxVocab = null;
    flatfoxVocabAt = 0;
  }
});

// Initialize
(async function() {
  await settingsReady;
  setupContextMenu();
  
  // Warm up server connection immediately
  setTimeout(warmupServer, 500);
  
  // Warm up server periodically
  setInterval(warmupServer, 10000);

  /*  GATED BY `HANDOFF_AUTO`, WHICH IS OFF — the paragraph below describes
      the loop as it was built and as it will run again once it works. */
  /*  AND COLLECT WHAT THE ARCHIVE COULD NOT FETCH. Fifteen minutes: these
      rows are waiting on a person's attention anyway, and a browser that
      opens Twitter tabs on a tight loop is a browser asking for a timeout.
      `setInterval` and not `alarms` to match warmupServer above — if this
      ever stops firing after a long idle, that is the event page being
      suspended and `browser.alarms` is the fix. */
  if (HANDOFF_AUTO) {
    setTimeout(() => { handoffRun().catch(() => {}); }, 20000);
    setInterval(() => { handoffRun().catch(() => {}); }, HANDOFF_EVERY_MS);
  } else {
    //  Nothing is running, so nothing counts: a badge for a loop that is off
    //  is a number nobody can clear.
    handoffBadge(0);
  }
})();

/* ══ AN ARTIST'S PICTURE, OFF A PAGE THIS BROWSER CAN SEE ═══════════════════
 *
 * The archive fetches profile pictures itself by reading `og:image` off a
 * public profile, and X walls adult-flagged accounts from anyone signed out —
 * no user-agent and no address gets past that. This tab is signed in. The
 * wall is on the HTML and not on the CDN, so once the page has named the
 * picture, `pbs.twimg.com` hands the bytes to anybody.
 *
 * FOUR CALLS, THREE OF WHICH ALREADY EXISTED. The avatar is a TAG FIELD and
 * goes up the same road a file picker's would — poster route, then a
 * changeset — because "whose picture is this tag's" is a vocabulary change
 * and belongs in the log. Only the banner needed a door of its own, and it is
 * not a tag field: it decorates a card on the artist board.
 *
 * IT REFUSES TO MINT. An unmapped handle is reported, not guessed at — the
 * same rule `flatfox-resolve` follows next door, and for the same reason: one
 * typo'd handle becoming a permanent artist tag is worse than a button that
 * says "map this first".
 */
async function flatfoxBytes(path, url, filename) {
  let blob;
  try {
    /*  `credentials: 'omit'` because the CDN wants none and sending this
        browser's cookies to it would be handing X a request it can tie to the
        person browsing. The host permission is what makes the fetch possible;
        it is not a reason to bring the session along. */
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) return { ok: false, kind: 'refused',
                          reason: `that picture answered ${res.status}` };
    blob = await res.blob();
  } catch (err) {
    return { ok: false, kind: 'unreachable', reason: `could not read it: ${err.message}` };
  }
  if (!blob?.size) return { ok: false, kind: 'refused', reason: 'that picture was empty' };
  return flatfoxFetch(path, {
    method: 'POST',
    headers: { 'content-type': blob.type || 'application/octet-stream',
               'x-upload-name': encodeURIComponent(filename) },
    body: blob,
  });
}

async function flatfoxArtist({ site, handle, avatar, banner }) {
  const who = String(handle ?? '').replace(/^@+/, '');
  if (!who) return { ok: false, kind: 'refused', reason: 'no handle on that page' };
  if (!avatar) {
    return { ok: false, kind: 'refused',
             reason: 'no profile picture on that page — scroll to the top and try again' };
  }

  //  1. WHO IS THIS. The resolve route the overlay already uses.
  const got = await flatfoxFetch('/api/tags/resolve', {
    method: 'POST',
    body: JSON.stringify({ site: site || 'twitter', handles: [who] }),
  });
  if (!got.ok) return got;
  const answer = got.body?.handles?.[0];
  const tag = answer?.tag;
  if (!tag) {
    /*  REPORTED AND NOT MINTED. `refused` carries the archive's own word for
        why when there is one — a handle ruled on before should not come back
        as though nobody had looked at it. */
    return { ok: false, kind: 'unmapped', handle: who, refused: answer?.refused ?? null,
             reason: answer?.refused
               ? `@${who} is mapped to something the archive will not use (${answer.refused})`
               : `@${who} is not mapped to an artist yet — map it first` };
  }

  //  2. THE AVATAR, up the hand-upload road.
  const put = await flatfoxBytes(`/api/tags/${encodeURIComponent(tag.id)}/poster`,
                                 avatar, `${who}.jpg`);
  if (!put.ok) return put;

  //  3. AND FILED AS A CHANGE, because `thumb_path` is a tag field.
  const filed = await flatfoxFetch('/api/changesets', {
    method: 'POST',
    body: JSON.stringify({
      reason: `picture for ${tag.name} from @${who}`,
      changes: [{ target_type: 'tag', target_id: tag.id, op: 'update',
                  field: 'thumb_path', value: put.body?.path }],
    }),
  });
  if (!filed.ok) return filed;

  /*  4. THE BANNER, WHICH IS THE OPTIONAL HALF — plenty of accounts have
      none, and an artist not on the board has nowhere to put one. Neither is
      a failure of the press: the picture already landed. */
  let backdrop = false, bannerWhy = null;
  if (banner) {
    const bn = await flatfoxBytes(`/api/artists/${encodeURIComponent(tag.id)}/banner`,
                                  banner, `${who}-banner.jpg`);
    backdrop = !!bn.ok;
    if (!bn.ok) bannerWhy = bn.reason;
  }
  return { ok: true, tag, handle: who, banner: backdrop, bannerWhy,
           queued: filed.body?.status !== 'applied' };
}
