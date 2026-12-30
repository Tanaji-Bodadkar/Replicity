'use strict';
// Settings: the ffmpeg program for videos.
(function () {
  const { el, clear, icon } = A;
  A.settings.section({
    place: 40, icon: 'video', title: 'Video export (MP4)',
    build({ st, info }) {
      let ffPath = st.ffmpegPath || '';
      const ffStatus = el('div.ff-status');
      const showFf = s2 => {
        clear(ffStatus);
        const ff = s2.ffmpeg || {};
        if (ff.ok) ffStatus.append(el('div.notice.ok', icon('check', 's16'), el('div', el('b', `ffmpeg ${ff.version || ''}`), ` · ${ff.encoder} encoder · ${ff.source}`, el('div.faint.selectable', ff.path))));
        else ffStatus.append(el('div.notice', icon('warn', 's16'), el('div', el('b', 'Video export unavailable: ffmpeg not found. '), info.platform === 'linux' ? 'Install it with: sudo apt install ffmpeg (Ubuntu/Debian) or your distribution\'s package, or choose an ffmpeg program.' : 'Choose an ffmpeg.exe program, or reinstall Argus with the bundled encoder.')));
      };
      showFf(st);
      const ffBtns = el('div.row', { style: { gap: '8px' } },
        el('button.btn.sm', { onclick: async () => { const f = await argus.pickFile({ title: 'Choose the ffmpeg program', filters: info.platform === 'win32' ? [{ name: 'ffmpeg', extensions: ['exe'] }] : undefined }); if (f) { ffPath = f; showFf(await argus.setSettings({ ffmpegPath: f })); } } }, icon('folder', 's14'), 'Choose ffmpeg…'),
        el('button.btn.sm.ghost', { onclick: async () => { ffPath = ''; showFf(await argus.setSettings({ ffmpegPath: '' })); } }, 'Find automatically'));
      return { nodes: [ffStatus, ffBtns], patch: () => ({ ffmpegPath: ffPath }) };
    },
  });
})();
