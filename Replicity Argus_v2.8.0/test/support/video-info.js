'use strict';
// Reads codec, size, pixel format and duration of a video: with ffprobe when it is installed, else from what
// `ffmpeg -i` prints (the app bundles ffmpeg only).
const { spawnSync } = require('child_process');
const path = require('path');

function videoInfo(file, ffmpeg) {
  const besides = path.isAbsolute(ffmpeg) ? ffmpeg.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1') : 'ffprobe';
  for (const bin of [besides, 'ffprobe']) {
    const r = spawnSync(bin, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,pix_fmt:format=duration', '-of', 'json', file], { encoding: 'utf8' });
    if (r.status !== 0) continue;
    const j = JSON.parse(r.stdout), s = j.streams[0];
    return { codec: s.codec_name, width: s.width, height: s.height, pixFmt: s.pix_fmt, duration: +j.format.duration };
  }
  const out = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '';
  const line = (/Stream #.*Video: .*/.exec(out) || [''])[0];
  const codec = /Video: (\w+)/.exec(line), pix = /\b(yuvj?\d{3}p\w*)/.exec(line), size = /, (\d{2,5})x(\d{2,5})/.exec(line);
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(out);
  if (!codec || !size || !d) throw new Error('not a readable video: ' + out.slice(-300));
  return { codec: codec[1], width: +size[1], height: +size[2], pixFmt: pix ? pix[1] : null, duration: +d[1] * 3600 + +d[2] * 60 + +d[3] };
}
module.exports = { videoInfo };
