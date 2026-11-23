// 엔트리루트를 켠 참가자가 플러그인 블록을 쓰고 저장하면, 엔트리는 저장한 작품 주소로 페이지를 새로 열고 합작은 같은 방에 다시 들어간다.
// 그 뒤에도 꾸러미의 플러그인 블록을 끌어 놓을 수 있는지 본다.
// 로그인 저장은 시험에서 할 수 없어서, 엔트리루트 저장 변환을 거친 작품을 직접 만들고, 공개 작품 주소로 옮긴 뒤 그 작품을 불러와
// 저장한 작품이 열린 것과 같은 모양을 만든다.
//   node tests/e2e/entryroot-save-rejoin.js --entryroot <엔트리루트 확장 폴더> [--ext 합작 확장 폴더] [--both]
//   --both: 방장도 엔트리루트를 켬
const fs = require('fs'), path = require('path');
const { launch, openEntry, closeGuide, sleep } = require('./chrome');
const { checker, converged, openRoom, dropPluginBlock } = require('./room');

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i < 0 ? def : process.argv[i + 1]; };
const ext = path.resolve(arg('ext', path.resolve(__dirname, '..', '..')));
const er = arg('entryroot', process.env.ENTRYROOT_EXT || null);
const both = process.argv.includes('--both');
// --with <폴더;폴더>: 사용자 크롬처럼 다른 확장도 같이 켬
const extra = (arg('with', '') || '').split(';').filter(Boolean).map(p => path.resolve(p));
if (!er || !fs.existsSync(path.join(er, 'manifest.json'))) { console.log('엔트리루트 확장 폴더가 없어 이 시험을 못 돌림(--entryroot 또는 ENTRYROOT_EXT)'); process.exit(2); }
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const out = path.join(__dirname, 'out', 'entryroot-save-rejoin-' + stamp);
fs.mkdirSync(out, { recursive: true });
const { results, check } = checker();
const J = JSON.stringify;
const ready = '!!(window.Entry && Entry.playground && Entry.getMainWS && Entry.getMainWS() && window.__entryHapjak && Entry.container.getAllObjects().length)';
const liveHasFlow = `JSON.stringify(Entry.playground.object.script.toJSON()).includes('entryroot_flow_')`;
const blockCount = `Entry.playground.object.script.getBlockList().length`;
const compilerFacts = `(() => { const c = window[Symbol.for('entryroot.artifact-compiler/1')]; try { return c && c.facts ? { holdingVerbatim: c.facts().holdingVerbatim, installed: c.facts().installed } : null; } catch (e) { return String(e); } })()`;
// 꾸러미의 플러그인 블록이 가리키는 함수가 지금 작품에 있는가
const paletteRefs = `(() => { const m = Entry.getMainWS().getBlockMenu(); const r = {}; for (const el of document.querySelectorAll('[id^="entryCategoryerplugin_"]')) { const c = el.id.slice('entryCategory'.length); let ts = []; try { ts = m.code.getThreadsByCategory(c); } catch {} r[el.textContent.trim().slice(0, 10)] = ts.slice(0, 40).map(t => { const b = t.getFirstBlock(); const f = /^func_(.+)$/.exec(b && b.type || ''); return { type: b && b.type, def: !!(b && Entry.block[b.type]), fn: f ? !!Entry.variableContainer.functions_[f[1]] : null }; }); } return r; })()`;
// 엔트리루트 앱의 저장 표시를 켠 채 내보내면 저장 버튼을 눌렀을 때와 같은 변환을 거친다
const appOf = `const input = [...document.querySelectorAll('input[type="file"][accept=".ent"]')].find(i => Object.keys(i).some(k => k.startsWith('__reactFiber$')));
  const key = input && Object.keys(input).find(k => k.startsWith('__reactFiber$'));
  let app = null;
  for (let f = key ? input[key] : null, d = 0; f && d < 200; f = f.return, d++) { const v = f.dependencies && f.dependencies.firstContext && f.dependencies.firstContext.memoizedValue; if (v && typeof v.reloadEntry === 'function' && typeof v.saveProject === 'function') { app = v; break; } }`;
const savedArtifact = `(() => {
  ${appOf}
  const had = app ? app.isSaving : undefined;
  if (app) app.isSaving = true;
  try { return JSON.stringify(Entry.exportProject()); } finally { if (app) app.isSaving = had; }
})()`;

async function usePlugin(A, category, x, y) {
  const n0 = await A.evalJs('Object.keys(Entry.variableContainer.functions_).length');
  for (let i = 0; i < 3; i++) {
    await closeGuide(A);
    await dropPluginBlock(A, category, x, y);
    const done = await A.waitFor(`Object.keys(Entry.variableContainer.functions_).length > ${n0}`, 12000, category + ' 첫 사용').then(() => true, () => false);
    if (done) return;
  }
  throw Error('플러그인 블록을 놓지 못함: ' + category);
}
// 꾸러미에서 끌어 놓아 지금 오브젝트에 블록이 늘어나는가(안내창이 끌기를 가로채면 다시)
async function dropLands(G, y) {
  for (let i = 0; i < 2; i++) {
    await closeGuide(G);
    const n0 = await G.evalJs(blockCount);
    const type = await dropPluginBlock(G, '물리', 900, y).catch(e => 'ERR ' + e.message.slice(0, 120));
    const ok = await G.waitFor(`${blockCount} > ${n0}`, 8000, '블록 놓임').then(() => true, () => false);
    if (ok) return { ok, type };
    if (i === 1) return { ok, type };
  }
}

(async () => {
  let A, B;
  try {
    [A, B] = await Promise.all([launch({ ext: both ? [ext, er, ...extra] : ext, name: both ? 'A(방장·엔트리루트)' : 'A(방장·합작만)' }), launch({ ext: [ext, er, ...extra], name: 'B(참가자·엔트리루트)' })]);
    // 저장한 작품 주소 대신 옮겨 갈 공개 작품 주소
    await B.send('Page.navigate', { url: 'https://playentry.org/project/list/popular' });
    const ids = await B.waitFor(`(() => { const s = [...document.querySelectorAll('a[href*="/project/"]')].map(a => (a.getAttribute('href').match(/\\/project\\/([0-9a-f]{24})/) || [])[1]).filter(Boolean); return s.length ? [...new Set(s)] : null; })()`, 30000, '공개 작품 목록');
    const pid = ids[0];
    await Promise.all([openEntry(A), openEntry(B)]);
    const flowReady = await B.waitFor(liveHasFlow, 60000, '엔트리루트 전용 블록').then(() => true, () => false);
    check('엔트리루트가 켜짐(시험 조건)', flowReady);
    if (!flowReady) return;
    await openRoom(A, B);
    await usePlugin(B, '물리', 900, 240);
    await converged(A, B, '플러그인 첫 사용 뒤 같은 작품', check, 60000);
    const before = await dropLands(B, 360);
    check('저장 전: 꾸러미의 플러그인 블록을 끌어 놓을 수 있음(대조)', before.ok, J(before));
    await converged(A, B, '저장 전 같은 작품', check, 60000);

    // 진짜 저장은 몇 초 걸리고 그동안 엔트리 앱의 저장 표시가 켜져 있다 — 그사이 합작이 읽은 조각이 방에 저장 모양으로 섞이지 않아야 한다
    const appFound = await B.evalJs(`(() => { ${appOf}; if (!app) return false; window.__erApp = app; window.__hadSaving = app.isSaving; app.isSaving = true; return true; })()`);
    check('엔트리 앱의 저장 표시를 찾음(시험 조건)', appFound);
    await sleep(9000);
    await B.evalJs(`(() => { if (window.__erApp) window.__erApp.isSaving = window.__hadSaving; return true; })()`);
    await sleep(2000);
    const leaked = await A.evalJs(`Object.keys(__entryHapjak.serverUnits()).filter(k => /erinfo|^func:ere|^func:eri/.test(k))`);
    check('저장하는 동안 읽은 조각이 방에 저장 모양으로 섞이지 않음', leaked.length === 0, J(leaked));
    await converged(A, B, '저장하는 동안 뒤 같은 작품', check, 60000);

    const saved = await B.evalJs(savedArtifact);
    const savedForm = /"id":"erinfo"/.test(saved);
    console.log(`  저장 모양 작품 ${Math.round(saved.length / 1024)}KB · 저장 표시 변수 ${savedForm ? '있음' : '없음'}`);
    check('저장 변환을 거친 작품을 만듦(시험 조건)', savedForm);
    fs.writeFileSync(path.join(out, 'saved.json'), saved);

    // 새 페이지가 서버에서 받는 작품 내용을 저장 모양 작품으로 바꿔 끼운다 — 저장한 작품 주소가 열린 것과 같다
    let swapped = 0;
    B.on('Fetch.requestPaused', async p => {
      try {
        if (!/graphql\/SELECT_PROJECT/.test(p.request.url) || p.responseStatusCode == null) { await B.send('Fetch.continueRequest', { requestId: p.requestId }); return; }
        const r = (await B.send('Fetch.getResponseBody', { requestId: p.requestId })).result;
        const j = JSON.parse(r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body);
        if (!j || !j.data || !j.data.project) { await B.send('Fetch.continueRequest', { requestId: p.requestId }); return; }
        Object.assign(j.data.project, JSON.parse(saved));
        swapped++;
        const headers = (p.responseHeaders || []).filter(h => !/^(content-length|content-encoding)$/i.test(h.name));
        await B.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: p.responseStatusCode, responseHeaders: headers, body: Buffer.from(JSON.stringify(j)).toString('base64') });
      } catch (e) { console.log('  바꿔 끼우기 실패', e.message); try { await B.send('Fetch.continueRequest', { requestId: p.requestId }); } catch { /* 이미 끝남 */ } }
    });
    await B.send('Fetch.enable', { patterns: [{ urlPattern: '*graphql/SELECT_PROJECT*', requestStage: 'Response' }] });
    await B.evalJs(`(() => { setTimeout(() => { location.href = '/ws/${pid}?type=normal'; }, 0); return true; })()`);
    for (let i = 0; i < 15; i++) { const r = await B.send('Page.handleJavaScriptDialog', { accept: true }); if (!r.error) break; await sleep(200); }
    await B.waitFor(`location.pathname === '/ws/${pid}'`, 30000, 'B가 다른 작품 주소로 옮김');
    const no = `(() => { const b = [...document.querySelectorAll('button, a, div, span')].find(el => el.children.length === 0 && el.textContent.trim() === '아니요' && el.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; })()`;
    await B.waitFor(`(${ready}) || ${no}`, 90000, 'B 엔트리 열림(작품 복구를 물으면 아니요)');
    await B.waitFor(ready, 90000, 'B 엔트리 열림');
    await sleep(1500); await closeGuide(B);
    check('새 페이지가 받은 작품을 저장 모양 작품으로 바꿔 끼움(시험 조건)', swapped > 0, String(swapped));
    const back = await B.waitFor(`__entryHapjak.status().mode === 'room'`, 120000, 'B 같은 방에 다시 들어감').then(() => true, () => false);
    check('저장한 작품을 연 페이지에서 같은 방에 다시 들어감', back, back ? '' : J({ local: await B.evalJs('Entry.container.getAllObjects().map(o => o.id)'), room: await A.evalJs('__entryHapjak.serverUnits().objOrder') }));
    if (!back) return;
    await sleep(6000); await closeGuide(B);
    console.log('  엔트리루트 상태', J(await B.evalJs(compilerFacts)), '· 합작', J(await B.evalJs('__entryHapjak.status().client')));
    const refs = await B.evalJs(paletteRefs);
    fs.writeFileSync(path.join(out, 'palette.json'), J(refs, null, 2));
    const broken = Object.values(refs).flat().filter(r => r.fn === false || !r.def);
    check('다시 들어온 뒤 꾸러미의 플러그인 블록이 가리키는 함수가 다 있음', broken.length === 0, J(broken.slice(0, 5)));
    const after = await dropLands(B, 480);
    check('다시 들어온 뒤: 꾸러미의 플러그인 블록을 끌어 놓을 수 있음', after.ok, J(after));
    await converged(A, B, '다시 들어온 뒤 같은 작품', check, 60000);
  } catch (err) {
    check('시험 진행', false, String(err && err.stack || err).slice(0, 800));
  } finally {
    for (const c of [A, B]) if (c) {
      try { await c.screenshot(path.join(out, `end-${c.name.slice(0, 1)}.png`)); } catch { /* 못 찍음 */ }
      try { fs.writeFileSync(path.join(out, `diag-${c.name.slice(0, 1)}.txt`), await c.evalJs('__entryHapjak.diagnostics()')); } catch { /* 못 읽음 */ }
    }
    await Promise.all([A, B].filter(Boolean).map(c => c.close()));
    const fails = results.filter(r => !r.ok);
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(results, null, 2));
    console.log(`\n${results.length - fails.length}/${results.length} 통과 · 결과: ${out}`);
    process.exit(fails.length ? 1 : 0);
  }
})();
