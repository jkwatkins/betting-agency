const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'pick-policy.js'), 'utf8');
const window = {};
vm.runInNewContext(source, { window, Number, String, Object, Math, globalThis: window });
const policy = window.BettingAgencyPickPolicy;

test('preferred odds are limited to -120 through -150', () => {
  assert.equal(policy.isPreferredPrice('-120'), true);
  assert.equal(policy.isPreferredPrice('−110'), false);
  assert.equal(policy.isPreferredPrice(-130), true);
  assert.equal(policy.isPreferredPrice(-150), true);
  assert.equal(policy.isPreferredPrice('-119'), false);
  assert.equal(policy.isPreferredPrice(-151), false);
  assert.equal(policy.isPreferredPrice('+120'), false);
  assert.equal(policy.isPreferredPrice(null), false);
});


test('American odds parser handles Unicode minus signs and rejects invalid prices', () => {
  assert.equal(policy.parseAmericanOdds('−150'), -150);
  assert.equal(policy.parseAmericanOdds('-120'), -120);
  assert.equal(policy.parseAmericanOdds('even'), null);
  assert.equal(policy.parseAmericanOdds('0'), null);
});

test('projection gate rejects an over line above the projection', () => {
  assert.equal(policy.isConservativeCandidate({
    side: 'OVER', line: 35, projection: 30, hits: 4, total: 5
  }), false);
  assert.equal(policy.isConservativeCandidate({
    side: 'OVER', line: 27.5, projection: 30, hits: 4, total: 5
  }), true);
});

test('under lines must sit above projection and clear at least 80 percent', () => {
  assert.equal(policy.isConservativeCandidate({
    side: 'UNDER', line: 32.5, projection: 30, hits: 4, total: 5
  }), true);
  assert.equal(policy.isConservativeCandidate({
    side: 'UNDER', line: 30, projection: 30, hits: 5, total: 5
  }), false);
  assert.equal(policy.isConservativeCandidate({
    side: 'OVER', line: 27.5, projection: 30, hits: 3, total: 5
  }), false);
  assert.equal(policy.isConservativeCandidate({
    side: 'OVER', line: 27.5, projection: 30, hits: 3, total: 3
  }), false);
});
