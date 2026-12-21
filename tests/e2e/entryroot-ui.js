// 엔트리루트는 블록을 처음 놓을 때 작품에 함수를 만든다. 꾸러미에는 그 전부터 첫 사용 동작이 있어야 한다.
const fs = require('fs'), path = require('path');
const { closeGuide } = require('./chrome');
const { dropPluginBlock } = require('./room');
const J = JSON.stringify;
const menu = 'Entry.getMainWS().getBlockMenu()';
const categories = `${menu}._categoryData.filter(x => x.category.startsWith('erplugin_')).map(x => ({
  id: x.category, label: document.getElementById('entryCategory' + x.category)?.textContent.trim(), types: x.blocks
}))`;
const paletteReady = `['물리', '시간', '카메라', '콜라이더'].every(label =>
  (${categories}).some(c => c.label === label && c.types.length))`;
const functionsReady = `[...${menu}.__entryRootPendingPackages.values()].every(s => s.functionRegistry === Entry.variableContainer.functions_)`;

function paletteChecks(out, check) {
  // 등록 수와 묶음 수가 그대로여도 카테고리 선택 때 엔트리가 SVG를 떼어 버릴 수 있다.
  async function inspect(c, expected, phase) {
    await c.waitFor(paletteReady, 30000, '플러그인 꾸러미 준비');
    const failures = [];
    let total = 0;
    for (const { id, label, types } of expected) {
      await c.evalJs(`document.getElementById(${J('entryCategory' + id)}).click()`);
      const read = `(() => {
        const m = ${menu};
        if (m.lastSelector !== ${J(id)}) return [];
        return m.code.getThreadsByCategory(${J(id)}).flatMap(t => {
          const b = t.getFirstBlock(), g = b?.view?.svgGroup, n = g?.node || g?.[0] || g;
          const r = n?.getBoundingClientRect?.();
          const schema = Entry.block[b.type], firstUse = schema?.__entryRootFirstUseHandler;
          const usable = schema && (Entry.variableContainer.functions_[b.type.slice(5)] ||
            typeof firstUse === 'function' && schema.events?.mousedown?.includes(firstUse));
          return usable && n?.isConnected && r?.width > 0 && r.height > 0 && getComputedStyle(n).visibility === 'visible' ? [b.type] : [];
        });
      })()`;
      const shown = await c.waitFor(`(a => a.length >= ${types.length} && a)(${read})`, 3000, label).catch(() => c.evalJs(read));
      total += shown.length;
      const missing = types.filter(t => !shown.includes(t));
      const failed = missing.length || shown.length !== types.length;
      if (failed) {
        failures.push(`${label} ${shown.length}/${types.length}`);
        fs.writeFileSync(path.join(out, `${phase}-${c.name}-${label}.json`), J({ types, shown, missing }, null, 2));
      }
      if (failed || phase === '시간 추가 후' && label === '물리') {
        await c.screenshot(path.join(out, `${phase}-${c.name}-${label}.png`));
      }
    }
    check(`${c.name} ${phase} · 처음의 모든 플러그인 블록 표시와 사용 준비`, !failures.length, failures.join(', ') || total + '개');
  }

  // 첫 행 외의 블록도 실제 SVG 위에서 마우스를 누른다. 끌기 시작 지점이 가려져 있으면 실패한다.
  async function dragRow(c, { id, type, x }, y) {
    if (await c.evalJs(`${menu}.lastSelector`) !== id) {
      await c.evalJs(`document.getElementById(${J('entryCategory' + id)}).click()`);
    }
    const start = await c.waitFor(`(() => {
      const m = ${menu};
      if (m.lastSelector !== ${J(id)}) return null;
      const b = m.code.getThreadsByCategory(${J(id)}).map(t => t.getFirstBlock()).find(b => b?.type === ${J(type)});
      const g = b?.view?.svgGroup, n = g?.node || g?.[0] || g;
      const r = n?.getBoundingClientRect?.();
      if (!n?.isConnected || !r?.height) return null;
      const x = r.x + 15, y = r.y + r.height / 2;
      return n.contains(document.elementFromPoint(x, y)) && { x, y };
    })()`, 8000, type + ' 끌기 위치');
    await c.drag(start.x, start.y, x, y, 18);
    return type;
  }

  async function place(c, peer, label, y, row) {
    await closeGuide(c);
    const obj = await c.evalJs('Entry.playground.object.id');
    const script = `Entry.container.getObject(${J(obj)}).script`;
    const before = await c.evalJs(`${script}.getBlockList().map(b => b.id)`);
    const type = row ? await dragRow(c, row, y) : await dropPluginBlock(c, label, 1070, y);
    // 단순히 블록이 늘었는지보다, 놓은 호출이 실제 함수에 연결돼 상대편까지 도착했는지 본다.
    const target = `b => !${J(before)}.includes(b.id) && b.type.replace(/^func_ers0g/, 'func_ers0').startsWith(${J(type.slice(0, -4))}) &&
      b.type.endsWith(${J(type.slice(-4))}) && !!Entry.variableContainer.functions_[b.type.slice(5)]`;
    const added = await c.waitFor(`(() => { const b = ${script}.getBlockList().find(${target}); return b && { id: b.id, type: b.type }; })()`, 30000, label + ' 끌어 놓기');
    await peer.waitFor(`(() => { const b = ${script}.findById(${J(added.id)}); return b?.type === ${J(added.type)} && !!Entry.variableContainer.functions_[b.type.slice(5)]; })()`, 45000, label + ' 상대에게 반영');
    check(`${c.name} ${label}${row ? ' ' + type.slice(-4) : ''} 끌어 놓기와 상대편 함수 연결`, true);
    return { obj, ...added };
  }
  return { inspect, place };
}

module.exports = { categories, paletteReady, functionsReady, paletteChecks };
