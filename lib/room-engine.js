import {makeBattleships,pauseBattleships,battleshipsAction,battleshipsSnapshot} from './battleships.js';
import {makeMemory,upgradeMemory,settleMemory,pauseMemory,memoryAction,memorySnapshot} from './memory.js';
import {makeHangman,hangmanAction,hangmanSnapshot} from './hangman.js';
import {makePictionary,settlePictionary,pictionaryAction,pictionarySnapshot} from './pictionary.js';
import {games} from './game-data.js';
import {INTRO_DURATION,INTRO_LEAD_IN} from './intro-timeline.js';

export const roster=[
 {id:'richard',name:'Richard',avatar:3,title:'The Big Claus'},
 {id:'stu',name:'Stu',avatar:1,title:'The Detail Elf'},
 {id:'jack',name:'Jack',avatar:0,title:'The Ringmaster'},
 {id:'lauren',name:'Lauren',avatar:2,title:'The Festive Spark'}
];
export class RoomError extends Error {constructor(message,status=400){super(message);this.status=status;}}
const fail=(text,status=400)=>{throw new RoomError(text,status);};
export function newRoom(){return{scoringVersion:2,stage:'lobby',intro:null,participants:[],players:roster.map(p=>({...p,owner:null,ready:false})),activeGame:null,rounds:{},ledger:[],commands:[]};}
const participants=room=>room.participants?.length?room.participants:roster.map(p=>p.id);
const stageAt=(room,now)=>room.stage==='intro'&&now>=room.intro?.endsAt||['briefing','playing','round_end'].includes(room.stage)&&!games.some(g=>g.id===room.activeGame)?'menu':room.stage;
export const gameById=id=>games.find(g=>g.id===id);
export const playerFor=(room,actor)=>room.players.find(p=>p.owner===actor.key);
export const hostFor=(room,actor)=>playerFor(room,actor)?.id==='jack';
const online=(player,presence,now)=>!!player.owner&&(presence[player.owner]||0)>now-20000;
// Include newly selected, ready players at a game boundary without changing a frozen round.
const nextParticipants=(room,presence,now)=>room.practice?['jack']:room.players.filter(p=>p.owner&&(p.id==='jack'||room.participants?.includes(p.id)||p.ready&&online(p,presence,now))).map(p=>p.id);
const differentGroup=(round,ids)=>!!round?.turns&&(new Set(round.turns).size!==ids.length||round.turns.some(id=>!ids.includes(id)));
const total=(room,id)=>room.ledger.filter(e=>e.player===id).reduce((n,e)=>n+e.points,0);
function legacyChampionship(room){
 const ids=new Set([...(room.participants||[]),...room.ledger.map(e=>e.player),...Object.values(room.rounds).flatMap(r=>r.turns||[])]);
 const battle=room.rounds.battleships;
 const rank=id=>battle?.complete&&!battle.solo?battle.results?.find(r=>r.player===id)?.rank??null:null;
 const standings=roster.filter(p=>ids.has(p.id)).map(p=>{
  const points=Object.fromEntries(games.map(g=>[g.id,room.ledger.filter(e=>e.player===p.id&&e.key.startsWith(g.id+':')).reduce((n,e)=>n+e.points,0)]));
  const score=total(room,p.id);return {id:p.id,score,points,adjustment:score-Object.values(points).reduce((n,v)=>n+v,0),battleRank:rank(p.id)};
 }).sort((a,b)=>b.score-a.score);
 const tied=standings.filter(p=>p.score===standings[0]?.score);
 const useBattle=tied.length>1&&tied.every(p=>p.battleRank!==null);
 const best=useBattle?Math.min(...tied.map(p=>p.battleRank)):null;
 const winners=(useBattle?tied.filter(p=>p.battleRank===best):tied).map(p=>p.id);
 return {standings,winners,tiebreak:useBattle&&winners.length===1?'battleships':null};
}

// Championship points are assigned once per completed competitive game, not per action.
const championshipScale=[10,6,3,0];
export function championship(room){
 if(room.scoringVersion!==2)return legacyChampionship(room);
 const ids=new Set([...(room.participants||[]),...Object.values(room.rounds).flatMap(r=>r.turns||[]),...room.ledger.map(e=>e.player)]);
 const standings=roster.filter(p=>ids.has(p.id)).map(p=>({id:p.id,score:0,points:Object.fromEntries(games.map(g=>[g.id,0])),raw:Object.fromEntries(games.map(g=>[g.id,0])),adjustment:0,battleRank:null}));
 const results={};
 for(const g of games){
  const r=room.rounds[g.id];if(!r?.complete)continue;
  const members=[...new Set(r.turns||[])];if(members.length<2||r.solo||r.practice)continue;
  const raw=id=>room.ledger.filter(e=>e.player===id&&e.key.startsWith(g.id+':')).reduce((n,e)=>n+e.points,0);
  const metric=id=>g.id==='memory'?(r.results?.find(x=>x.player===id)?.forfeited?-1e12:-(r.results?.find(x=>x.player===id)?.clicks??Infinity)):g.id==='battleships'?-(r.results?.find(x=>x.player===id)?.rank??Infinity):raw(id);
  const sorted=members.map(id=>({id,metric:metric(id),raw:raw(id)})).sort((a,b)=>b.metric-a.metric);
  if(sorted.some(x=>!Number.isFinite(x.metric)))continue;
  results[g.id]=sorted.map(x=>{
   const before=sorted.filter(y=>y.metric>x.metric).length,count=sorted.filter(y=>y.metric===x.metric).length;
   const points=r.results?.find(y=>y.player===x.id)?.forfeited?0:championshipScale.slice(before,before+count).reduce((a,b)=>a+b,0)/count;
   const row=standings.find(p=>p.id===x.id);row.points[g.id]=points;row.raw[g.id]=x.raw;row.score=Math.round((row.score+points)*12)/12;
   if(g.id==='battleships')row.battleRank=before+1;
   return{id:x.id,rank:before+1,points,raw:x.raw,metric:x.metric,last:before+count===sorted.length&&count<sorted.length};
  });
 }
 for(const row of standings){row.adjustment=room.ledger.filter(e=>e.player===row.id&&e.key.startsWith('adjust:')).reduce((n,e)=>n+e.points,0);row.score=Math.round((row.score+row.adjustment)*12)/12;}
 standings.sort((a,b)=>b.score-a.score);
 const latest=(room.completedOrder||[]).filter(id=>results[id]).at(-1);
 const before=p=>Math.round((p.score-(latest?p.points[latest]||0:0))*12)/12;
 for(const p of standings){p.rank=1+standings.filter(x=>x.score>p.score).length;p.movement=latest?1+standings.filter(x=>before(x)>before(p)).length-p.rank:0;}
 const tied=standings.filter(p=>p.score===standings[0]?.score).map(p=>p.id);
 const winners=room.finale?.winner&&tied.includes(room.finale.winner)?[room.finale.winner]:tied;
 if(room.finale?.winner)standings.sort((a,b)=>b.score-a.score||Number(b.id===room.finale.winner)-Number(a.id===room.finale.winner));
 return{standings,winners,results,tiebreak:room.finale?.winner?'sudden_death':null,version:2};
}
const tieQuestions=[
 ['How many gifts are given in total across all twelve verses of The Twelve Days of Christmas?',364],
 ['How many seconds are in exactly seven days?',604800],
 ['How many minutes are in a non-leap year?',525600],
 ['How many squares of all sizes are on a standard 8 by 8 chessboard?',204],
 ['How many centimetres are in exactly one mile?',160934.4],
 ['How many hours are in exactly 52 weeks?',8736],
 ['How many edges do twelve separate cubes have in total?',144],
 ['How many seconds are in exactly 31 days?',2678400]
];
function startFinale(room,now){
 if(room.practice)fail('End practice before revealing a championship winner.');
 const winners=championship(room).winners;
 if(room.scoringVersion!==2||winners.length<2||!Object.keys(championship(room).results||{}).length){room.stage='podium';room.podiumAt=now;return;}
 if(room.finale?.winner&&winners.length===1){room.stage='podium';room.podiumAt=now;return;}
 room.finale={eligible:winners,question:0,answers:{},revealed:false,winner:null};room.stage='tiebreak';
}
function finishTie(room){
 const f=room.finale;const target=tieQuestions[f.question%tieQuestions.length][1];
 const submitted=f.eligible.filter(id=>Number.isFinite(f.answers[id]));
 if(!submitted.length)fail('At least one answer is needed.');
 const best=Math.min(...submitted.map(id=>Math.abs(f.answers[id]-target)));
 const tied=submitted.filter(id=>Math.abs(f.answers[id]-target)===best);
 f.revealed=true;f.closest=tied;if(tied.length===1)f.winner=tied[0];
}

const normalise=s=>String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\b(the|a|an)\b/g,'').replace(/\s+/g,' ').trim();
const acceptedEmoji={0:['Home Alone'],1:['The Polar Express','Polar Express'],2:['Jingle Bells'],3:['Silent Night'],4:['Rudolph the Red Nosed Reindeer','Rudolph','Rudolph the Red Nose Reindeer'],5:['Frosty the Snowman','Frosty'],6:['The Grinch','How the Grinch Stole Christmas'],7:['Santa Claus Is Coming to Town','Santa Claus Is Coming to Town','Santa Claus Is Comin to Town','Santa Is Coming to Town']};
function score(room,player,points,key,source){const index=room.ledger.findIndex(e=>e.key===key&&e.player===player);const entry={key,player,points,source};if(index>=0)room.ledger[index]=entry;else room.ledger.push(entry);}
function current(room){const g=gameById(room.activeGame),r=room.rounds[room.activeGame];if(!g||!r||r.complete)fail('There is no active round.');return{g,r,c:g.cards[r.index]};}
export function transition(input,actor,command,presence={},now=Date.now()){
 const room=structuredClone(input);upgradeMemory(room);const type=command.type;
 room.stage=stageAt(room,now);
 settlePictionary(room.rounds.pictionary,now);
 settleMemory(room.rounds.memory,now);
 if(!actor.key)fail('Join the room first.',401);
 if(command.requestId&&room.commands.includes(command.requestId))return room;
 const me=playerFor(room,actor),isHost=hostFor(room,actor);
 if(type==='join'){
  const target=room.players.find(p=>p.id===command.player);if(!target)fail('Choose one of the four players.');
  if(me&&me.id!==target.id)fail('Leave your current player before choosing another name.');
  if(target.owner&&target.owner!==actor.key&&online(target,presence,now))fail(`${target.name} is already playing on another device.`,409);
  // An abandoned solo practice must not lock the whole team out. Reopen the
  // lobby without clearing scores, rounds or player ownership.
  const abandonedSolo=room.stage!=='lobby'&&room.participants?.length===1&&room.participants[0]==='jack'&&!online(room.players.find(p=>p.id==='jack'),presence,now);
  if(abandonedSolo){
   if(room.activeGame==='memory')pauseMemory(room.rounds.memory,now);
   if(room.activeGame==='battleships')pauseBattleships(room.rounds.battleships);
   const active=room.rounds[room.activeGame];if(active?.deadline){active.pausedMs=Math.max(0,active.deadline-now);active.deadline=null;}
   room.stage='lobby';room.intro=null;room.players.forEach(p=>p.ready=false);
  }
  if(room.stage!=='lobby'&&target.owner&&target.owner!==actor.key&&participants(room).includes(target.id))fail('That player is reserved for the current game. Ask Jack to reopen the lobby.',409);
  target.owner=actor.key;target.ready=true;
  // A fresh game menu has no frozen round roster yet; otherwise reserve the
  // selected name for the next lobby without changing a game in progress.
  if(['intro','menu'].includes(room.stage)&&!room.participants.includes(target.id))room.participants=nextParticipants(room,presence,now);
 }else if(type==='tie_answer'){
  const f=room.finale;if(room.stage!=='tiebreak'||!f||f.revealed||!me||!f.eligible.includes(me.id))fail('Only tied players may answer.',403);
  if(command.question!==f.question)fail('That question has moved on.',409);
  if(Object.hasOwn(f.answers,me.id))fail('Your answer is already locked.',409);
  if(typeof command.answer!=='number'||!Number.isFinite(command.answer)||command.answer<0||command.answer>1e12)fail('Enter a valid non-negative number.');
  f.answers[me.id]=command.answer;if(f.eligible.every(id=>Object.hasOwn(f.answers,id)))finishTie(room);
 }else if(type==='ready'){
  if(room.stage!=='lobby'||!me)fail('Choose your player in the lobby first.');me.ready=!!command.ready;
 }else if(type==='leave'){
  if(room.stage!=='lobby')fail('You can change players when Jack returns to the lobby.');if(me){me.owner=null;me.ready=false;}
 }else if(type.startsWith('battle_')){
  battleshipsAction(room,me,isHost,command,presence,now,fail,score);
 }else if(type.startsWith('memory_')){
  memoryAction(room,me,isHost,command,now,fail,score,presence);
 }else if(type.startsWith('hangman_')){
  hangmanAction(room,me,isHost,command,now,fail,score);
 }else if(type.startsWith('pictionary_')){
  pictionaryAction(room,me,isHost,command,now,fail,score);
 }else if(type==='answer'){
  if(room.stage!=='playing'||!me||!participants(room).includes(me.id))fail('Join an active game first.');const{g,r,c}=current(room);
  if(command.game!==g.id||command.index!==r.index)fail('That question has moved on. Please try the current one.',409);
  if(['pictionary','hangman','memory','battleships'].includes(g.id)||g.maxPoints!==1||r.revealed||!r.deadline||now>=r.deadline)fail('Answers are closed for this question.');
  if(r.answers[me.id])fail('Your answer is already locked in.',409);
  const answer=g.id==='quiz'?Number(command.answer):String(command.answer||'').trim();
  if(g.id==='quiz'&&(!Number.isInteger(answer)||!c.options[answer]))fail('Choose a valid answer.');
  if(g.id==='emoji'&&(!answer||answer.length>120))fail('Enter an answer of 1–120 characters.');
  r.answers[me.id]={value:answer};
 }else{
  if(!isHost)fail('Only Jack can control the games.',403);
  if(room.stage==='intro'&&!['lobby','reset','practice_end'].includes(type))fail('Lauren is fixing the logo. The games will open in a moment.');
  if(type==='tie_reveal'){
   if(room.stage!=='tiebreak'||room.finale?.revealed)fail('No open tie-break.');finishTie(room);
  }else if(type==='tie_next'){
   const f=room.finale;if(room.stage!=='tiebreak'||!f?.revealed)fail('Reveal the answer first.');
   if(f.winner){room.stage='podium';room.podiumAt=now;}else{f.eligible=f.closest;f.question++;f.answers={};f.revealed=false;f.closest=null;}
  }else if(type==='practice_start'){
   if(room.scoringVersion!==2||room.stage!=='lobby'||Object.keys(room.rounds).length||room.ledger.length)fail('Practice is available before a fresh championship.');
   room.practice=true;room.participants=['jack'];room.intro={startsAt:now+INTRO_LEAD_IN,endsAt:now+INTRO_LEAD_IN+INTRO_DURATION};room.stage='intro';
  }else if(type==='practice_end'){
   if(!room.practice)fail('There is no practice session.');room.practice=false;room.stage='lobby';room.intro=null;room.participants=[];room.activeGame=null;room.rounds={};room.ledger=[];room.completedOrder=[];room.podiumAt=null;room.finale=null;room.players.forEach(p=>p.ready=!!p.owner&&online(p,presence,now));
  }else if(type==='start'){
   if(room.stage!=='lobby')fail('The games have already started.');
   if(!me.ready||!online(me,presence,now))fail('Ready up as Jack before starting.');
   if(room.practice){room.practice=false;room.rounds={};room.ledger=[];room.completedOrder=[];room.podiumAt=null;room.finale=null;room.activeGame=null;}
   room.participants=room.players.filter(p=>p.ready&&online(p,presence,now)).map(p=>p.id);
   room.intro={startsAt:now+INTRO_LEAD_IN,endsAt:now+INTRO_LEAD_IN+INTRO_DURATION};room.stage='intro';
  }else if(type==='release'){
   if(room.stage!=='lobby')fail('Return to the lobby before releasing a player.');const p=room.players.find(p=>p.id===command.player);if(!p||p.id==='jack')fail('Choose a guest player.');p.owner=null;p.ready=false;
  }else if(type==='restart_game'){
   if(!['menu','briefing','playing','round_end','podium'].includes(room.stage))fail('Open the game menu before restarting a game.');
   const g=gameById(command.game),old=room.rounds[command.game];
   if(!g||!old||!['pictionary','hangman','memory','battleships'].includes(g.id))fail('Choose a game that has already been started.');
   if(command.roundId!==old.id)fail('That game has already changed. Refresh before restarting.',409);
   if(command.confirmRestart!==true)fail('Confirm that you want to restart this game and remove its automatic points.');
   // Switching to a restarted game must also freeze whichever game is open.
   if(room.activeGame==='memory')pauseMemory(room.rounds.memory,now);
   if(room.activeGame==='battleships')pauseBattleships(room.rounds.battleships);
   const active=room.rounds[room.activeGame];
   if(active?.deadline){active.pausedMs=Math.max(0,active.deadline-now);active.deadline=null;}
   room.participants=nextParticipants(room,presence,now);
   const create={pictionary:makePictionary,hangman:makeHangman,memory:makeMemory,battleships:makeBattleships}[g.id];
   room.rounds[g.id]={...create(participants(room)),briefingPending:true};
   room.ledger=room.ledger.filter(entry=>!entry.key.startsWith(`${g.id}:`));room.completedOrder=(room.completedOrder||[]).filter(id=>id!==g.id);
   room.activeGame=g.id;room.finale=null;room.stage='briefing';
  }else if(type==='choose'){
   if(!['menu','round_end'].includes(room.stage))fail('Return to the game menu first.');const g=gameById(command.game);if(!g)fail('Choose a game.');
   if(room.rounds[g.id]?.complete)fail('This round is complete. Reset the session to play it again.');
   // Only newly created rounds need the rules. Existing live rounds keep their
   // progress when this feature is deployed or a paused game is resumed.
   const fresh=!room.rounds[g.id];
   room.participants=nextParticipants(room,presence,now);
   if(!fresh&&differentGroup(room.rounds[g.id],room.participants))fail('This game has a different group. Restart just this game with the current players.',409);
   room.activeGame=g.id;room.rounds[g.id]??=g.id==='pictionary'?makePictionary(participants(room)):g.id==='hangman'?makeHangman(participants(room)):g.id==='memory'?makeMemory(participants(room)):g.id==='battleships'?makeBattleships(participants(room)):{index:0,revealed:false,deadline:null,pausedMs:null,answers:{},complete:false,performer:participants(room)[0]};
   if(fresh&&['pictionary','hangman','memory','battleships'].includes(g.id)){room.rounds[g.id].briefingPending=true;room.finale=null;}
   if(['pictionary','hangman','memory','battleships'].includes(g.id)&&differentGroup(room.rounds[g.id],participants(room)))fail('This game has a different group. Restart just this game with the current players.',409);
   if(g.id!=='battleships'&&!participants(room).includes(room.rounds[g.id].performer))room.rounds[g.id].performer=participants(room)[room.rounds[g.id].index%participants(room).length];room.stage=room.rounds[g.id].briefingPending?'briefing':'playing';
  }else if(type==='begin_game'){
   const r=room.rounds[room.activeGame];
   if(command.game!==room.activeGame||!r||command.roundId!==r.id)fail('That game has changed. Use the current rules screen.',409);
   if(room.stage!=='briefing'||!r.briefingPending)fail('The rules have already finished.',409);
   r.briefingPending=false;room.stage='playing';
  }else if(type==='menu'){
   if(room.activeGame==='memory')pauseMemory(room.rounds.memory,now);
   if(room.activeGame==='battleships')pauseBattleships(room.rounds.battleships);
   if(room.stage==='lobby')fail('Start the games from the lobby first.');if(room.activeGame&&room.rounds[room.activeGame]?.deadline){const r=room.rounds[room.activeGame];r.pausedMs=Math.max(0,r.deadline-now);r.deadline=null;}room.stage='menu';room.participants=nextParticipants(room,presence,now);
  }else if(type==='lobby'){
   if(room.activeGame==='memory')pauseMemory(room.rounds.memory,now);
   if(room.activeGame==='battleships')pauseBattleships(room.rounds.battleships);
   if(room.activeGame&&room.rounds[room.activeGame]?.deadline){const r=room.rounds[room.activeGame];r.pausedMs=Math.max(0,r.deadline-now);r.deadline=null;}room.stage='lobby';room.players.forEach(p=>p.ready=false);
  }else if(type==='podium'){
   if(room.activeGame==='memory')pauseMemory(room.rounds.memory,now);
   if(room.activeGame==='battleships')pauseBattleships(room.rounds.battleships);
   if(room.stage==='lobby')fail('Start the session first.');if(room.activeGame&&room.rounds[room.activeGame]?.deadline){const r=room.rounds[room.activeGame];r.pausedMs=Math.max(0,r.deadline-now);r.deadline=null;}startFinale(room,now);
  }else if(type==='reset'){
   room.scoringVersion=2;room.practice=false;room.finale=null;room.stage='lobby';room.intro=null;room.participants=[];room.activeGame=null;room.rounds={};room.ledger=[];room.completedOrder=[];room.podiumAt=null;room.players.forEach(p=>p.ready=false);
  }else if(type==='adjust'){
   if(room.practice)fail('Practice cannot change championship scores.');
   if(!room.players.some(p=>p.id===command.player)||!Number.isInteger(command.points)||Math.abs(command.points)>100||command.points===0)fail('Choose a player and a whole score adjustment from -100 to 100.');
   const reason=String(command.reason||'').trim().slice(0,100);if(!reason)fail('Add a reason for the adjustment.');score(room,command.player,command.points,`adjust:${command.requestId}`,reason);room.finale=null;if(room.stage==='tiebreak')room.stage='menu';
  }else{
   if(room.stage!=='playing')fail('Open a game first.');const{g,r,c}=current(room);
   if(command.game!==g.id||command.index!==r.index)fail('This card has moved on. Your screen is refreshing.',409);
   if(g.id==='battleships')fail('Use the Battleships controls for this fleet.');
   if(g.id==='memory')fail('Use the Memory Match controls for this board.');
   if(g.id==='hangman')fail('Use the Hangman controls for this word.');
   if(g.id==='pictionary'&&type!=='timer')fail('Use the Pictionary controls for this drawing.');
   if(g.id==='pictionary'&&command.roundId!==r.id)fail('That drawing has moved on. Your screen is refreshing.',409);
   if(type==='timer'){
    if(g.id==='pictionary'&&!r.deadline&&r.pausedMs===null)fail('The drawer must reveal their word to start the timer.');
    if(r.revealed)fail('This card is already revealed.');
    if(r.deadline){r.pausedMs=Math.max(0,r.deadline-now);r.deadline=null;}
    else{if(r.pausedMs===0)fail('Time is up. Reveal the result or move on.');r.deadline=now+(r.pausedMs??g.seconds*1000);r.pausedMs=null;}
   }else if(type==='reveal'){
    if(r.revealed)return room;r.revealed=true;r.deadline=null;r.pausedMs=null;
    if(g.maxPoints===1)for(const p of room.players.filter(p=>participants(room).includes(p.id))){const a=r.answers[p.id];const correct=!!a&&(g.id==='quiz'?a.value===c.answer:(acceptedEmoji[r.index]||[c.answer]).some(x=>normalise(x)===normalise(a.value)));score(room,p.id,correct?1:0,`${g.id}:${r.index}`,`${g.short} · card ${r.index+1}`);}
   }else if(type==='performer'){
    if(g.maxPoints===1||r.deadline||r.pausedMs!==null||r.revealed)fail('Choose the performer before starting the timer.');if(!participants(room).includes(command.player))fail('Choose a player taking part in this session.');r.performer=command.player;
   }else if(type==='award'){
    if(g.maxPoints===1||!Number.isInteger(command.points)||command.points<0||command.points>3)fail('Choose 0, 1, 2 or 3 points for this challenge.');
    r.revealed=true;r.deadline=null;r.pausedMs=null;score(room,r.performer,command.points,`${g.id}:${r.index}`,`${g.short} · card ${r.index+1}`);
   }else if(type==='next'){
    if(!r.revealed)fail(g.maxPoints===1?'Reveal the answer before moving on.':'Award points (including 0) before moving on.');
    if(r.index>=g.cards.length-1){r.complete=true;room.stage='round_end';}else{r.index++;r.revealed=false;r.deadline=null;r.pausedMs=null;r.answers={};r.performer=participants(room)[r.index%participants(room).length];}
   }else fail('Unknown room action.');
  }
 }
 if(room.scoringVersion===2&&room.activeGame&&room.rounds[room.activeGame]?.complete){room.completedOrder=[...new Set([...(room.completedOrder||[]),room.activeGame])];}
 if(command.requestId)room.commands=[...room.commands,command.requestId].slice(-150);
 return room;
}
export function snapshot(room,actor,presence={},now=Date.now(),version=0){
 if(room.rounds.memory&&room.rounds.memory.rulesVersion!==2){room=structuredClone(room);upgradeMemory(room);}
 const me=playerFor(room,actor);const isHost=hostFor(room,actor);
 const champ=championship(room),f=room.finale;
 const players=room.players.map(p=>({id:p.id,name:p.name,avatar:p.avatar,title:p.title,taken:online(p,presence,now),ready:p.ready,online:online(p,presence,now),score:room.scoringVersion===2?(champ.standings.find(x=>x.id===p.id)?.score||0):total(room,p.id),me:p.id===me?.id}));
 const result={stage:stageAt(room,now),intro:room.intro||null,participants:participants(room),version,serverTime:now,me:me?.id||null,isHost,players,readyCount:players.filter(p=>p.ready&&p.online).length,allReady:players.every(p=>p.ready&&p.online),canStart:isHost&&room.stage==='lobby'&&!!me?.ready&&online(me,presence,now),activeGame:room.activeGame,games:games.map(g=>({id:g.id,name:g.name,short:g.short,description:g.description,icon:g.icon,instructions:g.instructions,roundId:room.rounds[g.id]?.id||null,seconds:g.seconds,cards:g.id==='pictionary'?(room.rounds.pictionary?.turns.length||participants(room).length*2):g.id==='hangman'?(room.rounds.hangman?.turns.length||participants(room).length):g.id==='memory'?24:g.id==='battleships'?Math.max(2,participants(room).length):g.cards.length,maxPoints:g.maxPoints,complete:!!room.rounds[g.id]?.complete,needsRestart:differentGroup(room.rounds[g.id],nextParticipants(room,presence,now)),progress:g.id==='battleships'?(room.rounds.battleships?.phase==='battle'?1:0):g.id==='memory'?(room.rounds.memory?.phase!=='ready'&&!!room.rounds.memory?1:0):room.rounds[g.id]?.index||0})),round:null,championship:champ,scoringVersion:room.scoringVersion||1,practice:!!room.practice,podiumAt:room.podiumAt||null,finale:f?{eligible:f.eligible,question:f.question,prompt:tieQuestions[f.question%tieQuestions.length][0],submitted:Object.keys(f.answers),myAnswer:me?f.answers[me.id]??null:null,revealed:f.revealed,answer:f.revealed?tieQuestions[f.question%tieQuestions.length][1]:null,answers:f.revealed?f.answers:null,closest:f.revealed?f.closest:null,winner:f.winner}:null,recentScores:isHost?room.ledger.slice(-8):[]};
 const g=gameById(room.activeGame),r=room.rounds[room.activeGame];
 if(g?.id==='battleships'&&r){result.round=battleshipsSnapshot(r,me,now,room.scoringVersion);}
 else if(g?.id==='memory'&&r){result.round=memorySnapshot(r,me,now,room.scoringVersion);}
 else if(g?.id==='hangman'&&r){result.round=hangmanSnapshot(r,me,room.ledger,room.scoringVersion);}
 else if(g?.id==='pictionary'&&r){result.round=pictionarySnapshot(r,me,now,room.ledger,room.scoringVersion);}
 else if(g&&r){const c=g.cards[r.index];result.round={game:g.id,index:r.index,total:g.cards.length,revealed:r.revealed,deadline:r.deadline,pausedMs:r.pausedMs,seconds:g.seconds,complete:r.complete,performer:r.performer,question:c.q,options:c.options||null,category:c.category||null,note:g.id==='pitch'||r.revealed?c.note:null,answer:r.revealed?(g.id==='quiz'?c.options[c.answer]:c.answer||null):null,correctOption:r.revealed&&g.id==='quiz'?c.answer:null,myAnswer:me?r.answers[me.id]?.value??null:null,answered:Object.keys(r.answers),answers:r.revealed?r.answers:null,awards:r.revealed?room.ledger.filter(e=>e.key===`${g.id}:${r.index}`):[]};}
 return result;
}
