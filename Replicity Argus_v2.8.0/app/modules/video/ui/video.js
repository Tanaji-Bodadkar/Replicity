'use strict';
/* MP4 time-lapse: the dialog, and drawing each picture of the film on a canvas (modules/video/main.js runs ffmpeg). */
(function () {
  const { el, $, icon, fmt, toast, modal } = A;
  const S = A.S;
  // The film: 1920 × 1080, the map between header and footer. The map is drawn as for a window of MW × MH CSS pixels and seen
  // K times as large, so that its names can be read in a film.
  const W = 1920, H = 1080, TOP = 84, BOTTOM = 56, K = 1.25, MW = W / K, MH = (H - TOP - BOTTOM) / K;

  A.exportVideo = async function (preset = {}) {
    if (!S.project || !S.frames.length) return toast('No snapshots to export', 'err');
    let vi = null;
    try { vi = await argus.video.info(); } catch { vi = { ok: false }; }
    if (!vi.ok) return toast(S.info.platform === 'linux' ? 'Video export needs ffmpeg. Install it (sudo apt install ffmpeg) or choose an ffmpeg program in Settings.' : 'Video encoder (ffmpeg) not found. Choose an ffmpeg program in Settings.', 'err', { actions: [{ label: 'Settings', onClick: () => A.openSettings() }] });
    const mode = el('select.input', [['traffic', 'Traffic view'], ['marked', 'Congested roads marked']].map(([k, l]) => el('option', { value: k, selected: S.mode === k }, l)));
    const fps = el('select.input', [2, 4, 6, 8, 12].map(v => el('option', { value: v, selected: v === 4 }, v + ' snapshots / second')));
    // As on Network: the marks belong to the marked view. A choice of the user stays.
    const rings = el('input', { type: 'checkbox', checked: mode.value === 'marked', onchange: () => { chosen = true; } });
    let chosen = false;
    mode.addEventListener('change', () => { if (!chosen) rings.checked = mode.value === 'marked'; });
    const valid = l => l.filter(f => !f.excluded), daysSel = el('select.input', el('option', { value: 'day' }, `Selected day (${fmt.dShort(S.day)}, ${fmt.count(valid(S.dayFrames).length, 'snapshot')})`), S.days.length > 1 ? el('option', { value: 'all' }, `All days (${fmt.count(valid(S.frames).length, 'snapshot')})`) : null,
      preset.frames ? el('option', { value: 'filter', selected: true }, `Export filter (${fmt.count(preset.frames.length, 'snapshot')})`) : null);
    const prog = el('div.progress', el('i'));
    const ptxt = el('div.faint', { style: { fontSize: '12px' } }, `Encoder: ${vi.encoder} (${vi.source} ffmpeg ${vi.version || ''})`);
    let cancel = false, token = null;
    const m = modal({
      title: 'Export time-lapse video', body: el('div', { style: { padding: '16px 18px', width: '520px', display: 'flex', flexDirection: 'column', gap: '12px' } },
        el('div.grid2', el('div.field', el('label', 'Snapshots'), daysSel), el('div.field', el('label', 'Speed'), fps)),
        el('div.field', el('label', 'Map'), mode), el('label.chk', rings, el('span', 'Ring congested spots')), prog, ptxt),
      footer: [el('button.btn', { onclick: () => { cancel = true; if (!token) m.close(); } }, 'Cancel'), el('button#vidGo.btn.primary', { onclick: go }, icon('video', 's16'), 'Export MP4')],
    });
    async function go() {
      $('#vidGo').disabled = true;
      const frames = valid(daysSel.value === 'all' ? S.frames : daysSel.value === 'filter' ? preset.frames : S.dayFrames);
      if (!frames.length) { toast('Every snapshot of this choice is marked invalid.', 'err'); $('#vidGo').disabled = false; return; }
      let r;
      try { r = await argus.video.begin({ fps: +fps.value, name: `${S.project.name} ${daysSel.value === 'all' ? 'all days' : daysSel.value === 'filter' ? 'selection' : S.day} timelapse.mp4` }); } catch (e) { toast(e.message, 'err'); $('#vidGo').disabled = false; return; }
      if (!r) { $('#vidGo').disabled = false; return; }
      token = r.token;
      // One view for the whole film: when some of its snapshots have the tiles of the map service, all are shown at that size.
      const tiled = frames.some(f => f.view);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      const logo = await A.loadImage('assets/wordmark-white.png');
      try { await document.fonts.load('600 30px Inter'); } catch { /* fallback font */ }
      try {
        for (let i = 0; i < frames.length; i++) {
          if (cancel) break;
          const f = frames[i];
          const fr = await A.getFrame(f.date, f.hhmm);
          const v = A.mapView(fr, MW, MH, tiled ? S.project.bbox : null);
          const pic = await Promise.resolve(A.mapPicture(fr, mode.value, v, MW, MH, K)).catch(() => null), im = pic ? null : await A.imageFor(f.date, f.hhmm, mode.value);
          drawVideoFrame(ctx, { fr, v, pic, im, tiled }, logo, rings.checked, mode.value);
          const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
          await argus.video.frame(token, new Uint8Array(await blob.arrayBuffer()));
          prog.firstChild.style.width = (100 * (i + 1) / frames.length) + '%';
          ptxt.textContent = `Frame ${i + 1} of ${frames.length} · ${fmt.dShort(f.date)} ${fmt.hhmm(f.hhmm)}`;
        }
        ptxt.textContent = 'Finishing the video…';
        const file = await argus.video.end(token, cancel);
        m.close();
        if (file) toast('Video saved: ' + file, 'ok', { actions: [{ label: 'Open', onClick: () => argus.openPath(file) }, { label: 'Show in folder', onClick: () => argus.showItem(file) }] });
      } catch (e) { toast(e.message, 'err'); try { await argus.video.end(token, true); } catch { /* already closed */ } m.close(); }
    }
  };
  // shot: the snapshot fr in the view v, as the map drawn for it (pic) or as the analysed picture (im).
  function drawVideoFrame(ctx, { fr, v, pic, im, tiled }, logo, rings, mode) {
    ctx.fillStyle = '#12263A'; ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, TOP, W, H - TOP - BOTTOM); ctx.clip();
    ctx.setTransform(K, 0, 0, K, 0, TOP); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (tiled) { ctx.fillStyle = '#E9EDF2'; ctx.fillRect(0, 0, MW, MH); }
    if (pic) ctx.drawImage(pic, 0, 0, MW, MH); else ctx.drawImage(im, v.tx, v.ty, fr.width * v.s, fr.height * v.s);
    A.drawAoi(ctx, fr, v.s, v.tx, v.ty, { dim: tiled && mode !== 'marked' ? 0 : 0.35, size: tiled ? { w: MW, h: MH } : null });
    if (rings) A.drawRings(ctx, fr.spots, v.s, v.tx, v.ty, null, false);
    if (fr.provider === 'google') {
      ctx.font = '500 11px Inter, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      const t = 'Map data © Google', w = ctx.measureText(t).width + 12;
      ctx.fillStyle = 'rgba(255, 255, 255, .85)'; ctx.fillRect(MW - w, MH - 18, w, 18); ctx.fillStyle = '#3C4043'; ctx.fillText(t, MW - 6, MH - 9);
    }
    ctx.restore();
    // header
    const lh = 26, lw = logo.naturalWidth * lh / logo.naturalHeight;
    ctx.drawImage(logo, 28, 29, lw, lh);
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(28 + lw + 18, 26, 1, 32);
    ctx.fillStyle = '#fff'; ctx.font = '700 22px Inter, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText('ARGUS', 28 + lw + 36, 43);
    ctx.font = '500 18px Inter, sans-serif'; ctx.fillStyle = '#C9D5E2';
    ctx.fillText(`${S.project.name} · ${mode === 'marked' ? 'congested roads' : 'live traffic'}${fr.simulated ? ' · SIMULATED' : ''}`, 28 + lw + 136, 43);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.font = '600 30px Inter, sans-serif';
    ctx.fillText(fmt.ampm(fr.hhmm), W - 28, 36);
    ctx.font = '500 16px Inter, sans-serif'; ctx.fillStyle = '#C9D5E2';
    ctx.fillText(fmt.dateLong(fr.date), W - 28, 64);
    // footer KPIs + legend
    ctx.textAlign = 'left'; ctx.font = '500 17px Inter, sans-serif'; ctx.fillStyle = '#fff';
    const km = fr.linkSummary ? `${fmt.km(fr.linkSummary.congKm)} km congested · ` : '';
    ctx.fillText(A.blankFrame(fr) ? 'No traffic data in this snapshot' : `${km}${fr.spots.length} congested spots · congestion index ${fr.stats.ci.toFixed(2)} / 3`, 28, H - 28);
    let x = W - 28; ctx.textAlign = 'right'; ctx.font = '500 15px Inter, sans-serif';
    for (const [t, c] of mode === 'marked' ? [['Severe', '#80161B'], ['Heavy', '#E53935'], ['Slow', '#FFB000']] : [['Severe', '#A92727'], ['Heavy', '#F24E42'], ['Slow', '#FFCF43'], ['Free', '#16E098']]) {
      ctx.fillStyle = '#C9D5E2'; ctx.fillText(t, x, H - 28); x -= ctx.measureText(t).width + 10;
      ctx.fillStyle = c; ctx.fillRect(x - 22, H - 31, 22, 6); x -= 40;
    }
  }
})();
