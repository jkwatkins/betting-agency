(()=> {
const $=id=>document.getElementById(id);
const state={sport:"all",events:[],selected:null,loading:false};
const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const dateLabel=value=>value?new Date(value).toLocaleString([], {weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"Start time unavailable";
function statusLabel(game){return game.status==="live"?"● LIVE":game.status==="completed"?"FINAL":dateLabel(game.startTime).toUpperCase()}
function gameDetail(game){if(game.status==="live"){const parts=[];if(game.period)parts.push("Period "+game.period);if(game.displayClock)parts.push(game.displayClock);if(game.statusDetail)parts.push(game.statusDetail);return parts.join(" · ")||"In progress"}return game.statusDetail||dateLabel(game.startTime)}
function localDateKey(value){const d=value?new Date(value):new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("");}
function renderGames(){
 const today=localDateKey();
 const rows=state.events.filter(g=>(g.status==="live"||(g.status==="upcoming"&&localDateKey(g.startTime)===today))&&(state.sport==="all"||g.sport===state.sport));
 $("game-grid").innerHTML=rows.length?rows.map(g=>'<button class="game-card" data-game-id="'+esc(g.id)+'"><span class="game-state '+(g.status==="live"?"game-state-live":"")+'">'+esc(statusLabel(g))+' · '+esc(g.league)+'</span><div class="teams"><span class="team">'+esc(g.away.abbreviation||g.away.name)+'<small>'+esc(g.away.name)+(g.away.score!==null?' · '+esc(g.away.score):'')+'</small></span><span class="vs">AT</span><span class="team">'+esc(g.home.abbreviation||g.home.name)+'<small>'+esc(g.home.name)+(g.home.score!==null?' · '+esc(g.home.score):'')+'</small></span></div><small class="muted">'+esc(g.venue||"Venue not supplied")+'</small></button>').join(""):'<div class="panel muted">No games returned in this schedule window.</div>';
}
async function loadGames(){
 if(state.loading)return;state.loading=true;$("game-status").textContent="Loading the latest schedule…";$("game-refresh").disabled=true;
 try{
  const response=await fetch("/api/games?sport=all&date="+localDateKey()+"&days=0",{cache:"no-store"});const body=await response.json();if(!response.ok)throw new Error(body.error||"Schedule request failed.");
  state.events=Array.isArray(body.events)?body.events:[];renderGames();
  const live=state.events.filter(g=>g.status==="live").length,upcoming=state.events.filter(g=>g.status==="upcoming"&&localDateKey(g.startTime)===localDateKey()).length;
  const feedErrors=Object.entries(body.errors||{}).map(([league,message])=>league.toUpperCase()+": "+message).join(" · ");
  $("game-status").textContent=live+" live · "+upcoming+" upcoming · ESPN scores · Updated "+new Date(body.observedAt).toLocaleTimeString()+(body.cached?" · cached":"")+(feedErrors?" · "+feedErrors:"");
 }catch(error){$("game-status").textContent=error.message+" Games will not be guessed or filled with sample data.";$("game-grid").innerHTML="";}
 finally{state.loading=false;$("game-refresh").disabled=false;}
}
function matchPropToGame(prop,game){
 const id=String(prop.event_id||prop.eventId||prop.game_id||prop.gameId||prop.fixture_id||"");
 if(id&&id===String(game.id))return true;
 const text=[prop.event,prop.event_name,prop.matchup,prop.game,prop.description,prop.eventName,prop.name,prop.home_team,prop.away_team,prop.home_team_name,prop.away_team_name,prop.home?.displayName,prop.home?.name,prop.away?.displayName,prop.away?.name].filter(Boolean).join(" ").toLowerCase();
 const homeName=String(game.home.name||"").toLowerCase(),awayName=String(game.away.name||"").toLowerCase();
 const homeAbbr=String(game.home.abbreviation||"").toLowerCase(),awayAbbr=String(game.away.abbreviation||"").toLowerCase();
 return Boolean((homeAbbr&&awayAbbr&&text.includes(homeAbbr)&&text.includes(awayAbbr))||(homeName&&awayName&&text.includes(homeName)&&text.includes(awayName)));
}
function matchProviderEvent(event,game){
 if(!matchPropToGame(event,game))return false;
 const start=event.start_time||event.startTime||event.date||event.commence_time||event.scheduled_start||event.start_at;
 if(!start)return false;
 const delta=Math.abs(Date.parse(start)-Date.parse(game.startTime));
 return Number.isFinite(delta)&&delta<=3*60*60*1000;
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
 const url="/api/research/game?sport="+encodeURIComponent(game.sport)+"&event="+encodeURIComponent(game.id)+(teams?"&teams="+teams:"")+(ids.length?"&players="+ids.join(","):"")+(names.length?"&playerNames="+encodeURIComponent(names.join("|")):"");
 const response=await fetch(url,{cache:"no-store"});const body=await response.json();
 if(!response.ok)throw new Error(body.error||"ESPN research request failed.");return body;
}
function renderResearch(data){
 if(!data)return '<div class="notice"><b>RESEARCH FEEDS UNAVAILABLE</b><p>Game summary, injuries and player logs could not be retrieved. No analysis has been inferred.</p></div>';
 const injuries=collectInjuries(data.injuries),summaryOk=Boolean(data.coverage?.gameSummary),injuryOk=Boolean(data.coverage?.injuries),logs=Object.entries(data.playerLogs||{});
 const injuryHtml=injuries.length?injuries.map(item=>'<div class="prop-row"><div><b>'+esc(item.name)+'</b><small>'+esc(item.team)+' · '+esc(item.status)+(item.detail?' · '+esc(item.detail):'')+'</small></div></div>').join(""):'<p class="muted">'+(injuryOk?"ESPN returned no injury rows for this league feed.":"Injury report unavailable.")+'</p>';
 const info=data.gameSummary?.gameInfo||{},venue=info.venue||{},weather=info.weather||null;
 const weatherText=weather?(weather.displayValue||weather.condition||weather.summary||[weather.temperature!==undefined?weather.temperature+"°":null,weather.high!==undefined?"High "+weather.high+"°":null,weather.low!==undefined?"Low "+weather.low+"°":null].filter(Boolean).join(" · ")||"Weather data returned; details unavailable"):(venue.indoor===true?"Indoor venue — outdoor weather is not a game factor.":"No verified game-time weather forecast returned. Weather remains unchecked.");
 const venueText=[venue.fullName,venue.indoor===true?"Indoor":venue.indoor===false?"Outdoor":null].filter(Boolean).join(" · ")||"Venue conditions not confirmed";
 const weatherHtml='<div class="split"><span>Venue</span><b>'+esc(venueText)+'</b></div><div class="split"><span>Game-time weather</span><b>'+esc(weatherText)+'</b></div>';
 const logHtml=logs.length?logs.map(([key])=>'<div class="prop-row"><div><b>ESPN player log · '+esc(key.replace("player:",""))+'</b><small>Game-log data returned. Review the underlying game-by-game categories and dates before making a market-specific comparison.</small></div></div>').join(""):'<p class="muted">No ESPN player IDs were supplied by the prop feed, so player-specific game logs could not yet be matched automatically.</p>';
 const resolutionHtml=(data.resolvedPlayers||[]).map(player=>'<div class="prop-row"><div><b>'+esc(player.query)+'</b><small>'+esc(player.status==="exact_match"?"Exact ESPN player match · "+player.displayName+" · ID "+player.id:player.status==="ambiguous_exact_matches"?"Multiple exact matches · manual review required":"No exact ESPN player match · game log not attached")+(player.matchCount?" · "+player.matchCount+" matches":"")+'</small></div></div>').join("");
 const errors=Object.entries(data.errors||{}).map(([key,value])=>key+": "+value).join(" · ");
 const schedules=Object.values(data.teamSchedules||{});
 const teamFormHtml=schedules.map(team=>{
  const recent=(team.games||[]).filter(game=>game.completed).slice(0,5);
  const streak=recent.length&&recent[0].outcome?(()=>{const outcome=recent[0].outcome;let count=0;for(const game of recent){if(game.outcome!==outcome)break;count++;}return outcome+count;})():"Unavailable";
  const scored=recent.map(game=>game.ownScore===null?NaN:Number(game.ownScore)).filter(Number.isFinite),allowed=recent.map(game=>game.opponentScore===null?NaN:Number(game.opponentScore)).filter(Number.isFinite);
  const averages=scored.length&&allowed.length?"Average points for/against (n="+Math.min(scored.length,allowed.length)+"): "+(scored.reduce((sum,value)=>sum+value,0)/scored.length).toFixed(1)+" / "+(allowed.reduce((sum,value)=>sum+value,0)/allowed.length).toFixed(1):"Recent points for/against unavailable.";
  const results=recent.length?recent.map(game=>(game.outcome||"—")+" "+game.opponent+(game.ownScore!==null&&game.opponentScore!==null?" "+game.ownScore+"-"+game.opponentScore:"")+" · "+new Date(game.date).toLocaleDateString()).join(" | "):"No completed games returned.";
  return '<div class="split"><span>'+esc(team.teamName)+' · Recent 5</span><b>'+esc(team.recordSummary||"Record unavailable")+' · '+esc(streak)+'</b></div><p class="muted">'+esc(averages)+'</p><p class="muted">'+esc(results)+'</p>';
 }).join("");
 const headToHead=schedules.length>1?(schedules[0].games||[]).filter(game=>normalizePlayerName(game.opponent)===normalizePlayerName(schedules[1].teamName)&&game.completed).slice(0,5):[];
 const headToHeadHtml=headToHead.length?headToHead.map(game=>(game.outcome||"—")+" vs "+game.opponent+" "+(game.ownScore??"—")+"-"+(game.opponentScore??"—")+" · "+new Date(game.date).toLocaleDateString()).join(" | "):"No verified recent head-to-head results were returned from the team schedule feeds.";
 const teamContextHtml=teamFormHtml?'<p class="eyebrow">RECENT TEAM FORM</p>'+teamFormHtml+'<div class="split"><span>Recent head-to-head</span><b>'+headToHead.length+' games found</b></div><p class="muted">'+esc(headToHeadHtml)+'</p><p class="muted">Historical weather-linked win/loss splits are not connected yet; rain or wind trends will not be inferred from overall records.</p>':'<p class="muted">Team schedules unavailable. Recent streak and head-to-head context remain unchecked.</p>';
 return '<div class="panel"><div class="itemtop"><div><p class="eyebrow">ESPN RESEARCH INPUTS</p><h2>Game context & availability</h2></div><span class="badge">'+(summaryOk&&injuryOk?"FEEDS RETURNED":"PARTIAL DATA")+'</span></div><div class="split"><span>Game summary</span><b>'+(summaryOk?"Received":"Unavailable")+'</b></div><div class="split"><span>League injury report</span><b>'+(injuryOk?"Received":"Unavailable")+'</b></div><div class="split"><span>Injury entries identified</span><b>'+injuries.length+'</b></div><div class="split"><span>Player logs returned</span><b>'+logs.length+'</b></div><p class="eyebrow">TEAM FORM & HEAD-TO-HEAD</p>'+teamContextHtml+'<p class="eyebrow">VENUE & WEATHER</p>'+weatherHtml+'<p class="eyebrow">INJURY & AVAILABILITY</p>'+injuryHtml+'<p class="eyebrow">PLAYER GAME LOG COVERAGE</p>'+logHtml+'<p class="muted">Source: ESPN public game summary, injury report and athlete logs · Retrieved '+esc(data.observedAt||"timestamp unavailable")+'. ESPN endpoints are unofficial and may change. This is context, not a recommendation.</p>'+'<p class="eyebrow">PLAYER IDENTITY MATCHING</p>'+(resolutionHtml||'<p class="muted">No player names were sent for ESPN matching.</p>')+(errors?'<p class="muted">Feed errors: '+esc(errors)+'</p>':'')+'</div>';
}

function marketMetric(stats,market,sport){
 const text=String(market||"").toLowerCase().replace(/[_-]+/g," ");
 const get=keys=>{for(const key of keys){const value=stats[key];if(value!==undefined&&value!==null&&value!==""&&Number.isFinite(Number(value)))return Number(value);}return null;};
 const p=get(["general.points","points","PTS"]),r=get(["general.rebounds","rebounds","REB"]),a=get(["general.assists","assists","AST"]);
 if(text.includes("pra")||(text.includes("points")&&text.includes("rebounds")&&text.includes("assists")))return p===null||r===null||a===null?null:p+r+a;
 if(text.includes("pr")&&text.includes("points")&&text.includes("rebounds"))return p===null||r===null?null:p+r;
 if(text.includes("pa")&&text.includes("points")&&text.includes("assists"))return p===null||a===null?null:p+a;
 if(text.includes("ra")&&text.includes("rebounds")&&text.includes("assists"))return r===null||a===null?null:r+a;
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
  text.includes("steal")?["general.steals","steals","STL"]:
  text.includes("block")?["general.blocks","blocks","BLK"]:
  text.includes("three")||text.includes("3 pointer")?["general.threePointFieldGoalsMade","threePointFieldGoalsMade","3PT","3PM"]:
  [];
 for(const key of aliases){const value=get([key]);if(value!==null)return value;}
 return null;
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
 if(overHits>=4&&average>line)return {state:"lean_over",side:"OVER",average,hits:overHits,total:values.length,opportunityAverage,reason:"OVER CASE: above "+line+" in "+overHits+"/"+values.length+" recent games; average "+average.toFixed(1)+". Results: "+sampleText+"."+opportunityText+" This is a recent-form lean only."};
 if(underHits>=4&&average<line)return {state:"lean_under",side:"UNDER",average,hits:underHits,total:values.length,opportunityAverage,reason:"UNDER CASE: below "+line+" in "+underHits+"/"+values.length+" recent games; average "+average.toFixed(1)+". Results: "+sampleText+"."+opportunityText+" This is a recent-form lean only."};
 return {state:"mixed",average,hits:Math.max(overHits,underHits),total:values.length,opportunityAverage,reason:"NO STRONG SIDE: over "+overHits+"/"+values.length+" and under "+underHits+"/"+values.length+" against "+line+"; recent average "+average.toFixed(1)+". Results: "+sampleText+"."+opportunityText};
}
function renderRecommendations(rows,game,researchData){
 const target=$("game-detail-recommendations");if(!target)return;
 const candidates=rows.map(prop=>({prop,result:evaluateProp(prop,researchData)})).filter(item=>item.result.state==="lean_over"||item.result.state==="lean_under");
 if(!candidates.length){target.innerHTML='<div class="panel muted"><b>NO CLEAR RECENT-FORM LEAN — PASS.</b><p>No prop met the minimum recent-game sample and opportunity checks. Missing evidence stays unknown; the app will not manufacture a pick.</p></div>';return;}
 target.innerHTML=candidates.slice(0,8).map(({prop,result})=>{
  const side=result.state==="lean_over"?"OVER":"UNDER";
  return '<article class="item recommendation-card"><div class="itemtop"><div><b>'+esc(prop.player||prop.player_name||prop.participant||prop.name||"Player")+' · '+esc(prop.stat||prop.market||prop.market_name||"Player prop")+'</b><div class="meta">'+esc(game.away.name)+' at '+esc(game.home.name)+' · Line '+esc(prop.line??prop.point??"not supplied")+'</div></div><span class="badge">'+side+' FORM LEAN</span></div><p class="muted">'+esc(result.reason)+'</p><p class="meta">Not an approved pick. Opponent defense, role stability, game script and exact current price still require separate verification.</p></article>';
 }).join("");
}
function renderProps(rows,game,meta,researchData){
 const grouped=new Map();
 for(const p of rows){const player=p.player||p.player_name||p.participant||p.name||"Player not identified",market=p.stat||p.market||p.market_name||p.prop_type||"Market not identified",key=player+"|"+market+"|"+String(p.line??p.point??"")+"|"+String(p.sportsbook||p.book||"");if(!grouped.has(key))grouped.set(key,p);}
 const items=[...grouped.values()];
 return '<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button><span class="badge">'+esc(game.league)+' · '+esc(gameDetail(game))+'</span></div><div class="panel"><div class="itemtop"><div><p class="eyebrow">GAME PROP BOARD</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2></div><span class="badge">'+items.length+' PROPS</span></div><p class="muted">Source: '+esc(meta.source||"FanDuel API independent third party")+' · Retrieved '+esc(meta.fetchedAt||meta.observedAt||"timestamp unavailable")+'. Props are shown only when their event can be matched to this game. '+(meta.sampleMode?"Public sample mode is limited to five delayed props. ":"")+'<a href="https://fanduelapi.com/?ref=attribution" target="_blank" rel="noopener">Data by FanDuel API</a>.</p>'+(meta.feedNotice?'<p class="muted">'+esc(meta.feedNotice)+'</p>':"")+(meta.eventLookup?'<p class="muted">'+esc(meta.eventLookup)+'</p>':"")+(meta.eventLookupNotice?'<p class="muted">'+esc(meta.eventLookupNotice)+'</p>':"")+items.map(p=>{
  const line=p.line??p.point,hasLine=line!==undefined&&line!==null&&String(line).trim()!=="";
  const over=p.over_american??p.over_odds,under=p.under_american??p.under_odds;
  const hasPrice=(over!==undefined&&over!==null)||(under!==undefined&&under!==null);
  const book=p.sportsbook||p.book;
  const formHtml=playerFormHtml(p,researchData);
  const evaluation=evaluateProp(p,researchData);
  const formMark=evaluation.state==="lean_over"||evaluation.state==="lean_under"?"✓":evaluation.state==="mixed"||evaluation.state==="blocked"||evaluation.state==="caution"?"×":"—";
  const formClass=evaluation.state==="lean_over"||evaluation.state==="lean_under"?"form-positive":evaluation.state==="mixed"||evaluation.state==="blocked"||evaluation.state==="caution"?"form-negative":"form-unknown";
  const teamName=p.team||p.team_name||p.team_abbreviation||"Team not supplied";
  const matchedPlayer=(researchData?.resolvedPlayers||[]).find(player=>player.status==="exact_match"&&normalizePlayerName(player.query)===normalizePlayerName(p.player||p.player_name||p.participant||p.name||""));
  const playerEvidence=matchedPlayer&&((researchData?.playerGameLogs||{})[matchedPlayer.id]||[]).length?"Exact-name ESPN match and game-log rows are attached.":matchedPlayer?"Exact-name ESPN identity match found, but no game-log rows were returned.":"No exact-name ESPN player match is attached to this prop.";
  const checks=[hasLine?"Exact prop line supplied: "+line+".":"No exact prop line supplied — do not evaluate this market yet.",hasPrice?"A price is present in the feed; verify the same line and price in your sportsbook.":"No over/under price supplied — market price is unverified.",book?"Feed identifies "+book+" as the book/source; confirm the actual offer.":"Sportsbook is not identified in this record.","Player team supplied by feed: "+teamName+".",playerEvidence,"Opponent defense by position and market is not verified yet.","Historical weather-linked splits and official practice participation are not connected yet."];
  return '<div class="prop-row"><div><b>'+esc(p.player||p.player_name||p.participant||p.name||"Player not identified")+' · '+esc(p.stat||p.market||p.market_name||p.prop_type||"Market not identified")+' <span class="form-mark '+formClass+'">'+formMark+'</span></b><small>Line '+esc(line??"not supplied")+' · '+esc(book||"Sportsbook not specified")+' · '+esc(teamName)+'</small>'+formHtml+'<div class="research-note"><b>'+ (evaluation.state==="lean_over"?"RECENT-FORM LEAN · OVER":evaluation.state==="lean_under"?"RECENT-FORM LEAN · UNDER":evaluation.state==="blocked"?"AVAILABILITY BLOCK":evaluation.state==="caution"?"INJURY CAUTION":evaluation.state==="mixed"?"MIXED RECENT FORM":"RESEARCH INCOMPLETE") +'</b>'+checks.map(x=>'<small>'+esc(x)+'</small>').join("")+'<small>'+esc(evaluation.reason)+'</small><small><b>WHAT IS STILL MISSING:</b> Opponent defense by market, confirmed role and opportunity, game-script context, and verified current sportsbook price. This is evidence review—not an approved pick.</small></div></div><div class="prop-price">Over '+esc(over??"—")+'<br>Under '+esc(under??"—")+'</div></div>';
 }).join("")+'<div class="notice"><b>RESEARCH COVERAGE CHECK</b><p>Game selection and prop retrieval are connected. A pick recommendation requires current player performance and opportunity data, opponent context, official availability, exact market price and a contrarian review. Missing evidence stays marked unknown — it is never invented.</p></div></div><div class="panel"><p class="eyebrow">RECENT-FORM SCOUTING</p><h2>Research leans — not picks</h2><div id="game-detail-recommendations" class="list"><p class="muted">Evaluating available evidence…</p></div></div>'+renderResearch(researchData)+'</div>';
}
async function loadPropsForGame(game){
 const statusResponse=await fetch("/api/status",{cache:"no-store"});
 const statusBody=await statusResponse.json();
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
 const response=await fetch("/api/fanduel/props?sport="+encodeURIComponent(game.sport)+"&limit=5",{cache:"no-store"});
 const body=await response.json();
 if(!response.ok)throw new Error(body.error||"Public player-prop sample is unavailable.");
 return body;
}
async function openGame(id){
 const game=state.events.find(g=>String(g.id)===String(id));if(!game)return;state.selected=game;
 const panel=$("game-detail");panel.classList.add("is-open");document.body.classList.add("game-detail-open");panel.innerHTML='<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button></div><div class="panel"><p class="eyebrow">LOADING GAME RESEARCH</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2><p class="muted">Fetching player props, ESPN game context and injury information…</p></div></div>';
 const [propsResult,researchResult]=await Promise.allSettled([
  loadPropsForGame(game),
  loadGameResearch(game,[])
 ]);
 let researchData=researchResult.status==="fulfilled"?researchResult.value:null;
 let propBody=propsResult.status==="fulfilled"?propsResult.value:null;
 if(!propBody){
  const feedError=String(propsResult.reason?.message||"No prop feed data returned.");
  const friendlyError=feedError.includes("key is not configured")?"The free-tier third-party player-prop feed is not connected yet. ESPN scores and schedules are independent and do not require this feed. No prop lines will be invented.":feedError;
  panel.innerHTML='<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button></div><div class="panel"><p class="eyebrow">PLAYER PROP FEED UNAVAILABLE</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2><p class="muted">'+esc(friendlyError)+'</p><p class="muted">No player prop lines are fabricated. The provider’s public sample or configured key is required for verified lines.</p></div>'+renderResearch(researchData)+'</div>';
  return;
 }
const rows=Array.isArray(propBody.data)?propBody.data:Array.isArray(propBody.props)?propBody.props:[];
 const matched=rows.filter(p=>String(p.event_id||p.eventId||p.game_id||p.gameId||"")===String(propBody.providerEventId||"")||matchPropToGame(p,game));
 if(!matched.length){
  panel.innerHTML='<div class="game-detail-page"><div class="game-detail-top"><button class="small" data-close-game>← Back to today’s games</button></div><div class="panel"><p class="eyebrow">PROP FEED COVERAGE</p><h2>'+esc(game.away.name)+' at '+esc(game.home.name)+'</h2><p class="muted">The feed returned '+rows.length+' '+esc(game.league)+' props, but did not provide a reliable event identifier or team matchup for this game. I will not attach another game’s props to this matchup.</p><p class="muted">Source: '+esc(propBody.source||"FanDuel API")+' · Retrieved '+esc(propBody.fetchedAt||"timestamp unavailable")+'</p></div>'+renderResearch(researchData)+'</div>';
  return;
 }
 if(researchResult.status==="fulfilled"){
  try{researchData=await loadGameResearch(game,matched);}catch(error){researchData={observedAt:new Date().toISOString(),errors:{research:error.message},coverage:{},injuries:null,playerLogs:{}};}
 }
 panel.innerHTML=renderProps(matched,game,propBody,researchData);
 renderRecommendations(matched,game,researchData);
}
$("game-refresh").addEventListener("click",loadGames);
$("game-sport-filters").addEventListener("click",event=>{const button=event.target.closest("[data-game-sport]");if(!button)return;state.sport=button.dataset.gameSport;$("game-sport-filters").querySelectorAll("button").forEach(b=>b.classList.toggle("selected",b===button));renderGames()});
$("game-grid").addEventListener("click",event=>{const button=event.target.closest("[data-game-id]");if(button)openGame(button.dataset.gameId)});
 document.addEventListener("click",event=>{if(event.target.closest("[data-close-game]")){$("game-detail").classList.remove("is-open");document.body.classList.remove("game-detail-open");state.selected=null;}});
loadGames();
setInterval(()=>{if(!document.hidden)loadGames()},20000);
})();