const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scriptStart = html.indexOf('<script>') + '<script>'.length;
const scriptEnd = html.indexOf('</script>', scriptStart);
assert.ok(scriptStart >= '<script>'.length && scriptEnd > scriptStart, 'app script exists');
const appScript = html.slice(scriptStart, scriptEnd);

function boot(initialData = {}) {
  const elements = new Map();
  const listeners = {};
  const storage = new Map([['betting-agency-data-v1', JSON.stringify(initialData)]]);
  const makeElement = id => ({
    id, innerHTML: '', textContent: '', value: '', disabled: false,
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
    click() { if (this.onclick) this.onclick(); }, reset() {},
  });
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeElement(id));
      return elements.get(id);
    },
    querySelectorAll() { return []; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
  };
  const context = {
    document,
    localStorage: {
      getItem(key) { return storage.get(key) ?? null; },
      setItem(key, value) { storage.set(key, String(value)); },
    },
    Intl, Date, Number, Math, JSON, Blob,
    URL: { createObjectURL() { return 'blob:test'; }, revokeObjectURL() {} },
    confirm() { return true; }, alert(message) { throw new Error(message); },
    setTimeout() { return 1; }, clearTimeout() {},
    FormData: class { constructor() { return new Map(); } },
  };
  vm.runInNewContext(appScript, context, { filename: 'index.html:inline-script' });
  return {
    elements, listeners,
    data() { return JSON.parse(storage.get('betting-agency-data-v1') || '{}'); },
    async restore(imported) {
      const el = document.getElementById('restore-file');
      el.value = 'backup.json';
      const target = { files: [{ async text() { return JSON.stringify(imported); } }] };
      Object.defineProperty(target, 'value', { set(v) { el.value = v; } });
      await el.onchange({ target });
    },
  };
}

test('first load imports the confirmed 1–2 recommendation record', () => {
  const app = boot({ research: [], wagers: [] });
  const data = app.data();
  assert.equal(data.recommendations.length, 3);
  assert.equal(data.recommendations.find(x => x.subject === 'Christian McCaffrey').status, 'lost');
  assert.equal(data.recommendations.find(x => x.subject === 'Josh Allen').status, 'won');
  assert.equal(data.recommendations.filter(x => x.status === 'lost').length, 2);
  assert.equal(data.recommendations.filter(x => x.status === 'won').length, 1);
  assert.equal(app.elements.get('rec-losses').textContent, 2);
  assert.equal(app.elements.get('rec-wins').textContent, 1);
  assert.match(app.elements.get('recommendation-list').innerHTML, /Historical confirmed result/);
});

test('approving research creates a pending recommendation and settlement is audited', () => {
  const research = {
    id: 'pick-1', sport: 'NFL', subject: 'Test Player', market: 'Receptions',
    line: '4.5', side: 'Over', status: 'review', stage: 'Pregame', book: 'FanDuel',
    odds: '-110', checks: { source: true, line: true, context: true, opportunity: true, timestamp: true, challenge: true },
  };
  const app = boot({ research: [research], wagers: [] });
  const approveButton = { dataset: { act: 'approve', id: 'pick-1' } };
  app.listeners.click[0]({ target: { closest(selector) { return selector === '[data-act]' ? approveButton : null; } } });
  let data = app.data();
  const created = data.recommendations.find(x => x.researchId === 'pick-1');
  assert.ok(created);
  assert.equal(created.status, 'pending');
  assert.equal(data.recommendations.filter(x => x.status === 'lost').length, 2);

  const settleButton = { dataset: { ract: 'settle', id: created.id, result: 'won' } };
  app.listeners.click[1]({ target: { closest(selector) { return selector === '[data-ract]' ? settleButton : null; } } });
  data = app.data();
  assert.equal(data.recommendations.find(x => x.id === created.id).status, 'won');
  assert.ok(data.audit.some(x => x.action === 'Approved recommendation added'));
  assert.ok(data.audit.some(x => x.action === 'Recommendation settled' && x.to === 'won'));
});

test('restore migrates an older backup and retains all confirmed results', async () => {
  const app = boot({ research: [], wagers: [] });
  await app.restore({ research: [], wagers: [] });
  const data = app.data();
  assert.equal(data.recommendations.length, 3);
  assert.equal(data.recommendations.filter(x => x.status === 'lost').length, 2);
  assert.equal(data.recommendations.filter(x => x.status === 'won').length, 1);
  assert.ok(Array.isArray(data.audit));
  assert.ok(data.audit.some(x => x.action === 'Backup restored'));
});
