(()=> {
const $=id=>document.getElementById(id);
const state={sport:"all",tab:"live",events:[],selected:null,loading:false,todayKey:null,currentPicks:[],pickDecisions:{},livePolling:false,researchingSlate:null,researchedSlate:null,scheduleErrors:{}};
const pickPolicy=typeof window!=="undefined"?window.BettingAgencyPickPolicy:null;
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateLabel=value=>value?new Date(value).toLocaleString([], {weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"Start time unavailable";
function statusLabel(game){return game.status==="live"?"● LIVE":game.status==="completed"?"FINAL":dateLabel(game.startTime).toUpperCase()}
function gameDetail(game){if(game.status==="live"){const parts=[];if(game.period)parts.push("Period "+game.period);if(game.displayClock)parts.push(game.displayClock);if(game.statusDetail)parts.push(game.statusDetail);return parts.join(" · ")||"In progress"}return game.statusDetail||dateLabel(game.startTime)}
function localDateKey(value){const d=value?new Date(value):new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("");}
function gameDayKey(game){return game.startTime?localDateKey(game.startTime):"99999999";}
function easternParts(value){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(value));
 const out=Object.fromEntries(parts.map(part=>[part.type,part.value]));
 return {dateKey:out.year+out.month+out.day,hour:Number(out.hour),minute:Number(out.minute)};
}
function tomorrowEasternKey(){
 const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);
 return easternParts(tomorrow).dateKey;
}
function nextUpcomingNBAGames(){
 const today=state.todayKey||localDateKey();
 // The featured board covers every live or upcoming league game on the user's local calendar day.
 return state.events.filter(game=>(game.status==="live"||game.status==="upcoming")&&game.startTime&&gameDayKey(game)===today)
  .sort((a,b)=>Date.parse(a.startTime)-Date.parse(b.startTime));
}
async function refreshFeaturedSlateResearch(){
 const games=nextUpcomingNBAGames();
 const targetKey=games.map(game=>String(game.id)).sort().join("|")||"no-games-today";
 if(state.researchedSlate===targetKey||state.researchingSlate===targetKey)return;
 const dateLabel=games.length?new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",month:"short",day:"numeric"}).format(new Date(games[0].startTime)):"";
 const label=games.length?dateLabel+" · ALL LEAGUES · FULL DAILY SLATE":"NO GAMES TODAY";
 if(typeof window!=="undefined"&&window.BettingAgency?.setFeaturedSlate)window.BettingAgency.setFeaturedSlate(games.map(game=>game.id),label);
 const target=document.getElementById("featured-research-list");
 if(!games.length){
  if(target)target.innerHTML='<div class="panel muted">'+(Object.keys(state.scheduleErrors).length?"ESPN schedule data is incomplete. The board is cleared rather than showing stale picks.":"No live or upcoming games were returned for today.")+'</div>';
  state.researchedSlate=targetKey;
  return;
 }
 state.researchingSlate=targetKey;
 if(target)target.innerHTML='<div class="panel muted">Researching '+games.length+' live/upcoming games across every available league. Loading player research and game lines for the full day.</div>';
 const errors=[],gameLineCards=[],dailyGamePicks=[];
 const providerStatusPromise=(async()=>{try{const response=await fetch("/api/status",{cache:"no-store"});const body=await response.json();return Boolean(body.provider?.configured);}catch{return false;}})();
 const researchPackets=await Promise.all(games.map(async game=>{try{return await loadGameResearch(game,[]);}catch(error){errors.push(game.league+" · "+game.away.name+" at "+game.home.name+": "+String(error.message||error));return null;}}));
 const providerConfigured=await providerStatusPromise;
 for(let gameIndex=0;gameIndex<games.length;gameIndex++){
  const game=games[gameIndex],packet=researchPackets[gameIndex];
  let propBody=null;
  if(packet){
   if(providerConfigured){
    try{propBody=await loadPropsForGame(game,providerConfigured);}
    catch(error){errors.push(game.league+" · "+game.away.name+" at "+game.home.name+" player markets: "+String(error.message||error));}
   }
   renderFreeResearchPicks(packet,game,propBody);
  }
  try{
   const lines=await loadGameMarkets(game,propBody?.providerEventId||null,packet);
   dailyGamePicks.push(...(game.dailyGamePicks||[]));
   gameLineCards.push('<article class="daily-game-line-card"><div class="daily-game-line-title"><b>'+esc(game.away.name)+' at '+esc(game.home.name)+'</b><small>'+esc(game.league)+' · '+esc(dateLabel(game.startTime))+'</small></div>'+lines+'</article>');
  }catch(error){
   gameLineCards.push('<article class="daily-game-line-card"><b>'+esc(game.away.name)+' at '+esc(game.home.name)+'</b><p class="muted">Game lines unavailable from the current feeds. No line was guessed.</p></article>');
  }
 }
 if(typeof window!=="undefined"&&window.BettingAgency?.setFeaturedGameBets)window.BettingAgency.setFeaturedGameBets(dailyGamePicks);
 if(target){
  const lineSection='<section class="daily-game-lines"><div class="daily-game-lines-heading"><p class="eyebrow">GAME BETTING LINES · FULL DAILY SLATE</p><p class="muted">Moneylines, spreads and totals from available live odds feeds, grouped by game. Missing prices are not guessed.</p></div>'+gameLineCards.join("")+'</section>';
  target.insertAdjacentHTML("beforeend",'<button class="modal-launch" type="button" data-open-modal="game-lines">Open full daily game lines · '+games.length+' games</button><div id="daily-game-lines-content" hidden>'+lineSection+'</div>');
  if(!target.querySelector(".tracked-pick-card")&&errors.length){
   target.insertAdjacentHTML("afterbegin",'<div class="panel muted">Player research did not finish for some games: '+esc(errors.join(" · "))+'</div>');
  }
  if(!target.querySelector(".tracked-pick-card")&&!errors.length){
   target.insertAdjacentHTML("afterbegin",'<div class="panel muted">No player prop cleared the current research filter today. The full-slate game lines are listed below.</div>');
  }
 }
 state.researchedSlate=targetKey;
 state.researchingSlate=null;
}
function renderGames(){
 const eligible=state.events.filter(g=>(g.status==="live"||g.status==="upcoming")&&(state.sport==="all"||g.sport===state.sport)&&(state.tab==="live"?g.status==="live":state.tab==="upcoming"?g.status==="upcoming":true));
 const today=state.todayKey||localDateKey();
 const liveToday=eligible.some(g=>g.status==="live"&&gameDayKey(g)===today);
 const dayKeys=[...new Set(eligible.map(gameDayKey))].sort();
 const slate=state.tab==="live"?(liveToday?today:null):(state.tab==="upcoming"?(dayKeys.find(key=>key>=today)||dayKeys[0]):(liveToday?today:(dayKeys.find(key=>key>=today)||dayKeys[0])));
 state.slateKey=slate||null;
 const rows=eligible.filter(g=>!slate||gameDayKey(g)===slate);
 const slateLabel=state.tab==="live"?"LIVE NOW":state.tab==="upcoming"?"UPCOMING GAMES":"MY TRACKED PICKS";
 $("game-grid").innerHTML=rows.length?rows.map(g=>'<button class="game-card" data-game-id="'+esc(g.id)+'"><span class="game-state '+(g.status==="live"?"game-state-live":"")+'">'+esc(statusLabel(g))+' · '+esc(g.league)+'</span><div class="teams"><span class="team">'+esc(g.away.abbreviation||g.away.name)+'<small>'+esc(g.away.name)+(g.away.score!==null?' · '+esc(g.away.score):'')+'</small></span><span class="vs">AT</span><span class="team">'+esc(g.home.abbreviation||g.home.name)+'<small>'+esc(g.home.name)+(g.home.score!==null?' · '+esc(g.home.score):'')+'</small></span></div><small class="muted">'+esc(g.venue||"Venue not supplied")+'</small></button>').join(""):'<div class="panel muted">'+(state.tab==="live"?"No games are live right now. Check Upcoming for the next scheduled matchups.":"No upcoming games returned in the next 7 days for this league.")+'</div>';
 const gameGrid=$("game-grid");
 if(gameGrid?.style?.setProperty){
  const viewport=typeof window!=="undefined"?window.innerWidth:1024;
  const cardBasis=viewport>850?"calc((100% - 18px)/3)":viewport>600?"calc((100% - 9px)/2)":"min(78vw,300px)";
  gameGrid.style.setProperty("display","flex","important");
  gameGrid.style.setProperty("flex-direction","row","important");
  gameGrid.style.setProperty("flex-wrap","nowrap","important");
  gameGrid.style.setProperty("gap","9px","important");
  gameGrid.style.setProperty("overflow-x","auto","important");
  gameGrid.style.setProperty("overflow-y","hidden","important");
  gameGrid.querySelectorAll(".game-card").forEach(card=>{
   card.style.setProperty("flex","0 0 "+cardBasis,"important");
   card.style.setProperty("width","auto","important");
  });
 }
 const slateLabelNode=$("game-slate-label");if(slateLabelNode)slateLabelNode.textContent=slateLabel;
}
async function loadGames(){
 if(state.loading)return;state.loading=true;state.todayKey=localDateKey();$("game-status").textContent="Loading today’s games and the next scheduled game day…";$("game-refresh").disabled=true;
 try{
  const response=await fetch("/api/games?sport=all&date="+state.todayKey+"&days=7",{cache:"no-store"});const body=await response.json();if(!response.ok)throw new Error(body.error||"Schedule request failed.");
  state.events=Array.isArray(body.events)?body.events:[];state.scheduleErrors=body.errors||{};renderGames();await refreshFeaturedSlateResearch();refreshTrackedLive();
  const visible=state.events.filter(g=>(g.status==="live"||g.status==="upcoming")&&(state.sport==="all"||g.sport===state.sport));
  const live=visible.filter(g=>g.status==="live").length,upcoming=visible.filter(g=>g.status==="upcoming").length;
  const feedErrors=Object.entries(body.errors||{}).map(([league,message])=>league.toUpperCase()+": "+message).join(" · ");
  $("game-status").textContent=live+" live · "+upcoming+" upcoming in next 7 days · ESPN scores · Updated "+new Date(body.observedAt).toLocaleTimeString()+(body.cached?" · cached":"")+(feedErrors?" · "+feedErrors:"");
 }catch(error){$("game-status").textContent=error.message+" Games will not be guessed or filled with sample data.";$("game-grid").innerHTML="";}
 finally{state.loading=false;$("game-refresh").disabled=false;}
}
function providerTeamAliases(team){
 const name=String(team?.name||"").trim();
 const words=name.split(/\s+/).filter(Boolean);
 const aliases=[name,team?.abbreviation];
 if(words.length>1){
  aliases.push(words[words.length-1]);
  aliases.push(words.slice(0,-1).join(" "));
 }
 return [...new Set(aliases.filter(Boolean).map(value=>String(value).toLowerCase()))];
}
function matchPropToGame(prop,game){
 const id=String(prop.event_id||prop.eventId||prop.game_id||prop.gameId||prop.fixture_id||"");
 if(id&&id===String(game.id))return true;
 const values=[];
 const walk=value=>{if(value===null||value===undefined)return;if(typeof value==="string"||typeof value==="number"){values.push(String(value));return;}if(Array.isArray(value)){value.forEach(walk);return;}if(typeof value==="object")Object.values(value).forEach(walk);};
 walk(prop);
 const text=values.join(" ").toLowerCase().replace(/[^a-z0-9]+/g," ");
 const home=providerTeamAliases(game.home);
 const away=providerTeamAliases(game.away);
 const containsAny=aliases=>aliases.some(alias=>{const token=alias.replace(/[^a-z0-9]+/g," ").trim();return token.length>1&&(" "+text+" ").includes(" "+token+" ");});
 return containsAny(home)&&containsAny(away);
}
function matchProviderEvent(event,game){
 if(!matchPropToGame(event,game))return false;
 const start=event.start_time||event.startTime||event.starts_at||event.date||event.commence_time||event.scheduled_start||event.start_at||event.start;
 if(!start)return true;
 const delta=Math.abs(Date.parse(start)-Date.parse(game.startTime));
 return !Number.isFinite(delta)||delta<=24*60*60*1000;
}

function collectInjuries(payload){
 const found=[],seen=new Set();
 function walk(node,teamName){
  if(!node||typeof node!=="object")return;
  if(Array.isArray(node)){node.forEach(item=>walk(item,teamName));return;}
  const teamObject=node.team||node.athlete?.team||node.player?.team||{};
  const groupTeam=Array.isArray(node.injuries)?(node.displayName||node.display_name||node.name||null):null;
  const team=teamObject.displayName||teamObject.name||teamObject.abbreviation||node.display_name||groupTeam||teamName||"Team not identified";
  const athlete=node.athlete||node.player;
  const status=node.status?.type?.description||node.status?.type?.name||node.status?.description||node.status?.name||node.status;
  if(athlete&&(typeof status==="string"||node.details)){
   const name=athlete.displayName||athlete.fullName||athlete.name;
   if(name){const key=name+"|"+String(status||"");if(!seen.has(key)){seen.add(key);found.push({name,team,status:typeof status==="string"?status:"Status not supplied",detail:node.details?.detail||node.details?.type||node.injury||node.description||""});}}
  }
  for(const [key,value] of Object.entries(node)){if(key!=="athlete"&&key!=="player")walk(value,team);}
 }
 walk(payload,"");return found;
}
async function loadGameResearch(game,rows){
 const ids=[...new Set(rows.map(p=>p.espn_athlete_id||p.espnAthleteId).filter(id=>/^\d{1,12}$/.test(String(id||""))))].slice(0,8);
 const names=[...new Set(rows.map(p=>p.player||p.player_name||p.participant||p.name).filter(name=>typeof name==="string"&&name.trim()))].slice(0,8);
 const teams=[game.away.id,game.home.id].filter(Boolean).join(",");
 const url="/api/research/game?sport="+encodeURIComponent(game.sport)+"&event="+encodeURIComponent(game.id)+(teams?"&teams="+teams:"")+(ids.length?"&players="+ids.join(","):"")+(names.length?"&playerNames="+encodeURIComponent(names.join("|")):"")+"&autoPlayers=1";
 const response=await fetch(url,{cache:"no-store"});const body=await response.json();
 if(!response.ok)throw new Error(body.error||"ESPN research request failed.");
 if(typeof window!=="undefined"&&window.BettingAgency?.publishResearchPacket)window.BettingAgency.publishResearchPacket(body,game);
 return body;
}
function gameTeamAliases(data,side){const game=data?.gameSummary?.header?.competitions?.[0]?.competitors?.find(item=>item.homeAway===side)?.team||{};return [game.displayName,game.name,game.abbreviation].filter(Boolean);}
function renderResearch(data,game){
 if(!data)return '<div class="notice"><b>RESEARCH FEEDS UNAVAILABLE</b><p>Game summary, injuries and player logs could not be retrieved. No analysis has been inferred.</p></div>';
 const teamAliases=[game?.away?.name,game?.away?.abbreviation,game?.home?.name,game?.home?.abbreviation,...gameTeamAliases(data, "away"),...gameTeamAliases(data, "home")].filter(Boolean);
 const allInjuries=collectInjuries(data.injuries);
 const injuries=allInjuries.filter(item=>teamAliases.some(alias=>normalizePlayerName(item.team)===normalizePlayerName(alias)||normalizePlayerName(item.team).includes(normalizePlayerName(alias))||normalizePlayerName(alias).includes(normalizePlayerName(item.team))));
 const returning=injuries.filter(item=>/questionable|probable|day.to.day|limited|return|active/i.test(item.status));
 const out=injuries.filter(item=>/out|injured reserve|ir |inactive|ruled out/i.test(item.status));
 const summaryOk=Boolean(data.coverage?.gameSummary),injuryOk=Boolean(data.coverage?.injuries),logs=Object.entries(data.playerGameLogs||{}).filter(([id])=>(data.resolvedPlayers||[]).some(player=>String(player.id)===String(id))||(data.autoRosterPlayers||[]).some(player=>String(player.id)===String(id)));
 const injuryRows=items=>items.map(item=>'<div class="prop-row"><div><b>'+esc(item.name)+'</b><small>'+esc(item.team)+' · '+esc(item.status)+(item.detail?' · '+esc(item.detail):'')+'</small></div></div>').join("");
 const injuryHtml=(returning.length?'<p class="eyebrow">RETURNING / LIMITED</p>'+injuryRows(returning):'')+(out.length?'<p class="eyebrow">OUT</p>'+injuryRows(out):'')+(!returning.length&&!out.length?'<p class="muted">'+(injuryOk?"No confirmed injury entries for either team were returned.":"Injury report unavailable.")+'</p>':'');
 const info=data.gameSummary?.gameInfo||{},venue=info.venue||{},weather=info.weather||null;
 const condition=weather&&(weather.displayValue||weather.condition||weather.summary||weather.description||weather.type?.text||weather.type?.name||weather.conditions?.[0]?.description);
 const weatherParts=[condition,weather?.temperature!==undefined?weather.temperature+"°":null,weather?.feelsLike!==undefined?"Feels like "+weather.feelsLike+"°":null,weather?.windSpeed?"Wind "+weather.windSpeed:null,weather?.precipitation!==undefined?"Precipitation "+weather.precipitation:null,weather?.precipitationProbability!==undefined?weather.precipitationProbability+"% precipitation chance":null].filter(Boolean);
 const weatherText=weather?(weatherParts.join(" · ")||"Weather data returned, but condition and temperature details were not supplied"):(venue.indoor===true?"Indoor venue — outdoor weather is not a game factor.":"No verified game-time weather forecast returned. Weather remains unchecked.");
 const venueText=[venue.fullName,venue.indoor===true?"Indoor":venue.indoor===false?"Outdoor":null].filter(Boolean).join(" · ")||"Venue conditions not confirmed";
 const weatherHtml='<div class="split"><span>Venue</span><b>'+esc(venueText)+'</b></div><div class="split"><span>Game-time weather</span><b>'+esc(weatherText)+'</b></div>';
 const logRowCount=logs.reduce((sum,[,rows])=>sum+(Array.isArray(rows)?rows.length:0),0);
 const logNames=logs.map(([key])=>data.resolvedPlayers?.find(item=>String(item.id)===String(key))?.displayName||data.autoRosterPlayers?.find(item=>String(item.id)===String(key))?.displayName||"Matched player");
 const logHtml=logs.length?'<div class="research-coverage-summary"><b>'+logRowCount+' player-game records across '+logs.length+' matched players</b><small>'+esc([...new Set(logNames)].join(" · "))+'</small></div>'+logs.map(([key,rows])=>{const player=data.resolvedPlayers?.find(item=>String(item.id)===String(key));const games=(rows||[]).slice(0,3).map(row=>(row.date?new Date(row.date).toLocaleDateString():"Recent game")+(row.opponent?" vs "+row.opponent:"")).join(" · ");return '<div class="prop-row"><div><b>'+esc(player?.name||key)+'</b><small>'+(rows||[]).length+' verified game records'+(games?" · "+esc(games):"")+'</small></div></div>';}).join(""):'<p class="muted">No recent player game logs were returned from the free ESPN roster scan.</p>';
 const resolutionHtml=(data.resolvedPlayers||[]).map(player=>'<div class="prop-row"><div><b>'+esc(player.query)+'</b><small>'+esc(player.status==="exact_match"?"Exact ESPN player match · "+player.displayName+" · ID "+player.id:player.status==="ambiguous_exact_matches"?"Multiple exact matches · manual review required":"No exact ESPN player match · game log not attached")+(player.matchCount?" · "+player.matchCount+" matches":"")+'</small></div></div>').join("");
 const errors=Object.entries(data.errors||{}).map(([key,value])=>key+": "+value).join(" · ");
 const schedules=Object.values(data.teamSchedules||{});
 const teamFormHtml=schedules.map(team=>{
  const recent=(team.games||[]).filter(game=>game.completed).slice(0,5);
  const streak=recent.length&&recent[0].outcome?(()=>{const outcome=recent[0].outcome;let count=0;for(const game of recent){if(game.outcome!==outcome)break;count++;}return outcome+count;})():"Unavailable";
  const scored=recent.map(game=>game.ownScore===null?NaN:Number(game.ownScore)).filter(Number.isFinite),allowed=recent.map(game=>game.opponentScore===null?NaN:Number(game.opponentScore)).filter(Number.isFinite);
  const averages=scored.length&&allowed.length?"Average points for/against (n="+Math.min(scored.length,allowed.length)+"): "+(scored.reduce((sum,value)=>sum+value,0)/scored.length).toFixed(1)+" / "+(allowed.reduce((sum,value)=>sum+value,0)/allowed.length).toFixed(1):"Recent points for/against unavailable.";
  const results=recent.length?'<div class="recent-results">'+recent.map(game=>'<span class="result-chip result-'+esc(game.outcome||"na")+'"><b>'+esc(game.outcome||"—")+'</b><span>'+esc(game.opponent)+'</span><small>'+esc(game.ownScore??"—")+'-'+esc(game.opponentScore??"—")+'</small></span>').join("")+'</div>':'<p class="muted">No completed games returned.</p>';
  return '<div class="team-form-card"><div class="team-form-head"><b>'+esc(team.teamName)+'</b><span>'+esc(team.recordSummary||"Record unavailable")+' · '+esc(streak)+'</span></div><p class="muted">'+esc(averages)+'</p>'+results+'</div>';
 }).join("");
 const headToHead=schedules.length>1?(schedules[0].games||[]).filter(row=>normalizePlayerName(row.opponent)===normalizePlayerName(schedules[1].teamName)&&row.completed):[];
 const h2hWins=headToHead.filter(row=>row.outcome==="W").length,h2hLosses=headToHead.filter(row=>row.outcome==="L").length,h2hTies=headToHead.filter(row=>row.outcome==="T").length;
 const historical=data.headToHead?.available?data.headToHead:null;
 const h2hLabel=historical?.scope==="last20"?"Head-to-head · last 20 seasons":"All-time head-to-head · ESPN series record";
 const h2hNote=historical?.scope==="last20"?"Computed from ESPN completed team schedules for "+(historical.period||"the last 20 seasons")+" ("+(historical.games||0)+" meetings); not an all-time franchise total.": "Historical team-series record returned by ESPN.";
 const headToHeadHtml=historical?(historical.summary||((historical.wins!==null&&historical.wins!==undefined&&historical.losses!==null&&historical.losses!==undefined)?historical.wins+" W – "+historical.losses+" L – "+(historical.ties??0)+" T":"ESPN returned a historical series record without a readable W-L-T summary.")):(headToHead.length?headToHead.slice(0,8).map(row=>(row.outcome||"—")+" vs "+row.opponent+" "+(row.ownScore??"—")+"-"+(row.opponentScore??"—")+" · "+new Date(row.date).toLocaleDateString()).join(" | "):"Historical record unavailable: ESPN did not return the team-series record.");
 const teamContextHtml=teamFormHtml?'<p class="eyebrow">RECENT TEAM FORM</p>'+teamFormHtml+(historical?'<div class="split"><span>'+h2hLabel+'</span><b>'+esc(headToHeadHtml)+'</b></div>':headToHead.length?'<div class="split"><span>Recent head-to-head · ESPN sample</span><b>'+h2hWins+' W – '+h2hLosses+' L – '+h2hTies+' T</b></div>':'<div class="split"><span>Head-to-head</span><b>Historical record unavailable</b></div>')+'<p class="muted">'+esc(headToHeadHtml)+'</p><p class="muted">'+(historical?h2hNote:'This is recent schedule coverage only; the historical series feed did not return a verified record.')+'</p>':'<p class="muted">Team schedules unavailable. Recent streak and head-to-head context remain unchecked.</p>';
 return '<div class="panel"><div class="itemtop"><div><p class="eyebrow">ESPN RESEARCH INPUTS</p><h2>Game context & availability</h2></div><span class="badge">'+(summaryOk&&injuryOk?"FEEDS RETURNED":"PARTIAL DATA")+'</span></div><div class="split"><span>Game summary</span><b>'+(summaryOk?"Received":"Unavailable")+'</b></div><div class="split"><span>League injury report</span><b>'+(injuryOk?"Received":"Unavailable")+'</b></div><div class="split"><span>Injury entries identified</span><b>'+injuries.length+'</b></div><div class="split"><span>Player logs returned</span><b>'+logs.length+'</b></div><p class="eyebrow">TEAM FORM & HEAD-TO-HEAD</p>'+teamContextHtml+'<p class="eyebrow">VENUE & WEATHER</p>'+weatherHtml+'<p class="eyebrow">INJURY & AVAILABILITY</p>'+injuryHtml+'<p class="eyebrow">PLAYER GAME LOG COVERAGE</p>'+logHtml+'<p class="eyebrow">LEAGUE NEWS & TEAM NEWS</p><div class="split"><span>ESPN league news</span><b>'+(data.researchSources?.leagueNews?.available?"Connected":"Unavailable")+'</b></div><div class="split"><span>ESPN team news</span><b>'+(data.researchSources?.teamNews?.available?"Connected":"Unavailable")+'</b></div><p class="muted">League and team-news results are attached to the same research packet as the completed-game player logs and injury report.</p><p class="muted">Source: ESPN public game summary, league news, team news, injury report and completed-game boxscores · Retrieved '+esc(data.observedAt||"timestamp unavailable")+'.</p>'+'<p class="eyebrow">PLAYER IDENTITY MATCHING</p>'+(resolutionHtml||'<p class="muted">No player names were sent for ESPN matching.</p>')+(errors?'<p class="muted">Feed errors: '+esc(errors)+'</p>':'')+'</div>';
}

function decidePick(index,decision){
 const pick=state.currentPicks[index],card=document.querySelector('[data-pick-card="'+index+'"]');
 if(!pick||!card)return;
 state.pickDecisions[index]=decision;
 const game=state.selected;
 if(typeof window!=="undefined"&&window.BettingAgency?.decideResearchPick)window.BettingAgency.decideResearchPick(pick,game,decision);
 const take=card.querySelector('[data-pick-action="take"]'),pass=card.querySelector('[data-pick-action="pass"]'),track=card.querySelector('[data-pick-action="track"]');
 if(decision==="take"){if(take)take.textContent="TAKEN ✓";if(pass)pass.hidden=true;if(track)track.hidden=false;const lineWrap=card.querySelector("[data-track-line-wrap]");if(lineWrap)lineWrap.hidden=false;card.classList.add("swipe-take");}
 else {state.pickDecisions[index]="pass";if(pass)pass.textContent="PASSED ✓";if(take)take.hidden=true;if(track)track.hidden=true;card.classList.add("swipe-pass");}
}
function trackSelectedPick(index){
 const pick=state.currentPicks[index],game=state.selected;
 if(!pick||!game||state.pickDecisions[index]!=="take")return;
 if(!pick.playerId){alert("ESPN could not confirm this player's identity, so live tracking is unavailable for this card.");return;}
 const api=typeof window!=="undefined"?window.BettingAgency:null;
 if(!api||typeof api.trackResearchPick!=="function"){alert("The pick tracker is not available in this browser session.");return;}
 const lineField=document.querySelector('[data-pick-line="'+index+'"]');
 if(!lineField||lineField.value.trim()===""||!Number.isFinite(Number(lineField.value))){alert("Enter the exact sportsbook line before keeping this pick for live tracking.");return;}
 const actualLine=Number(lineField.value);
 const saved=api.trackResearchPick({
  id:"pick-"+game.id+"-"+pick.playerId+"-"+String(pick.market||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,""),
  eventId:game.id,playerId:pick.playerId,sport:game.sport,player:pick.player,
  market:pick.market,side:pick.side,line:actualLine,target:actualLine,
  matchup:game.away.name+" at "+game.home.name,reason:pick.reason||"Top research-ranked recommendation."
 });
 if(saved){const card=document.querySelector('[data-pick-card="'+index+'"]');const button=card?.querySelector('[data-pick-action="track"]');if(button){button.textContent="TRACKED ✓";button.disabled=true;}const status=card?.querySelector("[data-track-status]");if(status)status.textContent="Saved in Live Tracking until this game is complete.";}
}
function liveStatFor(stats,market){
 const text=String(market||"").toLowerCase();
 if(text.includes("pra")||(text.includes("points")&&text.includes("rebounds")&&text.includes("assists")))return stats.points!==undefined&&stats.rebounds!==undefined&&stats.assists!==undefined?Number(stats.points)+Number(stats.rebounds)+Number(stats.assists):null;
 if(text.includes("reception"))return stats.receptions;
 if(text.includes("receiving")&&text.includes("yard"))return stats.receivingYards;
 if(text.includes("target"))return stats.targets;
 if(text.includes("rushing")&&text.includes("yard"))return stats.rushingYards;
 if(text.includes("rushing")&&text.includes("attempt"))return stats.rushingAttempts;
 if(text.includes("passing")&&text.includes("touchdown"))return stats.passingTouchdowns;
 if(text.includes("passing")&&text.includes("yard"))return stats.passingYards;
 if(text.includes("three")||text.includes("3pm"))return stats.threePointersMade;
 if(text.includes("rebound"))return stats.rebounds;
 if(text.includes("assist"))return stats.assists;
 if(text.includes("point")||text==="pts")return stats.points;
 return null;
}
async function refreshTrackedLive(){
 if(typeof localStorage==="undefined"||state.livePolling)return;
 let saved;try{saved=JSON.parse(localStorage.getItem("betting-agency-data-v1")||"{}");}catch{return;}
 const picks=(saved.research||[]).filter(item=>item.status==="tracked"||item.status==="live");
 const active=picks.filter(item=>state.events.some(game=>String(game.id)===String(item.eventId)&&(game.status==="live"||game.status==="completed")));
 if(!active.length)return;
 // Record the official game state before requesting player stats. A failed or delayed
 // boxscore request must not leave a completed game looking like it is still in progress.
 for(const item of active){
  const game=state.events.find(row=>String(row.id)===String(item.eventId));
  if(game){item.gameStatus=game.status;if(game.status==="live")item.status="live";}
 }
 state.livePolling=true;
 try{
  const groups=new Map();
  for(const item of active){const key=item.sport+"|"+item.eventId;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
  for(const [key,items] of groups){
   const [sport,event]=key.split("|"),ids=items.map(item=>item.playerId).filter(Boolean);
   if(!ids.length)continue;
   const response=await fetch("/api/live/player-stats?sport="+encodeURIComponent(sport)+"&event="+encodeURIComponent(event)+"&players="+ids.join(","),{cache:"no-store"});
   if(!response.ok)continue;
   const body=await response.json();
   for(const item of items){
    const stats=body.statsByPlayer?.[String(item.playerId)]||{};
    const value=liveStatFor(stats,item.market);
    if(value!==null&&value!==undefined){item.currentStat=value;item.finalStatVerified=true;}else item.finalStatVerified=false;
    const game=state.events.find(row=>String(row.id)===String(item.eventId));
    if(game){item.gameStatus=game.status;if(game.status==="live")item.status="live";}
    item.currentStatAt=body.observedAt||new Date().toISOString();
    if(item.gameStatus==="completed"&&item.finalStatVerified){
     const line=Number(item.line??item.target);
     const actual=Number(item.currentStat);
     if(Number.isFinite(line)&&Number.isFinite(actual)){
      item.status="settled";
      const side=String(item.side||"").toUpperCase();
      item.result=actual===line?"push":(side==="OVER"?actual>line:actual<line)?"won":"lost";
      item.settledAt=item.settledAt||new Date().toISOString();
      item.settlementSource="ESPN final boxscore";
      saved.recommendations=Array.isArray(saved.recommendations)?saved.recommendations:[];
      let recommendation=saved.recommendations.find(row=>row.researchId===item.id);
      if(!recommendation){
       recommendation={id:"settled-"+item.id,researchId:item.id,subject:item.subject,market:item.market,side:item.side,line:String(item.line??line),createdAt:item.createdAt||item.settledAt};
       saved.recommendations.push(recommendation);
      }
      recommendation.status=item.result;
      recommendation.settledAt=item.settledAt;
      recommendation.settlementSource="ESPN final boxscore";
      recommendation.subject=recommendation.subject||item.subject;
      recommendation.market=recommendation.market||item.market;
      recommendation.side=item.side;
      recommendation.line=String(item.line??line);
      recommendation.playerPhoto=recommendation.playerPhoto||item.playerPhoto;
      recommendation.teamLogo=recommendation.teamLogo||item.teamLogo;
      recommendation.recordingStatus="Recorded";
      recommendation.book=recommendation.book||"Recorded in Betting Agency";
      recommendation.odds=recommendation.odds||"Not supplied";
      recommendation.actualStat=actual;
     }
    }
   }
  }
  localStorage.setItem("betting-agency-data-v1",JSON.stringify(saved));
  const api=typeof window!=="undefined"?window.BettingAgency:null;if(api?.refresh)api.refresh();
 }catch(error){
  // Preserve the known game completion state even when the live player-stats feed fails.
  try{localStorage.setItem("betting-agency-data-v1",JSON.stringify(saved));const api=typeof window!=="undefined"?window.BettingAgency:null;if(api?.refresh)api.refresh();}catch{}
 }
 finally{state.livePolling=false;}
}
function marketMetric(stats,market,sport){
 const text=String(market||"").toLowerCase().replace(/[_-]+/g," ");
 const get=keys=>{
  for(const key of keys){const value=stats[key];if(value!==undefined&&value!==null&&value!==""&&Number.isFinite(Number(value)))return Number(value);}
  const normalized=keys.map(key=>String(key).toLowerCase().split(".").pop().replace(/[^a-z0-9]/g,""));
  for(const [name,value] of Object.entries(stats||{})){const tail=String(name).toLowerCase().split(".").pop().replace(/[^a-z0-9]/g,"");if(normalized.includes(tail)&&value!==""&&value!==null&&Number.isFinite(Number(value)))return Number(value);}
  return null;
 };
 const p=get(["general.points","points","PTS","scoring.points"]),r=get(["general.rebounds","rebounds","totalRebounds","REB"]),a=get(["general.assists","assists","AST"]);
 if(text.includes("pra")||(text.includes("points")&&text.includes("rebounds")&&text.includes("assists")))return p===null||r===null||a===null?null:p+r+a;
 if(text.includes("points")&&text.includes("rebounds")&&!text.includes("assists"))return p===null||r===null?null:p+r;
 if(text.includes("points")&&text.includes("assists")&&!text.includes("rebounds"))return p===null||a===null?null:p+a;
 if(text.includes("rebounds")&&text.includes("assists")&&!text.includes("points"))return r===null||a===null?null:r+a;
 const aliases=text.includes("rushing")&&text.includes("yard")?["rushing.rushingYards","rushingYards","rushing.YDS"]:
  text.includes("receiving")&&text.includes("yard")?["receiving.receivingYards","receivingYards","receiving.YDS"]:
  (text.includes("reception")||text==="rec")?["receiving.receptions","receptions","receiving.REC","REC"]:
  text.includes("target")?["receiving.targets","targets","receiving.TGT","TGT"]:
  text.includes("passing")&&text.includes("yard")?["passing.passingYards","passingYards","passing.YDS"]:
  text.includes("passing")&&text.includes("touchdown")?["passing.passingTouchdowns","passingTouchdowns","passing.TD"]:
  text.includes("rushing")&&text.includes("touchdown")?["rushing.rushingTouchdowns","rushingTouchdowns","rushing.TD"]:
  text.includes("completion")?["passing.completions","completions","passing.CMP","CMP"]:
  text.includes("passing")&&text.includes("attempt")?["passing.passingAttempts","passingAttempts","passing.ATT","ATT"]:
  text.includes("rushing")&&text.includes("attempt")?["rushing.rushingAttempts","rushingAttempts","rushing.CAR","CAR"]:
  text.includes("points")||text==="pts"?["general.points","points","PTS"]:
  text.includes("rebound")||text==="reb"?["general.rebounds","rebounds","REB"]:
  text.includes("assist")||text==="ast"?["general.assists","assists","AST"]:
  text.includes("steal")?["general.steals","defensive.steals","steals","STL"]:
  text.includes("block")?["general.blocks","defensive.blocks","blocks","BLK"]:
  text.includes("three")||text.includes("3 pointer")||text.includes("3pm")?["general.threePointFieldGoalsMade","offensive.threePointFieldGoalsMade","threePointFieldGoalsMade","threePointersMade","FG3M","3PT","3PM"]:
  [];
 for(const key of aliases){const value=get([key]);if(value!==null)return value;}
 return null;
}
function buildFreeResearchPicks(data,game){
 const markets=(game.sport==="nba"||game.sport==="ncaab")?["points","rebounds","assists","three pointers made","points rebounds assists","points + rebounds","points + assists","rebounds + assists","steals","blocks"]:["passing yards","passing touchdowns","rushing yards","rushing attempts","receiving yards","receptions","targets"];
 const candidates=[];
 for(const player of data?.resolvedPlayers||[]){
  if(player.status!=="exact_match"||!player.id)continue;
  const rows=recentGameRows(data.playerGameLogs?.[player.id]||[]).slice(0,5);
  if(rows.length<3)continue;
  for(const market of markets){
   const sample=rows.map(row=>({row,value:marketMetric(row.stats||{},market,game.sport)})).filter(item=>item.value!==null);
   if(sample.length<4)continue;
   const values=sample.map(item=>item.value),average=values.reduce((sum,value)=>sum+value,0)/values.length;
   const recent=values.slice(0,Math.min(3,values.length)),older=values.slice(3);
   const recentAverage=recent.reduce((sum,value)=>sum+value,0)/recent.length;
   const olderAverage=older.length?older.reduce((sum,value)=>sum+value,0)/older.length:average;
   const side=recentAverage>=olderAverage?"OVER":"UNDER";
   const median=[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
   const sorted=[...values].sort((a,b)=>a-b);const threshold=side==="OVER"?sorted[Math.floor((sorted.length-1)*.2)]-0.5:sorted[Math.ceil((sorted.length-1)*.8)]+0.5;const target=Math.max(0,Math.round(threshold*2)/2);
   const hits=values.filter(value=>side==="OVER"?value>target:value<target).length;
   const variance=values.reduce((sum,value)=>sum+Math.pow(value-average,2),0)/values.length;
   const stability=1/(1+Math.sqrt(variance));
   const trend=Math.abs(recentAverage-olderAverage);
   const score=(hits/values.length)*3+stability+Math.min(trend/Math.max(average,1),1);
   const clearsConservativeGate=Boolean(pickPolicy&&pickPolicy.isConservativeCandidate({side,line:target,projection:average,hits,total:values.length}));
   candidates.push({player:player.displayName,market,side,target,average,projection:average,hits,total:values.length,score,trend,clearsConservativeGate});
  }
 }
 candidates.sort((a,b)=>b.score-a.score);
 const chosen=[],seen=new Set();
 for(const item of candidates){if(seen.has(item.player))continue;chosen.push(item);seen.add(item.player);if(chosen.length===30)break;}
 return chosen;
}
function providerPropCandidates(data,game,propBody){
 if(!propBody||propBody.sampleMode||!Array.isArray(propBody.data))return [];
 const result=[];
 for(const row of propBody.data){
  const player=String(row.player||row.player_name||row.participant||row.name||"").trim();
  const market=String(row.stat||row.market||row.market_name||row.prop_type||"").trim();
  const line=Number(row.line??row.point);
  if(!player||!market||!Number.isFinite(line))continue;
  const exact=(data.resolvedPlayers||[]).find(item=>item.status==="exact_match"&&normalizePlayerName(item.displayName||item.name)===normalizePlayerName(player));
  if(!exact?.id)continue;
  const logs=(data.playerGameLogs?.[String(exact.id)]||[]).slice().sort((a,b)=>Date.parse(b.date||0)-Date.parse(a.date||0)).slice(0,8);
  const values=logs.map(item=>marketMetric(item.stats||{},market,game.sport)).filter(value=>value!==null&&Number.isFinite(value));
  if(values.length<4)continue;
  const average=values.reduce((sum,value)=>sum+value,0)/values.length;
  const side=average>line?"OVER":average<line?"UNDER":"";
  if(!side)continue;
  const rawPrice=side==="OVER"?(row.over_american??row.over_odds??row.over_price):(row.under_american??row.under_odds??row.under_price);
  const odds=parseAmericanPrice(rawPrice);
  if(!pickPolicy?.isPreferredPrice(odds))continue;
  result.push({player,playerId:String(exact.id),market,side,target:line,line,price:String(odds),odds:String(odds),sportsbook:row.sportsbook||row.book||"Sportsbook feed",actualBookLine:true,source:propBody.source||"Current sportsbook player-prop feed"});
 }
 return result;
}
function playerRoleEvidence(rows,game,pick){
 const statsValue=(stats,keys)=>{
  for(const [key,value] of Object.entries(stats||{})){
   const tail=String(key).toLowerCase().split(".").pop().replace(/[^a-z0-9]/g,"");
   if(!keys.includes(tail))continue;
   if(typeof value==="string"&&/^\\d{1,2}:\\d{2}$/.test(value)){const [m,s]=value.split(":").map(Number);return m+s/60;}
   const n=Number(value);if(Number.isFinite(n))return n;
  }
  return null;
 };
 const recent=rows.slice(0,5);
 if(game.sport==="nba"||game.sport==="ncaab"){
  const mins=recent.map(row=>statsValue(row.stats,["min","minutes","minutesplayed","mins"])).filter(value=>value!==null);
  const average=mins.length?mins.reduce((a,b)=>a+b,0)/mins.length:0;
  const floor=game.sport==="nba"?22:20;
  return {eligible:mins.length>=4&&average>=floor&&mins.filter(value=>value>=12).length>=4,summary:mins.length?average.toFixed(1)+" average minutes across "+mins.length+" recent appearances":"No verified minutes data"};
 }
 const position=String(pick.position||"").toUpperCase();
 const attempts=recent.map(row=>statsValue(row.stats,["rushingattempts","rushattempts","car"])).filter(value=>value!==null);
 const targets=recent.map(row=>statsValue(row.stats,["targets","tgt"])).filter(value=>value!==null);
 const catches=recent.map(row=>statsValue(row.stats,["receptions","rec"])).filter(value=>value!==null);
 const passes=recent.map(row=>statsValue(row.stats,["passingattempts","passattempts","att"])).filter(value=>value!==null);
 const avg=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:0;
 let eligible=false,summary="Insufficient verified role/opportunity data";
 if(position==="QB"||String(pick.market).toLowerCase().includes("passing")){eligible=avg(passes)>=18;summary=avg(passes).toFixed(1)+" pass attempts per game";}
 else if(position==="RB"||String(pick.market).toLowerCase().includes("rushing")){eligible=avg(attempts)>=8;summary=avg(attempts).toFixed(1)+" carries per game";}
 else {eligible=avg(targets)>=4||avg(catches)>=3;summary=avg(targets).toFixed(1)+" targets per game";}
 return {eligible,summary};
}
function renderFreeResearchPicks(data,game,propBody){
 const candidates=providerPropCandidates(data,game,propBody);
 const seenPlayers=new Set(),now=Date.now(),observedAt=Date.parse(data.observedAt||data.fetchedAt||"");
 const freshEvidence=Number.isFinite(observedAt)&&observedAt<=now+5*60*1000&&now-observedAt<=12*60*60*1000;
 const completedTeamSchedules=Object.values(data.teamSchedules||{}).filter(team=>Array.isArray(team.games)&&team.games.some(row=>row.completed)).length;
 const matchupContext=completedTeamSchedules>=2||data.headToHead?.available===true;
 const currentNewsContext=Boolean(data.researchSources?.leagueNews?.available||data.researchSources?.teamNews?.available);
 const completeCoverage=Boolean(data.coverage?.gameSummary&&data.coverage?.injuries&&data.researchSources?.espn?.available&&matchupContext&&currentNewsContext);
 const injuryRows=collectInjuries(data.injuries);
 const verifiedCandidates=candidates.map(pick=>{
  const playerKey=normalizePlayerName(pick.player);
  const exact=(data.resolvedPlayers||[]).find(player=>player.status==="exact_match"&&normalizePlayerName(player.displayName||player.name)===playerKey);
  const playerId=String(pick.playerId||exact?.id||"");
  const allRows=playerId?(Array.isArray(data.playerGameLogs?.[playerId])?data.playerGameLogs[playerId]:[]).filter(row=>{const stamp=Date.parse(row.date||"");return Number.isFinite(stamp)&&stamp<=Date.now()+24*60*60*1000;}).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)):[];
  const rows=allRows.slice(0,8);
  const values=rows.map(row=>marketMetric(row.stats||{},pick.market,game.sport)).filter(value=>value!==null&&Number.isFinite(value));
  const target=Number(pick.target),side=String(pick.side||"").toUpperCase();
  const hits=values.filter(value=>side==="OVER"?value>target:value<target).length;
  const average=values.length?values.reduce((sum,value)=>sum+value,0)/values.length:NaN;
  const injury=injuryRows.find(item=>normalizePlayerName(item.name)===playerKey);
  const injuryStatus=String(injury?.status||pick.injuryStatus||"");
  const injuryFlag=/out|doubtful|questionable|day.to.day|inactive|injured|suspended/i.test(injuryStatus);
  const rosterRole=(data.autoRosterPlayers||[]).find(player=>String(player.id)===playerId);
  const roleEvidence=playerRoleEvidence(rows,game,{...pick,position:rosterRole?.position});
  const verified=Boolean(pick.actualBookLine&&pickPolicy?.isPreferredPrice(pick.price)&&roleEvidence.eligible&&completeCoverage&&freshEvidence&&exact&&playerId&&values.length>=4&&Number.isFinite(target)&&target>=0&&(side==="OVER"||side==="UNDER")&&!injuryFlag&&(pick.availability===undefined||pick.availability==="CLEAR"));
  const rosterMatch=(data.autoRosterPlayers||[]).find(player=>String(player.id)===playerId);
  const matchedTeamId=String(pick.teamId||exact?.teamId||rosterMatch?.teamId||"");
  const playerIsHome=matchedTeamId?String(game.home?.id)===matchedTeamId:null;
  const opposingTeam=matchedTeamId?String(playerIsHome?game.away?.name:game.home?.name||""):"";
  const opposingAbbreviation=matchedTeamId?String(playerIsHome?game.away?.abbreviation:game.home?.abbreviation||""):"";
  const opponent=opposingTeam;
  const opponentAliases=[opposingTeam,opposingAbbreviation].filter(Boolean).map(normalizePlayerName);
  const matchupRows=allRows.map(row=>({...row,marketValue:marketMetric(row.stats||{},pick.market,game.sport)})).filter(row=>row.completed!==false&&row.marketValue!==null&&Number.isFinite(row.marketValue)&&opponentAliases.some(alias=>{const candidate=normalizePlayerName(row.opponent||row.opponentAbbreviation||"");return alias&&candidate&&(candidate.includes(alias)||alias.includes(candidate));})).slice(0,5);
  return {...pick,playerId,average,projection:average,hits,total:values.length,values,gameRows:rows.map(row=>({...row,marketValue:marketMetric(row.stats||{},pick.market,game.sport)})).filter(row=>row.marketValue!==null&&Number.isFinite(row.marketValue)),headToHeadRows:matchupRows,opponent,source:"ESPN player game logs · exact athlete ID "+(playerId||"unmatched"),availability:verified?"CLEAR":"UNVERIFIED",injuryStatus:injuryStatus||"No red-flag status in current ESPN injury report",reason:values.length?("Current sportsbook line "+target+" at "+pick.price+"; "+hits+"/"+values.length+" recent games cleared "+side+"; average "+average.toFixed(1)+". Established role: "+roleEvidence.summary+"."):pick.reason,roleEvidence:roleEvidence.summary,traceableEvidence:verified};
 });
 const picks=verifiedCandidates.filter(pick=>{
  const playerKey=normalizePlayerName(pick.player);
  const strong=pick.traceableEvidence&&pick.actualBookLine&&pickPolicy?.isPreferredPrice(pick.price)&&pickPolicy.isConservativeCandidate({side:pick.side,line:pick.target,projection:pick.average,hits:pick.hits,total:pick.total});
  if(!strong||!playerKey||seenPlayers.has(playerKey))return false;
  seenPlayers.add(playerKey);return true;
 });
 // Only fully qualified candidates enter the recommendation board.
 // Failed, incomplete, or unverified candidates are excluded rather than queued for manual review.
 const candidateQueue=picks.slice(0,3).map(pick=>({...pick,initialStatus:"unverified"}));
 state.currentPicks=candidateQueue.map(pick=>{
  const rosterPlayer=(data.autoRosterPlayers||[]).find(player=>String(player.id)===String(pick.playerId||"")||normalizePlayerName(player.displayName||player.fullName||player.name||"")===normalizePlayerName(pick.player));
  const playerId=String(pick.playerId||(data.resolvedPlayers||[]).find(p=>p.status==="exact_match"&&normalizePlayerName(p.displayName)===normalizePlayerName(pick.player))?.id||rosterPlayer?.id||"");
  const teamId=String(pick.teamId||rosterPlayer?.teamId||"");
  const team=(String(game.home?.id)===teamId?game.home:String(game.away?.id)===teamId?game.away:null)||{};
  const gameRows=recentGameRows(data.playerGameLogs?.[playerId]||[]).map(row=>({date:row.date,opponent:row.opponent||row.opponentAbbreviation||"",value:marketMetric(row.stats||{},pick.market,game.sport)})).filter(row=>row.value!==null).slice(0,8);
  const code=String(team.abbreviation||"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const teamLogo=team.logo||team.logos?.[0]?.href||(code?"https://a.espncdn.com/i/teamlogos/"+(game.sport==="nba"?"nba":game.sport==="ncaab"?"mens-college-basketball":game.sport==="ncaaf"?"college-football":"nfl")+"/500/"+code+".png":"");
  return {...pick,playerId:playerId||null,teamId:teamId||null,teamName:team.displayName||team.name||team.abbreviation||"",teamLogo,playerPhoto:playerId?"https://a.espncdn.com/i/headshots/"+(game.sport==="nba"?"nba":game.sport==="ncaab"?"mens-college-basketball":game.sport==="ncaaf"?"college-football":"nfl")+"/players/full/"+playerId+".png":"",gameRows};
 });
 state.pickDecisions={};
 if(typeof window!=="undefined"&&window.BettingAgency?.seedResearchPicks)window.BettingAgency.seedResearchPicks(state.currentPicks,game,data);
 const sources=data.researchSources||{};
 if(!picks.length){
  const espn=sources.espn?.available?"ESPN connected":"ESPN unavailable";
  const search=sources.leagueNews?.available?"ESPN league news connected":"ESPN league news unavailable";
  const news=sources.teamNews?.available?"Team news connected":"Team news unavailable";
  const nflverse=sources.nflverse?.available?"NFLverse connected":(sources.nflverse?.error||"NFLverse unavailable");
  return '<div class="notice"><b>NOT ENOUGH VERIFIED PLAYER DATA</b><p>The research engines ran, but no player/market combination cleared the conservative minimum sample, 80% hit-rate, and projection rules. The page will not fill the top-three board with weak recommendations. '+esc(espn)+' · '+esc(search)+' · '+esc(news)+' · '+esc(nflverse)+'. The page will not invent players, stats, or sportsbook lines.</p></div>';
 }
 const sourceNames=[sources.espn?.available?"ESPN game, injury and player-stat feed":null,sources.leagueNews?.available?"ESPN league news":null,sources.teamNews?.available?"ESPN team news":null,sources.nflverse?.available?"NFLverse independent weekly player-stat feed":null].filter(Boolean);
 const cards=picks.slice(0,3).map((pick,index)=>{
  const matchedPlayer=(data.resolvedPlayers||[]).find(player=>player.status==="exact_match"&&normalizePlayerName(player.displayName||player.name)===normalizePlayerName(pick.player));
  const rosterPlayer=(data.autoRosterPlayers||[]).find(player=>String(player.id)===String(pick.playerId||"")||normalizePlayerName(player.displayName||player.fullName||player.name||player.athlete?.displayName||player.athlete?.fullName||player.athlete?.name)===normalizePlayerName(pick.player));
  const athleteId=String(pick.playerId||matchedPlayer?.id||rosterPlayer?.id||rosterPlayer?.athlete?.id||"").replace(/[^0-9]/g,"");
  const rosterTeamId=String(pick.teamId||rosterPlayer?.teamId||"");
  const team=(rosterTeamId&&String(game.home?.id)===rosterTeamId?game.home:rosterTeamId&&String(game.away?.id)===rosterTeamId?game.away:null)||matchedPlayer?.team||rosterPlayer?.team||rosterPlayer?.athlete?.team||pick.team||{};
  const teamCode=String(team.abbreviation||team.shortDisplayName||team.shortName||"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const teamLogo=team.logo||team.logos?.[0]?.href||(teamCode?"https://a.espncdn.com/i/teamlogos/"+(game.sport==="nba"?"nba":game.sport==="ncaab"?"mens-college-basketball":game.sport==="ncaaf"?"college-football":"nfl")+"/500/"+teamCode+".png":"");
  const playerPhoto=athleteId?"https://a.espncdn.com/i/headshots/"+(game.sport==="nba"?"nba":game.sport==="ncaab"?"mens-college-basketball":game.sport==="ncaaf"?"college-football":"nfl")+"/players/full/"+athleteId+".png":"";
  const playerTeam=team.displayName||team.name||team.abbreviation||"PLAYER PROFILE";
  const take=(pick.availability===undefined||pick.availability==="CLEAR")&&pick.hits>=Math.ceil(pick.total*.8);
  const status="RECOMMENDED";
  const source=pick.source||"ESPN recent player game logs";
  const targetRule=pick.side==="OVER"?"Only take if the sportsbook line is at or below "+pick.target+".":"Only take if the sportsbook line is at or above "+pick.target+".";
  const opponents=Array.isArray(pick.opponents)&&pick.opponents.length?" · Opponents: "+pick.opponents.join(", "):"";
  const availability=pick.injuryStatus?" · Injury status: "+pick.injuryStatus:"";
  const matchupRows=Array.isArray(pick.headToHeadRows)?pick.headToHeadRows:[];
  const matchupHtml=matchupRows.length?'<div class="research-evidence"><b>LAST '+matchupRows.length+' HEAD-TO-HEAD GAMES VS '+esc(pick.opponent||"OPPONENT")+'</b>'+matchupRows.map(row=>'<span>'+esc(row.date?new Date(row.date).toLocaleDateString():"Date unavailable")+' · '+esc(row.marketValue)+' '+esc(marketLabel(pick.market))+' · '+esc(row.opponent||row.opponentAbbreviation||pick.opponent)+'</span>').join("")+'</div>':'<div class="research-evidence"><b>HEAD-TO-HEAD HISTORY</b><span>ESPN did not return verified player boxscores against '+esc(pick.opponent||"this opponent")+'. No historical values are guessed.</span></div>';
  const recentRows=(pick.gameRows||[]).slice(0,5);
  const recentHtml=recentRows.length?'<div class="research-evidence"><b>LAST '+recentRows.length+' GAMES · '+esc(marketLabel(pick.market))+'</b>'+recentRows.map(row=>'<span>'+esc(row.date?new Date(row.date).toLocaleDateString():"Date unavailable")+' · '+esc(row.marketValue)+' · '+esc(row.opponent||"Opponent unavailable")+'</span>').join("")+'</div>':'<div class="research-evidence"><b>RECENT FORM</b><span>No usable game-by-game results were returned.</span></div>';
  const misses=recentRows.filter(row=>pick.side==="OVER"?row.marketValue<=pick.target:row.marketValue>=pick.target);
  const matchupMisses=matchupRows.filter(row=>pick.side==="OVER"?row.marketValue<=pick.target:row.marketValue>=pick.target);
  const recentRisk=misses.length?misses.length+' of the last '+recentRows.length+' displayed games did not clear this research threshold.':'All displayed recent games cleared this research threshold.';
  const matchupRisk=matchupRows.length?' In the last '+matchupRows.length+' verified games against this opponent, '+matchupMisses.length+' did not clear it.':' No verified player-versus-opponent sample was returned.';
  const riskText=recentRisk+matchupRisk+' Watch for reduced minutes or role, foul trouble, fewer opportunities, blowout game script and late availability news.';
  const lineText=pick.side+" "+pick.target+" at "+pick.price+" · "+(pick.sportsbook||"sportsbook feed")+". This is the listed market line, not a generated threshold.";
  const evidenceHtml='<details class="pick-research-details"><summary>RESEARCH · WHY THIS PICK?</summary><div class="pick-research-body"><p><b>Why it qualifies</b><br>'+esc(pick.reason||"No written explanation was returned.")+'</p>'+recentHtml+matchupHtml+'<div class="research-evidence"><b>GAME CONTEXT & AVAILABILITY</b><span>'+esc(game.away.name+" at "+game.home.name)+' · '+esc(gameDetail(game))+'</span><span>Game summary: '+(data.coverage?.gameSummary?"received":"unavailable")+' · Injury feed: '+(data.coverage?.injuries?"received":"unavailable")+' · Player status: '+esc(pick.injuryStatus||"not confirmed")+'</span></div><div class="research-evidence"><b>WHAT COULD GO WRONG</b><span>'+esc(riskText)+'</span><span>'+esc(availability||"Current player availability was not independently confirmed.")+'</span></div><div class="research-evidence"><b>VERIFIED SPORTSBOOK LINE</b><span>'+esc(lineText)+' Confirm the exact player, market, line, price and sportsbook in the book before taking it.</span></div><div class="research-evidence"><b>RESEARCH FEED COVERAGE</b><span>ESPN league news: '+(data.researchSources?.leagueNews?.available?"connected":"unavailable")+' · ESPN team news: '+(data.researchSources?.teamNews?.available?"connected":"unavailable")+' · These are feed-availability checks, not proof of a particular news report.</span></div><div class="research-evidence"><b>DATA SOURCE</b><span>'+esc(source)+' · Retrieved '+esc(data.observedAt||"timestamp unavailable")+'</span></div></div></details>';
  return '<article class="research-pick" data-pick-card="'+index+'"><div class="pick-player-hero" style="--team-logo:url(&quot;'+esc(teamLogo)+'&quot;)">'+(playerPhoto?'<img class="pick-player-photo" src="'+esc(playerPhoto)+'" alt="'+esc(pick.player)+'" loading="lazy" onerror="this.style.display=\'none\'">':'<div class="pick-player-photo-fallback">🏀</div>')+'<div class="pick-player-meta"><span class="pick-number">PICK '+(index+1)+'</span><h3>'+esc(pick.player)+'</h3><span class="pick-player-team">'+esc(playerTeam)+'</span></div></div><div class="pick-heading"><span class="pick-market">'+esc(marketLabel(pick.market))+'</span></div><div class="pick-target">'+esc(pick.side)+' '+esc(pick.target)+' <small>live provider line · '+esc(pick.price)+' · '+esc(pick.sportsbook||"sportsbook")+'</small></div><div class="pick-stats"><span><b>'+Number(pick.average).toFixed(1)+'</b><small>Recent avg</small></span><span><b>'+pick.hits+'/'+pick.total+'</b><small>Cleared threshold</small></span><span><b>'+esc((pick.values||[]).join(" · "))+'</b><small>Recent game logs</small></span></div><p class="pick-reason">'+esc(pick.reason||("Recent trend: "+(pick.trend>=0?"up":"down")+"; sample average "+Number(pick.average).toFixed(1)+"."))+'</p><p class="pick-caution">'+esc(targetRule)+esc(availability)+esc(opponents)+'</p><p class="muted">Source: '+esc(source)+' · '+esc(pick.roleEvidence||"Role usage verified")+'</p><label class="track-line-label" data-track-line-wrap="'+index+'" hidden>Actual sportsbook line<input type="number" step="0.5" data-pick-line="'+index+'" placeholder="Enter exact book line" value=""></label><div class="pick-actions"><button class="take-action" data-pick-action="take" data-pick-index="'+index+'">TAKE</button><button class="pass-action" data-pick-action="pass" data-pick-index="'+index+'">PASS</button><button class="track-action" data-pick-action="track" data-pick-index="'+index+'" hidden>KEEP TRACK</button></div>'+evidenceHtml+'</article>';
 }).join("");
 return '<div class="pick-intro"><b>CONSERVATIVE RESEARCH SHORTLIST</b><p>These are research candidates, not final bets. Scroll horizontally through picks 1, 2 and 3 (or fewer when fewer qualify). The exact sportsbook price must also be verified between -120 and -150 before a prop can clear the recommendation board. Lines must stay on the favorable side of the player projection and clear at least 80% of the recent sample. No forced third pick.</p><p class="muted">Research engines: '+esc(sourceNames.join(" + ")||"ESPN public data")+'. No paid props feed or invented odds.</p></div><div class="research-picks">'+cards+'</div>';
}
function playerFormHtml(prop,researchData){
 if(!researchData)return '<small>Recent form unavailable: ESPN research feed did not return.</small>';
 const name=prop.player||prop.player_name||prop.participant||prop.name||"";
 const match=(researchData.resolvedPlayers||[]).find(p=>p.status==="exact_match"&&normalizePlayerName(p.query)===normalizePlayerName(name));
 if(!match)return '<small>Recent form unavailable: player identity was not matched exactly by ESPN.</small>';
 const rows=researchData.playerGameLogs?.[match.id]||[];
 if(!rows.length)return '<small>Recent form unavailable: no dated ESPN game-log rows were returned.</small>';
 const market=prop.stat||prop.market||prop.market_name||prop.prop_type||"";
 const values=recentGameRows(rows).map(row=>({row,value:marketMetric(row.stats||{},market,prop.sport||"")})).filter(item=>item.value!==null).slice(0,5);
 if(!values.length)return '<small>ESPN game log is linked, but this market statistic was not found in the returned game-log categories.</small>';
 const line=Number(prop.line??prop.point),average=values.reduce((sum,item)=>sum+item.value,0)/values.length;
 const hitCount=Number.isFinite(line)?values.filter(item=>item.value>line).length:null;
 const results=values.map(item=>esc(item.value)+(item.row.opponent?" vs "+esc(item.row.opponent):"")+(item.row.date?" · "+esc(new Date(item.row.date).toLocaleDateString()):"")).join(" | ");
 return '<small>Last '+values.length+' games: '+results+'</small><small>Recent average: '+average.toFixed(1)+(hitCount===null?"":" · Above this line in "+hitCount+"/"+values.length+" games")+'. Historical sample only — not a prediction or pick signal.</small>';
}
function normalizePlayerName(value){return String(value||"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();}
function recentGameRows(rows){
 const now=Date.now(),maxAge=45*24*60*60*1000;
 return (Array.isArray(rows)?rows:[]).filter(row=>{
  const stamp=Date.parse(row.date||"");
  return Number.isFinite(stamp)&&stamp<=now+24*60*60*1000&&stamp>=now-maxAge;
 }).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
}
function opportunityMetric(stats,market){
 const text=String(market||"").toLowerCase().replace(/[_-]+/g," ");
 if(text.includes("reception")||text.includes("receiving")||text.includes("target"))return marketMetric(stats,"targets");
 if(text.includes("rushing"))return marketMetric(stats,"rushing attempts");
 if(text.includes("passing"))return marketMetric(stats,"passing attempts");
 return null;
}
function evaluateProp(prop,researchData){
 const name=prop.player||prop.player_name||prop.participant||prop.name||"";
 const match=(researchData?.resolvedPlayers||[]).find(p=>p.status==="exact_match"&&normalizePlayerName(p.query)===normalizePlayerName(name));
 if(!match)return {state:"unknown",reason:"Player identity is not confirmed by an exact ESPN match."};
 const rows=researchData?.playerGameLogs?.[match.id]||[];
 const market=prop.stat||prop.market||prop.market_name||prop.prop_type||"";
 if(!researchData?.coverage?.gameSummary||!researchData?.coverage?.injuries)return {state:"unknown",reason:"The game-summary or league injury feed is missing. Availability and matchup context cannot clear the research gate."};
 const injury=collectInjuries(researchData?.injuries).find(item=>normalizePlayerName(item.name)===normalizePlayerName(name));
 if(injury){
  const status=String(injury.status||"").toLowerCase();
  if(/out|inactive|injured reserve|\bir\b|suspend/.test(status))return {state:"blocked",reason:"ESPN's injury report lists "+injury.name+" as "+injury.status+"."};
  if(/questionable|doubtful|probable|day.to.day/.test(status))return {state:"caution",reason:"ESPN lists "+injury.name+" as "+injury.status+"; availability is not secure."};
 }
 const recentRows=recentGameRows(rows);
 const sample=recentRows.map(row=>({row,value:marketMetric(row.stats||{},market,prop.sport||""),opportunity:opportunityMetric(row.stats||{},market)})).filter(item=>item.value!==null).slice(0,5);
 const values=sample.map(item=>item.value),line=Number(prop.line??prop.point);
 const needsOpportunity=/reception|receiving|rushing|passing/i.test(market);
 const opportunityValues=needsOpportunity?sample.filter(item=>item.opportunity!==null).map(item=>item.opportunity):[];
 if(!Number.isFinite(line)||!values.length)return {state:"unknown",reason:"The exact market line or matching player statistics are missing."};
 if(values.length<4)return {state:"unknown",reason:"Only "+values.length+" usable recent game-log results were found; at least four are required."};
 if(needsOpportunity&&opportunityValues.length<4)return {state:"unknown",reason:"Recent results were found, but fewer than four matching opportunity records (targets or attempts) were returned."};
 const average=values.reduce((sum,value)=>sum+value,0)/values.length;
 const opportunityAverage=opportunityValues.length?opportunityValues.reduce((sum,value)=>sum+value,0)/opportunityValues.length:null;
 const overHits=values.filter(value=>value>line).length,underHits=values.filter(value=>value<line).length;
 const sampleText=values.map(value=>String(value)).join(", ");
 const opportunityLabel=/reception|receiving/i.test(market)?"targets":/rushing/i.test(market)?"rushing attempts":/passing/i.test(market)?"passing attempts":"opportunities";
 const opportunityText=opportunityAverage===null?"":" Average "+opportunityLabel+": "+opportunityAverage.toFixed(1)+".";
 if(overHits>=4&&average>line)return {state:"lean_over",side:"OVER",average,hits:overHits,opposingHits:underHits,total:values.length,values,sampleRows:sample.map(item=>({date:item.row.date,opponent:item.row.opponent||item.row.opponentAbbreviation||"Opponent unavailable",value:item.value,opportunity:item.opportunity})),opportunityAverage,opportunityValues,reason:"OVER CASE: above "+line+" in "+overHits+"/"+values.length+" recent games; average "+average.toFixed(1)+". Results: "+sampleText+"."+opportunityText+" This is a recent-form lean only."};
 if(underHits>=4&&average<line)return {state:"lean_under",side:"UNDER",average,hits:underHits,opposingHits:overHits,total:values.length,values,sampleRows:sample.map(item=>({date:item.row.date,opponent:item.row.opponent||item.row.opponentAbbreviation||"Opponent unavailable",value:item.value,opportunity:item.opportunity})),opportunityAverage,opportunityValues,reason:"UNDER CASE: below "+line+" in "+underHits+"/"+values.length+" recent games; average "+average.toFixed(1)+". Results: "+sampleText+"."+opportunityText+" This is a recent-form lean only."};
 return {state:"mixed",average,hits:Math.max(overHits,underHits),total:values.length,opportunityAverage,reason:"NO STRONG SIDE: over "+overHits+"/"+values.length+" and under "+underHits+"/"+values.length+" against "+line+"; recent average "+average.toFixed(1)+". Results: "+sampleText+"."+opportunityText};
}
function marketLabel(value){
 return String(value||"Player prop").replace(/[_-]+/g," ").replace(/\s+/g," ").trim().replace(/\b\w/g,c=>c.toUpperCase());
}
function renderRecommendations(rows,game,researchData){
 const target=$("game-detail-recommendations");if(!target)return;
 const reviewed=rows.map(prop=>({prop,result:evaluateProp(prop,researchData)}));
 const candidates=reviewed.filter(({prop,result})=>{
  const marketStatus=String(prop.status||prop.market_status||"").toLowerCase();
  if(marketStatus!=="open")return false;
  if(result.state!=="lean_over"&&result.state!=="lean_under")return false;
  const line=Number(prop.line??prop.point),price=result.side==="OVER"?(prop.over_american??prop.over_odds):(prop.under_american??prop.under_odds);
  return Boolean(Number.isFinite(line)&&pickPolicy&&pickPolicy.isPreferredPrice(price)&&pickPolicy.isConservativeCandidate({side:result.side,line,projection:result.average,hits:result.hits,total:result.total}));
 }).sort((a,b)=>{
  const score=entry=>{
   const line=Number(entry.prop.line??entry.prop.point);
   return (entry.result.hits/entry.result.total)*100+Math.min(entry.result.total,8)*1.5+Math.min(Math.abs(entry.result.average-line),10)*0.25;
  };
  return score(b)-score(a);
 }).slice(0,3);
 const cards=candidates.map(({prop,result})=>{
  const line=prop.line??prop.point,over=prop.over_american??prop.over_odds,under=prop.under_american??prop.under_odds;
  const player=prop.player||prop.player_name||prop.participant||prop.name||"Player not identified";
  const market=marketLabel(prop.stat||prop.market||prop.market_name||prop.prop_type);
  const side=result.side,opp=side==="OVER"?"UNDER":"OVER";
  const sideHits=result.hits,total=result.total;
  const oppHits=result.opposingHits??0;
  const price=side==="OVER"?over:under,oppPrice=side==="OVER"?under:over;
  const book="Third-party FanDuel-market feed";
  const priceText=price!==undefined&&price!==null?" · "+esc(price):"";
  const opposingText=oppHits+"/"+total+" recent results finished on the "+opp.toLowerCase()+" side of the line; the recent sample favors "+side.toLowerCase()+", not the alternative.";
  const riskRows=Array.isArray(result.sampleRows)?result.sampleRows:[];
  const riskMisses=riskRows.filter(row=>side==="OVER"?row.value<=Number(line):row.value>=Number(line));
  const riskEvidence=riskMisses.length?riskMisses.map(row=>(row.opponent||"Opponent unavailable")+" ("+row.value+")").join(", "):"No misses in the displayed sample; a small sample still leaves normal game-to-game variance.";
  const riskInjury=collectInjuries(researchData?.injuries).find(row=>normalizePlayerName(row.name)===normalizePlayerName(player));
  const riskText="The "+side.toLowerCase()+" failed in "+riskMisses.length+"/"+riskRows.length+" sampled games"+(riskMisses.length?": "+riskEvidence:".")+" "+(riskInjury?"ESPN injury status: "+riskInjury.status+".":"No player-specific injury entry was returned by ESPN.")+(result.opportunityAverage!==null&&result.opportunityAverage!==undefined?" Recent relevant opportunity average: "+Number(result.opportunityAverage).toFixed(1)+". A drop in role-related opportunities can reduce the chance of reaching this line.":"");
  return '<article class="item recommendation-card"><div class="itemtop"><div><p class="eyebrow">TOP RESEARCH LEAN</p><b>'+esc(player)+' · '+esc(market)+'</b><div class="meta">Line '+esc(line)+' · '+esc(book)+priceText+'</div></div><span class="badge approved">LEAN '+side+'</span></div><div class="research-note"><b>WHY '+side+' IS THE BETTER SIDE</b><small>'+esc(result.reason)+'</small><small>Recent sample: '+sideHits+'/'+total+' results cleared the line. '+(result.opportunityAverage!==null&&result.opportunityAverage!==undefined?"Average relevant opportunity volume: "+result.opportunityAverage.toFixed(1)+".":"")+'</small></div><div class="research-note"><b>WHY TO AVOID '+opp+'</b><small>'+esc(opposingText)+'</small><small>Opposite-side price: '+esc(oppPrice??"not supplied")+'.</small></div><div class="research-note"><b>WHAT COULD GO WRONG</b><small>'+esc(riskText)+'</small></div><p class="meta">This is a recent-form lean, not a fully cleared wager. Opponent defense by market, confirmed role/practice status, and current sportsbook price still require independent verification.</p></article>';
 }).join("");
 const passCount=reviewed.length-candidates.length;
 target.innerHTML=(cards||'<div class="panel muted"><b>NO PROP CLEARED THE RESEARCH FILTER.</b><p>No prop currently meets the identity, availability, recent-sample, projection, and -120 to -150 FanDuel price requirements. Missing odds or an unattractive price means PASS — no prop is promoted just to fill the screen.</p></div>')+(passCount?'<p class="muted">'+passCount+' other available prop(s) filtered out — insufficient, mixed, or conflicting evidence. They are intentionally hidden rather than displayed as recommendations.</p>':'');
}
function renderProps(rows,game,meta,researchData,gameMarketsHtml=""){
 const grouped=new Map();
 for(const p of rows){const player=p.player||p.player_name||p.participant||p.name||"Player not identified",market=p.stat||p.market||p.market_name||p.prop_type||"Market not identified",key=player+"|"+market+"|"+String(p.line??p.point??"")+"|"+String(p.sportsbook||p.book||"");if(!grouped.has(key))grouped.set(key,p);}
 const items=[...grouped.values()];
 const marketCards=items.map(prop=>{
  const player=prop.player||prop.player_name||prop.participant||prop.name||"Player not identified";
  const market=marketLabel(prop.stat||prop.market||prop.market_name||prop.prop_type);
  const line=prop.line??prop.point??"Line unavailable";
  const over=prop.over_american??prop.over_odds??prop.over_price;
  const under=prop.under_american??prop.under_odds??prop.under_price;
  const status=String(prop.status||prop.market_status||"status not supplied").toUpperCase();
  const team=prop.team||prop.player_team||"";
  return '<article class="available-prop-card"><div class="available-prop-top"><div><b>'+esc(player)+'</b><small>'+esc(team)+' · '+esc(market)+'</small></div><span>'+esc(status)+'</span></div><div class="available-prop-line"><span>LINE</span><strong>'+esc(line)+'</strong></div><div class="available-prop-prices"><span>OVER <b>'+esc(over??"Price unavailable")+'</b></span><span>UNDER <b>'+esc(under??"Price unavailable")+'</b></span></div></article>';
 }).join("");

 return '<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button><span class="badge">'+esc(game.league)+' · '+esc(gameDetail(game))+'</span></div><div class="panel"><div class="itemtop"><div><p class="eyebrow">GAME RESEARCH</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2></div><span class="badge">'+items.length+' MARKETS REVIEWED</span></div><p class="muted">Only the top three qualified leans from this exact provider event are shown. This is an independent third-party feed, not direct FanDuel confirmation. Weak, mixed, suspended, closed, or unverified props are filtered out. '+(meta.eventLookup?'<b>'+esc(meta.eventLookup)+'</b> · ':'')+'Source: '+esc(meta.source||"FanDuel API independent third party")+' · Retrieved '+esc(meta.fetchedAt||meta.observedAt||"timestamp unavailable")+'. <a href="https://fanduelapi.com/?ref=attribution" target="_blank" rel="noopener">Prop data source</a>.</p>'+(meta.sampleMode?'<p class="muted">Independent third-party public sample: up to five delayed props. This is not a complete FanDuel board or direct FanDuel confirmation.</p>':"")+(meta.feedNotice?'<p class="muted">'+esc(meta.feedNotice)+'</p>':"")+'<p class="eyebrow">ALL AVAILABLE PLAYER PROPS</p><div class="available-props-grid">'+(marketCards||'<p class="muted">No player-prop rows were returned.</p>')+'</div><p class="eyebrow">RECOMMENDED RESEARCH LEANS</p><div id="game-detail-recommendations" class="list"><p class="muted">Reviewing player logs, line history and availability…</p></div></div>'+gameMarketsHtml+renderResearch(researchData,game)+'</div>';
}
async function loadPropsForGame(game,knownProviderConfigured=null){
 const statusBody=knownProviderConfigured===null?await (async()=>{const statusResponse=await fetch("/api/status",{cache:"no-store"});return statusResponse.json();})():{provider:{configured:knownProviderConfigured}};
 if(statusBody.provider?.configured){
  const eventResponse=await fetch("/api/fanduel/events?sport="+encodeURIComponent(game.sport)+"&limit=100",{cache:"no-store"});
  const eventBody=await eventResponse.json();
  if(!eventResponse.ok)throw new Error(eventBody.error||"Sportsbook event lookup failed.");
  const eventRows=Array.isArray(eventBody.data)?eventBody.data:Array.isArray(eventBody.events)?eventBody.events:[];
  const providerEvent=eventRows.find(item=>matchProviderEvent(item,game));
  const providerEventId=providerEvent?.event_id||providerEvent?.eventId||providerEvent?.game_id||providerEvent?.id;
  if(!providerEventId)throw new Error("No matching sportsbook event was found. Props from another game will not be shown.");
  const response=await fetch("/api/fanduel/props?sport="+encodeURIComponent(game.sport)+"&event_id="+encodeURIComponent(providerEventId)+"&limit=100",{cache:"no-store"});
  const body=await response.json();
  if(!response.ok)throw new Error(body.error||"Game-specific player props are unavailable.");
  return {...body,eventLookup:"Exact sportsbook event matched",providerEventId:String(providerEventId),providerEventName:providerEvent.name||providerEvent.event_name||null};
 }
 try{
  const response=await fetch("/api/fanduel/props?sport="+encodeURIComponent(game.sport)+"&limit=5",{cache:"no-store"});
  const body=await response.json();
  if(!response.ok)throw new Error(body.error||"Public player-prop sample is unavailable.");
  return body;
 }catch(error){
  return {data:[],sampleMode:true,source:"FanDuel API public sample (independent third-party feed)",feedNotice:"No-key player-prop sample unavailable for this league: "+String(error.message||error),fetchedAt:new Date().toISOString()};
 }
}



function parseAmericanPrice(value){
 if(value&&typeof value==="object")value=value.americanOdds??value.american??value.odds??value.price??value.displayValue??value.value;
 if(value===null||value===undefined||value==="")return null;
 const match=String(value).replace(/[−–]/g,"-").match(/[+-]?[0-9]{2,4}/);
 if(!match)return null;const n=Number(match[0]);return Number.isInteger(n)&&Math.abs(n)>=100&&n!==0?n:null;
}
function gameTeamForm(packet,team){
 const row=Object.values(packet?.teamSchedules||{}).find(item=>String(item.teamId)===String(team.id));
 const games=(row?.games||[]).filter(item=>item.completed&&Number.isFinite(Number(item.ownScore))&&Number.isFinite(Number(item.opponentScore))).slice(0,5);
 if(games.length<4)return null;
 const diffs=games.map(item=>Number(item.ownScore)-Number(item.opponentScore)),totals=games.map(item=>Number(item.ownScore)+Number(item.opponentScore));
 return {count:games.length,winRate:games.filter(item=>item.outcome==="W").length/games.length,avgDiff:diffs.reduce((a,b)=>a+b,0)/diffs.length,avgTotal:totals.reduce((a,b)=>a+b,0)/totals.length};
}
function buildDailyGameLinePicks(game,body,packet){
 const root=body?.odds||{},nodes=[];
 const walk=(value,depth=0)=>{if(!value||typeof value!=="object"||depth>6)return;if(Array.isArray(value)){value.forEach(v=>walk(v));return;}nodes.push(value);Object.values(value).forEach(v=>walk(v));};walk(root);
 const first=keys=>{for(const node of nodes)for(const key of keys)if(node[key]!==undefined&&node[key]!==null&&node[key]!=="")return node[key];return null;};
 const number=value=>{if(value&&typeof value==="object")value=value.value??value.displayValue??value.spread??value.total??value.overUnder;if(value===null||value===undefined)return null;const match=String(value).replace(/[−–]/g,"-").match(/[+-]?[0-9]+(?:\.[0-9]+)?/);return match?Number(match[0]):null;};
 const home=first(["homeTeamOdds","homeOdds"]),away=first(["awayTeamOdds","awayOdds"]),hf=gameTeamForm(packet,game.home),af=gameTeamForm(packet,game.away);
 if(!hf||!af)return [];
 const out=[],priceOf=(obj,keys)=>{if(!obj||typeof obj!=="object")return null;for(const key of keys)if(obj[key]!==undefined&&obj[key]!==null&&obj[key]!=="")return obj[key];return null;};
 const add=(market,selection,line,price,edge,projection,sample,reason)=>{
  const odds=parseAmericanPrice(price);if(odds===null||odds < -150||odds > -105||!Number.isFinite(edge)||edge<=0)return;
  out.push({id:"game-"+game.id+"-"+market.toLowerCase().replace(/[^a-z0-9]+/g,"-")+"-"+selection.toLowerCase().replace(/[^a-z0-9]+/g,"-"),kind:"game",eventId:String(game.id),sport:game.sport,league:game.league,matchup:game.away.name+" at "+game.home.name,market,selection,line:String(line),price:String(odds),featuredScore:Math.min(4.9,3.35+(market==="Moneyline"?edge*2.5:edge/5)+(sample-4)*0.08),projection:Number(projection.toFixed(1)),sampleSize:sample,reason,source:body?.source||"ESPN public odds endpoint · FanDuel provider listing"});
 };
 const hm=parseAmericanPrice(priceOf(home,["moneyLine","moneyline","odds"])),am=parseAmericanPrice(priceOf(away,["moneyLine","moneyline","odds"]));
 const implied=p=>p<0?Math.abs(p)/(Math.abs(p)+100):100/(p+100);
 if(hm!==null)add("Moneyline",game.home.name,"ML",hm,hf.winRate-implied(hm),hf.winRate,hf.count,"Home team won "+Math.round(hf.winRate*100)+"% of its last "+hf.count+" completed games; market implied probability "+Math.round(implied(hm)*100)+"%.");
 if(am!==null)add("Moneyline",game.away.name,"ML",am,af.winRate-implied(am),af.winRate,af.count,"Away team won "+Math.round(af.winRate*100)+"% of its last "+af.count+" completed games; market implied probability "+Math.round(implied(am)*100)+"%.");
 const spreadRaw=first(["spread","details"]),spreadLine=number(spreadRaw),details=String(first(["details"])||"").toUpperCase();
 const homeCode=String(game.home.abbreviation||"").toUpperCase(),awayCode=String(game.away.abbreviation||"").toUpperCase();
 const homeFav=home?.favorite===true||home?.isFavorite===true,awayFav=away?.favorite===true||away?.isFavorite===true;
 let homeSpread=null;
 if(spreadLine!==null){
  if(homeCode&&details.includes(homeCode))homeSpread=spreadLine;
  else if(awayCode&&details.includes(awayCode))homeSpread=-spreadLine;
  else if(homeFav&&!awayFav)homeSpread=-Math.abs(spreadLine);
  else if(awayFav&&!homeFav)homeSpread=Math.abs(spreadLine);
 }
 const awaySpread=homeSpread===null?null:-homeSpread;
 const homeSpreadPrice=priceOf(home,["spreadOdds","spreadPrice","spreadAmericanOdds"]);
 const awaySpreadPrice=priceOf(away,["spreadOdds","spreadPrice","spreadAmericanOdds"]);
 const margin=(hf.avgDiff-af.avgDiff)/2;
 if(homeSpread!==null&&homeSpreadPrice!==null)add("Spread",game.home.name,homeSpread,homeSpreadPrice,margin+homeSpread,margin,Math.min(hf.count,af.count),"Recent-form projection: home by "+margin.toFixed(1)+"; home spread is "+homeSpread+".");
 if(awaySpread!==null&&awaySpreadPrice!==null)add("Spread",game.away.name,awaySpread,awaySpreadPrice,-margin+awaySpread,-margin,Math.min(hf.count,af.count),"Recent-form projection: away by "+(-margin).toFixed(1)+"; away spread is "+awaySpread+".");
 const totalNode=first(["overUnder","total","totalPoints"]),total=number(totalNode),over=priceOf(totalNode,["overOdds","overAmericanOdds","overPrice"])??first(["overOdds","overAmericanOdds"]),under=priceOf(totalNode,["underOdds","underAmericanOdds","underPrice"])??first(["underOdds","underAmericanOdds"]),projected=(hf.avgTotal+af.avgTotal)/2;
 if(total!==null&&over!==null)add("Game Total","OVER",total,over,projected-total-4,projected,Math.min(hf.count,af.count),"Combined scoring projection "+projected.toFixed(1)+" versus posted total "+total+" using each team's last five completed games.");
 if(total!==null&&under!==null)add("Game Total","UNDER",total,under,total-projected-4,projected,Math.min(hf.count,af.count),"Combined scoring projection "+projected.toFixed(1)+" versus posted total "+total+" using each team's last five completed games.");
 return out.sort((a,b)=>b.featuredScore-a.featuredScore);
}

async function loadGameMarkets(game,providerEventId=null,researchPacket=null){
 try{
  let body=null;
  const summary=researchPacket?.gameSummary||{};
  const summaryOdds=summary.header?.competitions?.[0]?.odds||summary.pickcenter||summary.odds||null;
  if(Array.isArray(summaryOdds)&&summaryOdds.length){
   body={sport:game.sport,eventId:String(game.id),provider:"ESPN odds providers",source:"ESPN game summary odds / pickcenter",observedAt:researchPacket.observedAt||new Date().toISOString(),odds:summaryOdds};
  }
  if(!body&&providerEventId){
   const providerResponse=await fetch("/api/fanduel/markets?sport="+encodeURIComponent(game.sport)+"&game="+encodeURIComponent(providerEventId),{cache:"no-store"});
   const providerBody=await providerResponse.json();
   if(providerResponse.ok)body=providerBody;
  }
  if(!body){
   const response=await fetch("/api/espn/odds?sport="+encodeURIComponent(game.sport)+"&event="+encodeURIComponent(game.id),{cache:"no-store"});
   body=await response.json();
   if(!response.ok)throw new Error(body.error||"FanDuel game-line listing unavailable.");
  }
  if(researchPacket)game.dailyGamePicks=buildDailyGameLinePicks(game,body,researchPacket);
  const providerMarketRows=Array.isArray(body.data)?body.data:[];
  if(providerMarketRows.length){
   const cards=providerMarketRows.map(row=>{
    const market=row.market_type||row.market_name||row.market||row.type||"Market";
    const selection=row.selection||row.outcome||row.name||row.team||"Selection";
    const line=row.line??row.points??row.handicap??"";
    const price=row.american_odds??row.odds_american??row.price_american??row.odds??row.american??"";
    const status=row.status||row.market_status||"";
    return '<div class="game-market-row"><b>'+esc(market)+'</b><span>'+esc(selection)+(line!==""?" · "+esc(line):"")+'</span><span>'+esc(price!==""?price:"Price not supplied")+(status?" · "+esc(status):"")+'</span></div>';
   }).join("");
   return '<section class="game-market-board"><div class="itemtop"><div><p class="eyebrow">GAME PROPS & LINES</p><h3>FanDuel game markets</h3></div><span class="badge">FANDUEL FEED</span></div><p class="muted">Source: '+esc(body.source||"FanDuel API independent third-party feed")+' · '+esc(body.fetchedAt||"timestamp unavailable")+'. Data is delayed on the free plan; verify the exact open selection in your FanDuel app.</p>'+cards+'</section>';
  }
  const root=body.odds||{}, nodes=[];
  const walk=(value,depth=0)=>{if(!value||typeof value!=="object"||depth>5)return;if(Array.isArray(value)){value.forEach(v=>walk(v,depth+1));return;}nodes.push(value);Object.values(value).forEach(v=>walk(v,depth+1));};
  walk(root);
  const first=(keys)=>{for(const node of nodes)for(const key of keys)if(node[key]!==undefined&&node[key]!==null&&node[key]!=="")return node[key];return null;};
  const formatOdds=value=>{if(value===null||value===undefined)return "Not listed";if(typeof value==="object")return value.displayValue||value.moneyLine||value.value||JSON.stringify(value);return String(value);};
  const spreadRaw=first(["spread","details"]),total=first(["overUnder","total","totalPoints"]),home=first(["homeTeamOdds","homeOdds"]),away=first(["awayTeamOdds","awayOdds"]),money=first(["moneyLine","moneyline"]);
  const homeMoney=home&&typeof home==="object"?(home.moneyLine??home.moneyline??home.odds):null,awayMoney=away&&typeof away==="object"?(away.moneyLine??away.moneyline??away.odds):null;
  const moneyText=money&&typeof money==="object"?(money.displayValue||money.value||""):money;
  const spreadText=spreadRaw&&typeof spreadRaw==="object"?(spreadRaw.value??spreadRaw.displayValue??spreadRaw.details??""):spreadRaw;
  const spreadMatch=String(spreadText??"").replace(/[−–]/g,"-").match(/[+-]?[0-9]+(?:\\.[0-9]+)?/),spreadValue=spreadMatch?Number(spreadMatch[0]):null;
  const details=String(first(["details"])||"").toUpperCase(),homeCode=String(game.home.abbreviation||"").toUpperCase(),awayCode=String(game.away.abbreviation||"").toUpperCase();
  const homeFav=home?.favorite===true||home?.isFavorite===true,awayFav=away?.favorite===true||away?.isFavorite===true;
  let homeSpread=null;if(spreadValue!==null){if(homeCode&&details.includes(homeCode))homeSpread=spreadValue;else if(awayCode&&details.includes(awayCode))homeSpread=-spreadValue;else if(homeFav&&!awayFav)homeSpread=-Math.abs(spreadValue);else if(awayFav&&!homeFav)homeSpread=Math.abs(spreadValue);}
  const awaySpread=homeSpread===null?null:-homeSpread,homeSpreadPrice=home?.spreadOdds??home?.spreadPrice??home?.spreadAmericanOdds,awaySpreadPrice=away?.spreadOdds??away?.spreadPrice??away?.spreadAmericanOdds;
  const totalLine=total&&typeof total==="object"?(total.overUnder??total.total??total.value??total.displayValue):total;
  const overPrice=total&&typeof total==="object"?(total.overOdds??total.overAmericanOdds??total.overPrice):first(["overOdds","overAmericanOdds"]);
  const underPrice=total&&typeof total==="object"?(total.underOdds??total.underAmericanOdds??total.underPrice):first(["underOdds","underAmericanOdds"]);
  const has=spreadValue!==null||totalLine!==null&&totalLine!==undefined||homeMoney!==null||awayMoney!==null||moneyText;
  const rows=[];
  if(homeMoney!==null||awayMoney!==null)rows.push('<div class="game-market-row"><b>Moneyline</b><span>'+esc(game.away.abbreviation||game.away.name)+' '+esc(formatOdds(awayMoney))+'</span><span>'+esc(game.home.abbreviation||game.home.name)+' '+esc(formatOdds(homeMoney))+'</span></div>');
  else if(moneyText)rows.push('<div class="game-market-row"><b>Moneyline</b><span>'+esc(formatOdds(moneyText))+'</span></div>');
  if(homeSpread!==null)rows.push('<div class="game-market-row"><b>Spread</b><span>'+esc(game.away.abbreviation||game.away.name)+' '+esc(awaySpread>0?"+":"")+esc(awaySpread)+' · '+esc(formatOdds(awaySpreadPrice))+'</span><span>'+esc(game.home.abbreviation||game.home.name)+' '+esc(homeSpread>0?"+":"")+esc(homeSpread)+' · '+esc(formatOdds(homeSpreadPrice))+'</span></div>');
  if(totalLine!==null&&totalLine!==undefined)rows.push('<div class="game-market-row"><b>Game total</b><span>OVER '+esc(formatOdds(totalLine))+' · '+esc(formatOdds(overPrice))+'</span><span>UNDER '+esc(formatOdds(totalLine))+' · '+esc(formatOdds(underPrice))+'</span></div>');
  return '<section class="game-market-board"><div class="itemtop"><div><p class="eyebrow">GAME PROPS & LINES</p><h3>FanDuel game markets</h3></div><span class="badge">GAME LEVEL</span></div><p class="muted">Source: ESPN public odds endpoint · FanDuel provider listing · '+esc(body.observedAt||"timestamp unavailable")+'. Verify the exact market and price in your FanDuel app before selecting.</p>'+(has?rows.join(""):'<p class="muted">No FanDuel moneyline, spread or total was returned for this matchup. The app will not substitute another sportsbook or invent a line.</p>')+'</section>';
 }catch(error){return '<section class="game-market-board"><p class="eyebrow">GAME PROPS & LINES</p><h3>FanDuel game markets</h3><p class="muted">'+esc(error.message)+' No game line is being guessed.</p></section>';}
}
async function openGame(id){
 const game=state.events.find(g=>String(g.id)===String(id));if(!game)return;state.selected=game;
 // Opening a matchup must not narrow the all-games daily Top Picks slate.
 const panel=$("game-detail");panel.classList.add("is-open");document.body.classList.add("game-detail-open");panel.innerHTML='<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button></div><div class="panel"><p class="eyebrow">LOADING FREE PLAYER RESEARCH</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2><p class="muted">Finding both team rosters, recent player game logs, injuries and matchup context…</p></div></div>';
 try{
  // The sportsbook board is the source of eligible props. ESPN research may rank
  // those exact markets, but it must never invent a line or market of its own.
  const [propBody,researchData]=await Promise.all([loadPropsForGame(game),loadGameResearch(game,[])]);
  const gameMarketsHtml=await loadGameMarkets(game,propBody.providerEventId||null);
  const providerRows=Array.isArray(propBody.data)?propBody.data:Array.isArray(propBody.props)?propBody.props:[];
  const gameRows=propBody.providerEventId?providerRows.filter(prop=>String(prop.event_id||prop.eventId||prop.game_id||prop.gameId||"")===String(propBody.providerEventId)):providerRows.filter(prop=>matchPropToGame(prop,game));
  const meta={...propBody,source:propBody.source||"FanDuel API independent third-party feed"};
  if(!gameRows.length){
   const sampleNotice=propBody.sampleMode?" The free public sample is limited to five delayed rows and did not verify any prop for this matchup.":" No player markets were returned for this exact sportsbook event.";
   panel.innerHTML='<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button><span class="badge">'+esc(game.league)+' · '+esc(gameDetail(game))+'</span></div><div class="panel"><p class="eyebrow">NO VERIFIED FANDUEL PLAYER PROPS FOR THIS GAME</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2><p class="muted">The app will not substitute a research-only threshold or another game’s market.'+esc(sampleNotice)+'</p><p class="muted">Source: '+esc(meta.source)+' · Retrieved '+esc(meta.fetchedAt||"timestamp unavailable")+'</p></div>'+gameMarketsHtml+renderResearch(researchData,game)+'</div>';
   return;
  }
  panel.innerHTML=renderProps(gameRows,game,meta,researchData,gameMarketsHtml);
  renderRecommendations(gameRows,game,researchData);
 }catch(error){
  panel.innerHTML='<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button></div><div class="panel"><p class="eyebrow">RESEARCH FEED TEMPORARILY UNAVAILABLE</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2><p class="muted">'+esc(error.message)+'</p><p class="muted">No player props or recommendations have been fabricated.</p></div></div>';
 }
}

$("game-detail").addEventListener("click",event=>{
 const button=event.target.closest("[data-pick-action]");if(!button)return;
 const index=Number(button.dataset.pickIndex),action=button.dataset.pickAction;
 if(action==="take"||action==="pass")decidePick(index,action);
 if(action==="track")trackSelectedPick(index);
});
// Horizontal scrolling is navigation only; TAKE and PASS require explicit button taps.
$("game-refresh").addEventListener("click",loadGames);
$("storybook-sports").addEventListener("click",event=>{const button=event.target.closest("[data-game-sport]");if(!button)return;state.sport=button.dataset.gameSport;$("storybook-sports").querySelectorAll("[data-game-sport]").forEach(b=>b.classList.toggle("active",b===button));renderGames()});
$("game-tabs").addEventListener("click",event=>{const button=event.target.closest("[data-game-tab]");if(!button)return;if(button.dataset.gameTab==="tracked"){document.querySelector(".storybook-bottom-nav a[href=\"#wagers\"]")?.click();return;}state.tab=button.dataset.gameTab;$("game-tabs").querySelectorAll("button").forEach(b=>b.classList.toggle("selected",b===button));renderGames()});
$("game-grid").addEventListener("click",event=>{const button=event.target.closest("[data-game-id]");if(button)openGame(button.dataset.gameId)});
 document.addEventListener("click",event=>{if(event.target.closest("[data-close-game]")){$("game-detail").classList.remove("is-open");document.body.classList.remove("game-detail-open");state.selected=null;}});
if(typeof window!=="undefined"&&window.BettingAgency)window.BettingAgency.openDailyGame=id=>openGame(id);
loadGames();
setInterval(()=>{if(!document.hidden)loadGames()},20000);
})();