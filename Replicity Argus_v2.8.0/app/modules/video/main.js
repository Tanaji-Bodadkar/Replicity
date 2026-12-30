'use strict';
// MP4 time-lapse: the window draws the pictures, ffmpeg makes the film.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const platform = require('../../core/lib/platform');

function register(ctx) {
  const { handle, logger } = ctx, videos = new Map();
  let found = null;
  function ffmpeg(refresh) { if (!found || refresh) found = platform.findFfmpeg(ctx.settings().ffmpegPath); return found; }
  const known = ff => (ff.ok ? { ok: true, path: ff.path, source: ff.source, version: ff.version, encoder: ff.encoder } : { ok: false, error: ff.error, tried: (ff.tried || []).slice(0, 4) });
  ctx.setting('ffmpegPath', { fallback: () => '', clean: x => x || '', apply: () => ffmpeg(true) });
  ctx.on('info', () => { const ff = ffmpeg(); return { video: known(ff), ffmpeg: !!ff.ok, encoder: ff.ok ? ff.encoder : null }; });

  handle('video:info', () => { const ff = ffmpeg(true); return ff.ok ? { ok: true, encoder: ff.encoder, path: ff.path, source: ff.source, version: ff.version } : { ok: false, error: ff.error, tried: ff.tried }; });
  handle('video:begin', async opts => {
    const ff = ffmpeg();
    if (!ff.ok) throw new Error(platform.isLinux ? 'Video export needs ffmpeg. Install it (for example: sudo apt install ffmpeg) or choose an ffmpeg program in Settings.' : 'Video encoder (ffmpeg) not found. Choose an ffmpeg program in Settings.');
    const name = opts.name || 'Argus timelapse.mp4';
    const target = await ctx.saveTarget(path.join(platform.videosDir(), name), [{ name: 'MP4 video', extensions: ['mp4'] }]);
    if (!target) return null;
    const fps = Math.max(1, Math.min(30, +opts.fps || 4));
    const mem = ctx.memory();
    const args = ['-hide_banner', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      ...platform.encoderArgs(ff.encoder, { lowPower: mem.low || mem.cpus <= 4 }), '-movflags', '+faststart', '-r', String(Math.max(fps, 24)), target];
    const proc = spawn(ff.path, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '', spawnError = null;
    proc.on('error', e => { spawnError = e; });
    proc.stdin.on('error', e => { spawnError = spawnError || e; }); // EPIPE when ffmpeg exits early: reported at the end
    proc.stderr.on('data', d => { err = (err + d.toString()).slice(-4000); });
    const token = 'v' + Date.now();
    const done = new Promise(res => proc.on('close', code => res({ code, err })));
    videos.set(token, { proc, done, file: target, getError: () => spawnError });
    logger.info(`Video export started with ${ff.encoder} (${ff.source}) → ${target}`);
    return { token, file: target, encoder: ff.encoder };
  });
  handle('video:frame', async (token, buf) => {
    const v = videos.get(token);
    if (!v) throw new Error('no video in progress');
    if (v.getError()) throw new Error('The video encoder stopped: ' + v.getError().message);
    const b = Buffer.from(buf);
    if (!v.proc.stdin.write(b)) await new Promise(res => { v.proc.stdin.once('drain', res); v.proc.once('close', res); });
    return true;
  });
  handle('video:end', async (token, cancel) => {
    const v = videos.get(token);
    if (!v) return null;
    if (cancel) v.proc.kill(); else v.proc.stdin.end();
    const r = await v.done;
    videos.delete(token);
    if (cancel) { try { fs.unlinkSync(v.file); } catch { /* ignore */ } return null; }
    if (r.code !== 0 || v.getError()) {
      logger.error(`Video encoder failed (code ${r.code}): ${r.err.split('\n').slice(-6).join(' | ')}`);
      throw new Error('Encoder failed: ' + (v.getError() ? v.getError().message : r.err.split('\n').filter(Boolean).slice(-2).join(' ')));
    }
    return v.file;
  });
}
module.exports = { register };
