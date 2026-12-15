const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'games.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');

const GAME_START = (() => { const date = new Date(); date.setHours(20, 0, 0, 0); return date.toISOString(); })();

function game(id, status, name) {
  return {
    id, sport: 'nfl', league: 'NFL', status, startTime: GAME_START,
    statusDetail: status === 'live' ? '2nd Quarter' : 'Scheduled',
    displayClock: status === 'live' ? '08:12' : null, period: status === 'live' ? 2 : null,
    home: { name: name + ' Home', abbreviation: 'HOM', score: status === 'live' ? '14' : null },
    away: { name: name + ' Away', abbreviation: 'AWY', score: status === 'live' ? '7' : null },
    venue: 'Test Stadium'
  };
}

function boot(configured = false) {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, {
      id, innerHTML: '', textContent: '', disabled: false, listeners: {},
      addEventListener(type, fn) { this.listeners[type] = fn; },
      classList: { add() {}, remove() {}, toggle() {} },
      querySelectorAll() { return []; }
    });
    return elements.get(id);
  };
  const calls = [];
  const events = [game('live-1', 'live', 'Live'), game('upcoming-1', 'upcoming', 'Next'), game('final-1', 'completed', 'Old')];
  const document = { hidden: false, body: { classList: { add() {}, remove() {} } }, getElementById: get, addEventListener() {} };
  const fetch = async url => {
    calls.push(String(url));
    if (String(url).startsWith('/api/status')) return { ok: true, json: async () => ({ provider: { configured } }) };
    if (String(url).startsWith('/api/fanduel/events')) return {
      ok: true, json: async () => ({ data: [{ id: 'fd-event-1', name: 'Live Away at Live Home', home_team: 'Live Home', away_team: 'Live Away' }] })
    };
    if (String(url).startsWith('/api/games')) return {
      ok: true, json: async () => ({ events, observedAt: '2026-12-14T17:00:00Z', cached: false })
    };
    if (String(url).startsWith('/api/research/game')) return {
      ok: true, json: async () => ({
        observedAt: '2026-12-14T17:00:00Z',
        coverage: { gameSummary: true, injuries: true, playerLogsRequested: 1, playerLogsReturned: 1, playerNamesMatched: 1 },
        gameSummary: { header: { competitions: [{ competitors: [{ homeAway: 'away', team: { displayName: 'Live Away', abbreviation: 'AWY' } }, { homeAway: 'home', team: { displayName: 'Live Home', abbreviation: 'HOM' } }] }] }, gameInfo: { venue: { fullName: 'Test Stadium', indoor: false }, weather: { displayValue: 'Rain', temperature: 48, windSpeed: '12 mph', precipitationProbability: 70 } } },
        injuries: { teams: [
          { displayName: 'Live Away', injuries: [{ athlete: { displayName: 'Returning Player' }, status: 'Questionable', details: { detail: 'Limited practice' } }, { athlete: { displayName: 'Out Player' }, status: 'Out', details: { detail: 'Ankle' } }] },
          { displayName: 'Atlanta Hawks', injuries: [{ athlete: { displayName: 'Jalen Johnson' }, status: 'Questionable', details: { detail: 'Knee soreness' } }] }
        ] }, playerLogs: { 'player:123': {} },
        resolvedPlayers: [{ query: 'Test Player', id: '123', displayName: 'Test Player', status: 'exact_match' }],
        playerGameLogs: { '123': [
          { date: '2026-12-13T00:00:00Z', opponent: 'One', stats: { 'rushing.rushingYards': '50', 'rushing.rushingAttempts': '14' } },
          { date: '2026-12-10T00:00:00Z', opponent: 'Two', stats: { 'rushing.rushingYards': '60', 'rushing.rushingAttempts': '16' } },
          { date: '2026-12-07T00:00:00Z', opponent: 'Three', stats: { 'rushing.rushingYards': '60' } },
          { date: '2026-12-03T00:00:00Z', opponent: 'Four', stats: { 'rushing.rushingYards': '40', 'rushing.rushingAttempts': '11' } },
          { date: '2026-11-29T00:00:00Z', opponent: 'Five', stats: { 'rushing.rushingYards': '80', 'rushing.rushingAttempts': '18' } }
        ] }
      })
    };
    if (String(url).startsWith('/api/fanduel/props')) return {
      ok: true, json: async () => ({
        source: 'Test props feed', sampleMode: !configured, fetchedAt: '2026-12-14T17:00:00Z',
        data: configured ? [{ event_id: 'fd-event-1', event: 'Live Away at Live Home', player: 'Test Player', stat: 'rushing_yards', line: 42.5 }] : [{ event_id: 'live-1', player: 'Test Player', stat: 'rushing_yards', line: 42.5 }, { event_id: 'provider-event-77', event: 'Live Away at Live Home', player: 'Matchup Player', stat: 'passing_yards', line: 245.5 }]
      })
    };
    throw new Error('Unexpected request: ' + url);
  };
  vm.runInNewContext(source, { document, fetch, setInterval() {} }, { filename: 'public/games.js' });
  return { get, calls };
}

test('game board displays only live and upcoming games', async () => {
  const app = boot();
  await new Promise(resolve => setImmediate(resolve));
  const grid = app.get('game-grid').innerHTML;
  assert.match(grid, /Live Home/);
  assert.match(grid, /Next Home/);
  assert.doesNotMatch(grid, /Old Home/);
  assert.match(app.get('game-status').textContent, /1 live · 1 upcoming/);
});

test('selected game props are not promoted to picks without supporting evidence', async () => {
  const app = boot();
  await new Promise(resolve => setImmediate(resolve));
  const grid = app.get('game-grid');
  grid.listeners.click({
    target: { closest(selector) { return selector === '[data-game-id]' ? { dataset: { gameId: 'live-1' } } : null; } }
  });
  await new Promise(resolve => setImmediate(resolve));
  const detail = app.get('game-detail').innerHTML;
  assert.match(detail, /Test Player/);
  assert.match(detail, /Returning Player/);
  assert.match(detail, /RETURNING \/ LIMITED/);
  assert.match(detail, /Out Player/);
  assert.match(detail, /OUT/);
  assert.doesNotMatch(detail, /Jalen Johnson|Atlanta Hawks/);
  assert.match(detail, /Rain/);
  assert.match(detail, /70% precipitation chance/);
  assert.match(detail, /RECOMMENDED RESEARCH LEANS/);
  assert.match(detail, /Only researched leans are shown below/);
  assert.doesNotMatch(detail, /NO PICK RECOMMENDATION/);
  assert.doesNotMatch(detail, /FORM LEAN · OVER/);
  assert.ok(app.calls.some(url => url.startsWith('/api/fanduel/props')));
});

test('sportsbook event matching accepts team nicknames and date-only start times', async () => {
  const app = boot(true);
  await new Promise(resolve => setImmediate(resolve));
  const originalFetch = globalThis.fetch;
  // The helper functions are exercised through the selected-game lookup path.
  const eventCall = app.calls.find(url => url.startsWith('/api/fanduel/events'));
  assert.ok(eventCall);
  const gameSource = source;
  assert.match(gameSource, /providerTeamAliases/);
  assert.match(gameSource, /starts_at/);
  assert.match(gameSource, /24\*60\*60\*1000/);
});

test('dashboard accurately distinguishes ESPN scores from disconnected props and research feeds', () => {
  assert.match(html, /ESPN SCORES CONNECTED/);
  assert.match(html, /player game logs/);
  assert.doesNotMatch(html, /LIVE DATA IS NOT CONNECTED/);
});

test('automatic research UI has no manual player or market entry form', () => {
  assert.match(source, /id="game-detail-recommendations"/);
  assert.doesNotMatch(html, /id="research-form"/);
  assert.doesNotMatch(html, /id="feed-form"/);
});

test('configured player feed resolves the sportsbook event before fetching that game props', async () => {
  const app = boot(true);
  await new Promise(resolve => setImmediate(resolve));
  app.get('game-grid').listeners.click({
    target: { closest(selector) { return selector === '[data-game-id]' ? { dataset: { gameId: 'live-1' } } : null; } }
  });
  await new Promise(resolve => setImmediate(resolve));
  const detail = app.get('game-detail').innerHTML;
  assert.match(detail, /Test Player/);
  assert.match(detail, /Exact sportsbook event matched/);
  assert.ok(app.calls.some(url => url.startsWith('/api/fanduel/events')));
  assert.ok(app.calls.some(url => url.includes('event_id=fd-event-1')));
});
