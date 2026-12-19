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
      insertAdjacentHTML(position, html) { this.innerHTML = position === "afterbegin" ? html + this.innerHTML : this.innerHTML + html; },
      classList: { add() {}, remove() {}, toggle() {} },
      querySelector() { return null; },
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
      ok: true, json: async () => ({ data: [{ event_id: 'fd-event-1', name: 'Live Away at Live Home', home_team: 'Live Home', away_team: 'Live Away', start_time: GAME_START }] })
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
        data: configured ? [{ event_id: 'fd-event-1', player: 'Test Player', stat: 'rushing_yards', line: 42.5, over_american: -130, under_american: 110, status: 'open' }] : [{ event_id: 'live-1', player: 'Test Player', stat: 'rushing_yards', line: 42.5 }, { event_id: 'provider-event-77', event: 'Live Away at Live Home', player: 'Matchup Player', stat: 'passing_yards', line: 245.5 }]
      })
    };
    throw new Error('Unexpected request: ' + url);
  };
  vm.runInNewContext(source, { document, fetch, setInterval() {} }, { filename: 'public/games.js' });
  return { get, calls };
}

test('game board displays only live and upcoming games', async () => {
  const app = boot();
  for (let attempt = 0; attempt < 10 && !app.get('game-grid').innerHTML.includes("Live Home"); attempt++) await new Promise(resolve => setImmediate(resolve));
  const grid = app.get('game-grid').innerHTML;
  // The default tab is Live Now: show live games only, never upcoming or final games.
  assert.match(grid, /Live Home/);
  assert.doesNotMatch(grid, /Next Home|Old Home/);
  assert.match(app.get('game-status').textContent, /1 live · 1 upcoming/);
  assert.ok(app.calls.some(url => url.includes('days=7')));

  // Selecting Upcoming must reveal the scheduled game without changing the feed.
  app.get('game-tabs').listeners.click({
    target: { closest(selector) { return selector === '[data-game-tab]' ? { dataset: { gameTab: 'upcoming' } } : null; } }
  });
  const upcomingGrid = app.get('game-grid').innerHTML;
  assert.match(upcomingGrid, /Next Home/);
  assert.doesNotMatch(upcomingGrid, /Live Home|Old Home/);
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
  assert.match(detail, /NO VERIFIED FANDUEL PROPS FOR THIS GAME|RECOMMENDED RESEARCH LEANS/);
  assert.doesNotMatch(detail, /CONSERVATIVE RESEARCH SHORTLIST/);
  assert.ok(app.calls.some(url => url.includes("autoPlayers=1")));
  assert.ok(app.calls.some(url => url.startsWith("/api/fanduel/props")));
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

test('selected game loads the FanDuel prop sample, keeps the full board visible, and does not force a pick', async () => {
  const app = boot(true);
  await new Promise(resolve => setImmediate(resolve));
  app.get('game-grid').listeners.click({
    target: { closest(selector) { return selector === '[data-game-id]' ? { dataset: { gameId: 'live-1' } } : null; } }
  });
  await new Promise(resolve => setImmediate(resolve));
  const detail = app.get('game-detail').innerHTML;
  const recommendations = app.get('game-detail-recommendations').innerHTML;
  assert.match(detail, /RECOMMENDED RESEARCH LEANS/);
  assert.match(detail, /FanDuel/);
  assert.match(detail, /ALL AVAILABLE PLAYER PROPS/);
  assert.match(detail, /Test Player/);
  assert.match(detail, /GAME PROPS & LINES/);
  assert.match(recommendations, /NO PROP CLEARED THE RESEARCH FILTER/);
  assert.doesNotMatch(recommendations, /LEAN OVER/);
  assert.doesNotMatch(detail, /CONSERVATIVE RESEARCH SHORTLIST/);
  assert.ok(app.calls.some(url => url.includes('autoPlayers=1')));
  assert.ok(app.calls.some(url => url.startsWith('/api/fanduel/events')));
  assert.ok(app.calls.some(url => url.startsWith('/api/fanduel/props')));
});


test('only the top three qualified recommendations are queued; weak candidates are excluded', () => {
  assert.match(source, /if\(chosen\.length===30\)break/);
  assert.match(source, /const candidateQueue=picks\.slice\(0,3\)\.map\(pick=>\(\{\.\.\.pick,initialStatus:"unverified"\}\)\)/);
  assert.doesNotMatch(source, /const rejectedPicks=candidates/);
  assert.doesNotMatch(source, /initialStatus:"rejected"/);
  assert.doesNotMatch(source, /initialStatus:index<3\?"unverified":"review"/);
  assert.match(html, /status:pick\.initialStatus\|\|"unverified"/);
  assert.match(html, /existing\.status==="unverified"&&pick\.initialStatus/);
});

test('recommendation cards swipe horizontally and remove review checklists and status bubbles', () => {
  assert.match(html, /data-open-modal="research"/);
  assert.match(html, /Full Research Log/);
  assert.match(html, /#performance #recommendation-list,#performance #audit-list\{display:none/);
  assert.match(html, /featured-research-list \.tracked-pick-card\{flex:0 0 min\(360px,88vw\)/);
  assert.doesNotMatch(html, /No prop cleared the research filter for tomorrow/);
  assert.match(html, /featured-research-list\{display:flex/);
  assert.match(html, /scroll-snap-type:x mandatory/);
  assert.match(html, /\(compact\?"":'<span class="badge/);
  assert.match(source, /data-pick-action="take"/);
  assert.match(source, /data-pick-action="pass"/);
});

test('original Betting Agency layout stays intact while requested holiday and prop-history polish is present', () => {
  assert.match(source, /ALL LEAGUES · FULL DAILY SLATE/);
  assert.match(html, /data-open-modal="decisions"/);
  assert.match(html, /Prop History/);
  assert.match(html, /href="#performance"><span>🏆<\/span>Results/);
  assert.match(html, /View specialist roles · 30 checks/);
  assert.match(html, /research-log-row/);
  assert.match(html, /Loading today’s full slate/);
  assert.match(html, /Full Research Log/);
  assert.match(html, /take_selected:"SELECTED"/);
  assert.match(html, /item\.line\?\?item\.researchTarget\?\?item\.target/);
  assert.match(source, /item\.status==="tracked"\|\|item\.status==="live"/);
  assert.match(html, /legacy-mobley-castle-wemby-2026-12-15/);
});


test('daily Top Picks combine all same-day leagues and rank FanDuel game lines with player props', () => {
  assert.match(source, /function nextUpcomingNBAGames/);
  assert.match(source, /ALL LEAGUES · FULL DAILY SLATE/);
  assert.match(source, /game\.sport==="ncaab"/);
  assert.match(source, /function buildDailyGameLinePicks/);
  assert.match(source, /homeSpreadPrice=priceOf\(home/);
  assert.match(source, /odds < -150\|\|odds > -105/);
  assert.match(html, /setFeaturedGameBets\(picks\)/);
  assert.match(html, /featuredGames=featuredGameBets/);
  assert.match(html, /featuredGameBetCard/);
});

test('top recommendations populate the pick board and command center follows recommendation record', () => {
  assert.match(source, /seedResearchPicks/);
  assert.match(html, /data-open-modal="research"/);
  assert.match(html, /id="live-tracking-list"/);
  assert.ok(html.indexOf('id="performance"') < html.indexOf('id="dashboard"'));
  assert.ok(html.indexOf('id="dashboard"') < html.indexOf('id="picks"'));
  assert.ok(html.indexOf('id="agents"') < html.indexOf('id="feed"'));
  assert.ok(html.indexOf('BETTING') >= 0 && html.indexOf('AGENCY') >= 0);
  assert.ok(html.indexOf('ESPN LIVE') >= 0);
  assert.ok(source.includes("/api/live/player-stats"));
});


test('settled ESPN picks reconcile into Prop History with the final side-specific result and identity assets', () => {
  assert.match(source, /recommendation\.status=item\.result/);
  assert.match(source, /recommendation\.recordingStatus="Recorded"/);
  assert.match(source, /recommendation\.settlementSource="ESPN final boxscore"/);
  assert.match(source, /recommendation\.playerPhoto=recommendation\.playerPhoto\|\|item\.playerPhoto/);
  assert.match(source, /recommendation\.teamLogo=recommendation\.teamLogo\|\|item\.teamLogo/);
  assert.match(html, /x\.line\?\?x\.researchTarget\?\?x\.target/);
  assert.match(html, /under\?current<target:current>target/);
  assert.match(html, /No active tracked props\. Completed games move to Prop History/);
  assert.match(html, /legacy-evan-mobley-under-points-2026-12-15/);
  assert.match(html, /legacy-stephon-castle-over-assists-2026-12-15/);
  assert.match(html, /legacy-victor-wembanyama-over-points-2026-12-15/);
  assert.match(html, /const oldParlayId="legacy-mobley-castle-wemby-2026-12-15"/);
  assert.match(html, /data\.recommendations\.filter\(item=>item\.id!==oldParlayId\)/);
  assert.doesNotMatch(html, /market:"3-leg parlay"/);
});

test('tracked prop settlement uses the stored sportsbook line and strict OVER/UNDER direction', () => {
  assert.match(source, /const line=Number\(item\.line\?\?item\.target\)/);
  assert.match(source, /actual===line\?"push":\(side==="OVER"\?actual>line:actual<line\)/);
  assert.match(source, /recommendation\.recordingStatus="Recorded"/);
  assert.match(source, /recommendation\.settlementSource="ESPN final boxscore"/);
});


test("preferred American odds match the -120 to -150 range", () => {
  const policySource = fs.readFileSync(path.join(__dirname, '..', 'public', 'pick-policy.js'), 'utf8');
  const sandbox = {};
  vm.runInNewContext(policySource, sandbox, { filename: 'public/pick-policy.js' });
  const policy = sandbox.BettingAgencyPickPolicy;
  assert.equal(policy.isPreferredPrice(-120), true);
  assert.equal(policy.isPreferredPrice(-135), true);
  assert.equal(policy.isPreferredPrice(-150), true);
  assert.equal(policy.isPreferredPrice(-119), false);
  assert.equal(policy.isPreferredPrice(-151), false);
  assert.equal(policy.isPreferredPrice('+120'), false);
});
