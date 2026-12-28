'use strict';
// Test driver: replays a JSON list of steps against the window with real input events and saves
// screenshots. Used with --drive=<steps.json>; output goes next to the steps file (shots/).
//   { "wait": 800 }                       pause
//   { "shot": "01-network" }              save shots/01-network.png
//   { "click": [x, y] } / { "dbl": [x, y] }  mouse click / double-click at CSS pixels
//   { "clickSel": "#id" }                 click the centre of the first element matching a selector
//   { "move": [x, y] }                    move the mouse
//   { "wheel": [x, y, dy] }               mouse wheel
//   { "drag": [x1, y1, x2, y2] }          press, move in steps, release (draw a rectangle, pan)
//   { "dragSel": ["#sel", dx, dy] }       drag the centre of an element by an offset (map handles)
//   { "clickAt": "js -> {x,y}" } / { "dragAt": ["js -> {x,y}", "js -> {x,y}"] }  points computed in the page
//   { "resize": [w, h] }                  set the window content size
//   { "rightClick": [x, y] } / { "rightClickSel": "#sel" }  context-menu click
//   { "key": "ArrowRight" }               key press (Space, Enter, Escape, F1, Home, End, letters…)
//   { "type": "show 1 pm" }               type text into the focused element
//   { "eval": "js expression" }           run JS in the page and log the result
//   { "waitFor": "js expression", "timeout": 20000 }  wait until the expression is truthy
//   { "log": "text" }                     write a line to the log
//   { "quit": true }                      exit the app
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const SPECIAL = { Space: ' ', Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace', F1: 'F1', Home: 'Home', End: 'End', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PageUp: 'PageUp', PageDown: 'PageDown', Delete: 'Delete' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function run(win, file) {
  const steps = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const out = path.join(path.dirname(file), 'shots');
  fs.mkdirSync(out, { recursive: true });
  const logFile = path.join(out, 'driver.log');
  fs.writeFileSync(logFile, '');
  const log = s => fs.appendFileSync(logFile, `[${new Date().toISOString().slice(11, 19)}] ${s}\n`);
  const wc = win.webContents;
  wc.on('console-message', (...a) => {
    const e = a[0] && typeof a[0] === 'object' && 'message' in a[0] ? a[0] : { level: a[1], message: a[2], lineNumber: a[3], sourceId: a[4] };
    log(`console[${e.level}] ${e.message}${e.sourceId ? ` (${String(e.sourceId).split('/').pop()}:${e.lineNumber})` : ''}`);
  });
  wc.on('render-process-gone', (_e, d) => log('RENDERER GONE ' + JSON.stringify(d)));
  if (wc.isLoading()) await new Promise(r => wc.once('did-finish-load', r));
  // The modules are loaded after the page itself (core/ui/loader.js).
  for (let i = 0; i < 150 && !(await wc.executeJavaScript('!!(window.A && A.ready)').catch(() => false)); i++) await sleep(100);
  await sleep(700);
  const ev = o => wc.sendInputEvent(o);
  const click = async (x, y, count = 1) => {
    ev({ type: 'mouseMove', x, y });
    await sleep(40);
    for (let c = 1; c <= count; c++) {
      ev({ type: 'mouseDown', x, y, button: 'left', clickCount: c });
      await sleep(30);
      ev({ type: 'mouseUp', x, y, button: 'left', clickCount: c });
      await sleep(60);
    }
  };
  const drag = async (x1, y1, x2, y2, steps = 12) => {
    ev({ type: 'mouseMove', x: x1, y: y1 });
    await sleep(40);
    ev({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 });
    await sleep(40);
    for (let i = 1; i <= steps; i++) {
      ev({ type: 'mouseMove', x: Math.round(x1 + (x2 - x1) * i / steps), y: Math.round(y1 + (y2 - y1) * i / steps), button: 'left', modifiers: ['leftButtonDown'] });
      await sleep(25);
    }
    ev({ type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 });
    await sleep(80);
  };
  const centre = async sel => wc.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
  const rightClick = async (x, y) => {
    ev({ type: 'mouseMove', x, y }); await sleep(30);
    ev({ type: 'mouseDown', x, y, button: 'right', clickCount: 1 }); await sleep(30);
    ev({ type: 'mouseUp', x, y, button: 'right', clickCount: 1 }); await sleep(60);
  };
  const key = async k => {
    const code = k === 'Enter' ? 'Return' : SPECIAL[k] || k;
    ev({ type: 'keyDown', keyCode: code });
    if (k.length === 1 || k === 'Space') ev({ type: 'char', keyCode: k === 'Space' ? ' ' : k });
    if (k === 'Enter') ev({ type: 'char', keyCode: '\r' });
    await sleep(20);
    ev({ type: 'keyUp', keyCode: code });
    await sleep(60);
  };
  for (const [i, s] of steps.entries()) {
    try {
      if (s.wait) await sleep(s.wait);
      else if (s.shot) {
        await sleep(s.settle || 250);
        // A test window outside the screen can still hold the frame before the last change: two new frames first.
        await Promise.race([wc.executeJavaScript('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))'), sleep(1500)]);
        const img = await wc.capturePage();
        fs.writeFileSync(path.join(out, s.shot.replace(/\.png$/, '') + '.png'), img.toPNG());
        log(`shot ${s.shot} ${img.getSize().width}x${img.getSize().height}`);
      } else if (s.click) await click(s.click[0], s.click[1]);
      else if (s.dbl) await click(s.dbl[0], s.dbl[1], 2);
      else if (s.clickSel) {
        const r = await wc.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(s.clickSel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
        if (!r) log(`step ${i}: no element for ${s.clickSel}`);
        else { await click(r.x, r.y); log(`clicked ${s.clickSel} at ${r.x},${r.y}`); }
      } else if (s.clickAt) { const p = await wc.executeJavaScript(s.clickAt); await click(p.x, p.y); }
      else if (s.dragAt) { const a = await wc.executeJavaScript(s.dragAt[0]), b = await wc.executeJavaScript(s.dragAt[1]); await drag(a.x, a.y, b.x, b.y); }
      else if (s.drag) await drag(...s.drag);
      else if (s.dragSel) {
        const c = await centre(s.dragSel[0]);
        if (!c) log(`step ${i}: no element for ${s.dragSel[0]}`); else { await drag(c.x, c.y, c.x + s.dragSel[1], c.y + s.dragSel[2]); log(`dragged ${s.dragSel[0]} by ${s.dragSel[1]},${s.dragSel[2]}`); }
      } else if (s.rightClick) await rightClick(s.rightClick[0], s.rightClick[1]);
      else if (s.rightClickSel) { const c = await centre(s.rightClickSel); if (c) await rightClick(c.x, c.y); else log(`step ${i}: no element for ${s.rightClickSel}`); }
      else if (s.move) ev({ type: 'mouseMove', x: s.move[0], y: s.move[1] });
      else if (s.resize) { win.unmaximize(); win.setContentSize(s.resize[0], s.resize[1]); await sleep(400); log(`resized to ${win.getContentSize().join('x')}`); }
      else if (s.wheel) ev({ type: 'mouseWheel', x: s.wheel[0], y: s.wheel[1], deltaX: 0, deltaY: s.wheel[2], canScroll: true });
      else if (s.key) await key(s.key);
      else if (s.type) { for (const ch of s.type) { ev({ type: 'char', keyCode: ch }); await sleep(15); } }
      else if (s.eval) { const r = await wc.executeJavaScript(s.eval); log(`eval ${s.eval.slice(0, 80)} => ${JSON.stringify(r)}`.slice(0, 4000)); }
      else if (s.waitFor) {
        const t0 = Date.now(); let ok = false;
        while (Date.now() - t0 < (s.timeout || 20000)) { ok = await wc.executeJavaScript(`!!(${s.waitFor})`).catch(() => false); if (ok) break; await sleep(200); }
        log(`waitFor ${s.waitFor.slice(0, 80)} => ${ok} after ${Date.now() - t0} ms`);
      } else if (s.log) log(s.log);
      else if (s.quit) { log('quit'); await sleep(200); app.exit(0); return; }
    } catch (e) { log(`step ${i} ${JSON.stringify(s).slice(0, 120)} FAILED: ${e.message}`); }
  }
  log('done');
}

module.exports = { run };
