// 두 사람 모두 엔트리루트를 켰을 때, 상대의 첫 사용으로 작품을 다시 불러와도
// 플러그인 꾸러미에 처음의 모든 블록이 그려지고 실제로 끌어 놓을 수 있어야 한다.
//   node tests/e2e/entryroot-palette.js --entryroot <확장 폴더> [--ext <합작 폴더>] [--camera-first]
//   --fixture <같은 판으로 저장한 작품.json>을 주면 방장이 그 작품을 연 후부터 확인한다.
//   --all-blocks는 네 카테고리의 모든 블록을 번갈아 끌어 놓는다. --swap을 함께 주면 역할을 바꾼다.
const fs = require('fs'), path = require('path');
const { launch, openEntry, closeGuide } = require('./chrome');
const { checker, converged, openRoom, uiClick } = require('./room');
const { categories, paletteReady, functionsReady, paletteChecks } = require('./entryroot-ui');

const arg = (key, fallback) => { const i = process.argv.indexOf('--' + key); return i < 0 ? fallback : process.argv[i + 1]; };
const ext = path.resolve(arg('ext', path.join(__dirname, '..', '..')));
const er = arg('entryroot', process.env.ENTRYROOT_EXT);
const cameraFirst = process.argv.includes('--camera-first');
const allBlocks = process.argv.includes('--all-blocks');
const fixture = arg('fixture');
if (!er || !fs.existsSync(path.join(er, 'manifest.json'))) { console.error('엔트리루트 확장 폴더가 필요함(--entryroot 또는 ENTRYROOT_EXT)'); process.exit(2); }
const out = path.join(__dirname, 'out', 'entryroot-palette-' + new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(out, { recursive: true });
const { results, check } = checker();
const J = JSON.stringify;
const { inspect, place } = paletteChecks(out, check);

// 기본 시험은 실제 화면 크기에서 대표 블록을 놓는다. 전체 끌기 시험은 맨 아래 행까지 보이도록 넓혀서 연다.
async function placeAll(peers, expected) {
  const [A, B] = peers, placed = [];
  const swap = process.argv.includes('--swap') ? 1 : 0;
  for (const label of ['물리', '시간', '카메라', '콜라이더']) {
    const { id, types } = expected[0].find(item => item.label === label);
    for (const type of types) {
      const i = placed.length, who = (i + swap) % 2;
      const x = 1035 + 310 * Math.floor(i / 19), y = 215 + 76 * (i % 19);
      placed.push(await place(peers[who], peers[1 - who], label, y, { id, type, x }));
      await peers[1 - who].waitFor(functionsReady, 30000, '현재 작품 함수 준비');
    }
    await converged(A, B, label + ' 전부 놓은 뒤 같은 작품', check, 60000);
    await Promise.all(peers.map((c, i) => inspect(c, expected[i], label + ' 전부 놓은 뒤')));
  }
  for (const c of peers) {
    const kept = await c.evalJs(`(${J(placed)}).filter(({obj, id, type}) =>
      Entry.container.getObject(obj).script.findById(id)?.type === type && Entry.variableContainer.functions_[type.slice(5)]).length`);
    check(c.name + ' 모든 호출과 함수가 끝까지 남음', kept === placed.length, `${kept}/${placed.length}`);
  }
}

async function placeExamples(peers, expected) {
  const [A, B] = peers;
  const both = fn => Promise.all(peers.map(fn));
  const order = cameraFirst
    ? [[B, A, '카메라', 290], [A, B, '콜라이더', 390], [B, A, '시간', 490]]
    : [[A, B, '물리', 290], [B, A, '시간', 390], [A, B, '카메라', 490]];
  for (const [c, peer, label, y] of order) {
    await place(c, peer, label, y);
    await converged(A, B, label + ' 추가 후 같은 작품', check, 60000);
    // loadProject 반환 뒤 비동기로 플러그인 함수가 다시 준비된다.
    await peer.waitFor(functionsReady, 30000, '현재 작품 함수 준비');
    await both((p, i) => inspect(p, expected[i], label + ' 추가 후'));
  }
  if (cameraFirst) {
    // 시간과 연결된 플러그인을 먼저 썼으면 표시가 한 번 새로 만들어진다.
    // 이어서 다른 사람이 일반 오브젝트를 더하면 다시 작품을 통째로 불러온다.
    await A.evalJs(`(() => {
      const o = Entry.exportProject().objects.find(o => o.id === Entry.playground.object.id);
      Entry.do('addObject', { ...o, id: 'up03', name: '두 번째', script: '[]' }, 0);
      return true;
    })()`);
    await B.waitFor(`!!Entry.container.getObject('up03') && ${functionsReady}`, 45000, '일반 오브젝트를 받은 뒤 함수 준비');
    await converged(A, B, '일반 오브젝트를 추가한 뒤 같은 작품', check, 60000);
    await both((p, i) => inspect(p, expected[i], '오브젝트 추가 후'));
    await B.evalJs("Entry.container.selectObject('up03'), true");
  }
  await place(B, A, cameraFirst ? '물리' : '콜라이더', 590);
  await converged(A, B, '다시 불러온 꾸러미로 편집 후 같은 작품', check, 60000);
}

(async () => {
  const peers = [], expected = [];
  try {
    const viewport = allBlocks ? { width: 1920, height: 1780 } : undefined;
    for (const name of ['방장', '참가자']) peers.push(await launch({ ext: [ext, path.resolve(er)], name, viewport }));
    const [A, B] = peers;
    const both = fn => Promise.all(peers.map(fn));
    await both(async (c, i) => {
      await openEntry(c);
      await c.waitFor(paletteReady, 60000, '엔트리루트 준비');
      await closeGuide(c);
      expected[i] = await c.evalJs(categories);
      await inspect(c, expected[i], '입장 전');
    });
    if (fixture) {
      // entryroot-save-rejoin.js에서 만든 saved.json으로 화면 갱신 글상자가 있는 작품도 확인한다.
      const saved = fs.readFileSync(fixture, 'utf8');
      await A.evalJs(`(() => { const project = JSON.parse(${J(saved)}); Entry.clearProject(); Entry.loadProject(project); return true; })()`);
      await A.waitFor(functionsReady, 60000, '저장본의 함수 준비');
      await inspect(A, expected[0], '저장본 열기');
    }
    await openRoom(A, B);
    await both(c => uiClick(c, '.fab'));
    await converged(A, B, '입장 후 같은 작품', check);
    if (allBlocks) await placeAll(peers, expected);
    else await placeExamples(peers, expected);
    for (const c of peers) {
      const state = await c.evalJs('__entryHapjak.status().client');
      check(c.name + ' 동기화 정상', state && !state.paused && !state.waiting && !c.exceptions.length, J(c.exceptions.slice(0, 1)));
    }
  } catch (err) {
    check('시험 진행', false, String(err.stack || err).slice(0, 850));
  } finally {
    for (const c of peers) {
      try { await c.screenshot(path.join(out, c.name + '.png')); } catch {}
      try { fs.writeFileSync(path.join(out, c.name + '.txt'), await c.evalJs('__entryHapjak.diagnostics()')); } catch {}
    }
    await Promise.all(peers.map(c => c.close()));
    fs.writeFileSync(path.join(out, 'result.json'), J(results, null, 2));
    const fails = results.filter(x => !x.ok);
    console.log(`\n${results.length - fails.length}/${results.length} 통과 · 결과: ${out}`);
    process.exit(fails.length ? 1 : 0);
  }
})();
