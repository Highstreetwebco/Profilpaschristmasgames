import test from 'node:test';
import assert from 'node:assert/strict';
import {newRoom,transition,snapshot,roster,championship} from '../lib/room-engine.js';
import {INTRO_DURATION,INTRO_LEAD_IN,introPhase} from '../lib/intro-timeline.js';
const time=1800000000000;
const actors=Object.fromEntries(roster.map(p=>[p.id,{key:'session:'+p.id}]));
const seen=Object.fromEntries(Object.values(actors).map(a=>[a.key,time]));
const command=(type,extra={})=>({type,requestId:crypto.randomUUID(),...extra});
function change(r,who,type,extra={},now=time){return transition(r,actors[who],command(type,extra),seen,now);}
function readyRoom(){let r=newRoom();for(const p of roster)r=change(r,p.id,'join',{player:p.id});return r;}
function playing(id='memory'){let r=readyRoom();r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);r=change(r,'jack','choose',{game:id});return change(r,'jack','begin_game',{game:id,roundId:r.rounds[id].id});}
test('all four actors see readiness and only Jack can start',()=>{let r=newRoom();r=change(r,'richard','join',{player:'richard'});assert.equal(snapshot(r,actors.lauren,seen,time).readyCount,1);assert.throws(()=>change(r,'richard','start'),/Only Jack/);r=change(r,'jack','join',{player:'jack'});assert.equal(snapshot(r,actors.jack,seen,time).canStart,true);r=change(r,'stu','join',{player:'stu'});r=change(r,'lauren','join',{player:'lauren'});r=change(r,'jack','start');for(const a of Object.values(actors)){assert.equal(snapshot(r,a,seen,time).stage,'intro');assert.equal(snapshot(r,a,seen,r.intro.endsAt).stage,'menu');}});
test('any anonymous browser can select Jack; authority follows the selected name',()=>{let r=newRoom();r=change(r,'stu','join',{player:'jack'});assert.equal(snapshot(r,actors.stu,seen,time).isHost,true);assert.equal(snapshot(r,actors.jack,seen,time).isHost,false);assert.throws(()=>change(r,'jack','join',{player:'jack'}),/already playing/);r=change(r,'stu','leave');assert.equal(snapshot(r,actors.stu,seen,time).isHost,false);r=change(r,'lauren','join',{player:'jack'});assert.equal(snapshot(r,actors.lauren,seen,time).isHost,true);});
test('players cannot steal an active name or control host operations',()=>{let r=newRoom();r=change(r,'richard','join',{player:'richard'});assert.throws(()=>change(r,'lauren','join',{player:'richard'}),/already playing/);const active=playing();for(const type of['choose','timer','next','reveal','award','menu','lobby','podium','reset','adjust','release'])assert.throws(()=>change(active,'stu',type,{game:'memory',index:0}),/Only Jack/);});
test('an offline Jack slot can be reclaimed in the lobby without an account',()=>{let r=newRoom();r=change(r,'jack','join',{player:'jack'});const expired={...seen,'session:jack':time-21000};assert.equal(snapshot(r,actors.stu,expired,time).players.find(p=>p.id==='jack').taken,false);r=transition(r,actors.stu,command('join',{player:'jack'}),expired,time);assert.equal(snapshot(r,actors.stu,seen,time).isHost,true);assert.equal(snapshot(r,actors.jack,seen,time).isHost,false);assert.throws(()=>change(r,'jack','reset'),/Only Jack/);});
test('a disconnected guest is excluded without blocking Jack; reconnect restores identity',()=>{const r=readyRoom(),expired={...seen,'session:stu':time-21000};assert.equal(snapshot(r,actors.jack,expired,time).readyCount,3);const started=transition(r,actors.jack,command('start'),expired,time);assert.deepEqual(started.participants,['richard','jack','lauren']);assert.equal(snapshot(r,actors.stu,seen,time).me,'stu');assert.equal(snapshot(r,actors.stu,seen,time).allReady,true);});
test('leaving, host slot release, return to lobby and reset affect all clients',()=>{let r=readyRoom();r=change(r,'jack','release',{player:'stu'});assert.equal(snapshot(r,actors.stu,seen,time).me,null);r=change(r,'stu','join',{player:'stu'});r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);r=change(r,'jack','adjust',{player:'lauren',points:3,reason:'Bonus'});r=change(r,'jack','lobby');assert.equal(snapshot(r,actors.lauren,seen,time).players.find(p=>p.id==='lauren').score,3);assert.equal(snapshot(r,actors.stu,seen,time).readyCount,0);r=change(r,'jack','reset');assert.equal(r.ledger.length,0);assert.equal(r.players.filter(p=>p.owner).length,4);});


test('solo host enters Battleships after a shared, refresh-safe intro',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});
 assert.equal(snapshot(r,actors.jack,seen,time).canStart,true);
 r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);
 assert.deepEqual(r.participants,['jack']);
 assert.equal(snapshot(r,actors.jack,seen,r.intro.endsAt-1).stage,'intro');
 assert.throws(()=>change(r,'jack','choose',{game:'battleships'},r.intro.endsAt-1),/Lauren is fixing/);
 r=change(r,'jack','choose',{game:'battleships'});
 assert.equal(r.rounds.battleships.solo,true);
 assert.equal(r.rounds.battleships.phase,'setup');
});
test('start requires Jack to be ready; duplicate start keeps the same intro clock',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});
 r=change(r,'jack','ready',{ready:false});
 assert.equal(snapshot(r,actors.jack,seen,time).canStart,false);
 assert.throws(()=>change(r,'jack','start'),/Ready up/);
 r=change(r,'jack','ready',{ready:true});
 const start=command('start');r=transition(r,actors.jack,start,seen,time);
 const again=transition(r,actors.jack,start,seen,time+1000);
 assert.deepEqual(again.intro,r.intro);
 assert.throws(()=>change(r,'jack','menu'),/Lauren is fixing/);
 const stopped=change(r,'jack','reset');assert.equal(stopped.stage,'lobby');assert.equal(stopped.intro,null);
});
test('returning to the lobby replays the entrance and preserves scores',()=>{
 let r=playing();r=change(r,'jack','adjust',{player:'jack',points:2,reason:'Bonus'});r=change(r,'jack','lobby');
 for(const p of roster)r=change(r,p.id,'ready',{ready:true});
 r=change(r,'jack','start',{},time+1000);
 assert.equal(r.stage,'intro');assert.equal(r.intro.startsAt,time+1000+INTRO_LEAD_IN);assert.equal(r.ledger[0].points,2);
});
test('entrance phases preserve the requested action order',()=>{
 assert.deepEqual([-1,0,1200,5000,5900,7800,8900,10400,12000,16000,17100].map(introPhase),['ready','jump-out','run-in','throw-rope','pull','drop','throw-logo','celebrate','run-back','jump-back','done']);
});


test('restarting a single game replaces only its automatic points and rejects stale or unauthorised requests',()=>{
 for(const game of ['pictionary','hangman','memory','battleships']){
  let r=playing(game),old=r.rounds[game];
  r.rounds.other={marker:'keep me'};
  r.ledger=[{key:`${game}:${old.id}:ranking`,player:'jack',points:5,source:game},{key:'other:score',player:'stu',points:3,source:'other'},{key:'adjust:manual',player:'jack',points:2,source:'manual'}];
  const details={game,roundId:old.id,confirmRestart:true};
  assert.throws(()=>change(r,'stu','restart_game',details),/Only Jack/);
  assert.throws(()=>change(r,'jack','restart_game',{...details,confirmRestart:false}),/Confirm/);
  assert.throws(()=>change(r,'jack','restart_game',{...details,roundId:'old'}),/already changed/);
  const action=command('restart_game',details);r=transition(r,actors.jack,action,seen,time);
  assert.notEqual(r.rounds[game].id,old.id);assert.equal(r.stage,'briefing');assert.equal(r.activeGame,game);
  assert.deepEqual(r.ledger.map(e=>e.key),['other:score','adjust:manual']);assert.deepEqual(r.rounds.other,{marker:'keep me'});
  assert.equal(snapshot(r,actors.jack,seen,time).games.find(g=>g.id===game).roundId,r.rounds[game].id);
  assert.deepEqual(transition(r,actors.jack,action,seen,time),r);
  assert.throws(()=>change(r,'jack','restart_game',details),/already changed/);
 }
});
test('replaying a completed game pauses the current game and preserves its progress',()=>{
 let r=playing('memory');r.rounds.memory.complete=true;r.rounds.memory.phase='complete';const memoryId=r.rounds.memory.id;
 r=change(r,'jack','menu');r=change(r,'jack','choose',{game:'pictionary'});
 r.rounds.pictionary.deadline=time+70000;r.rounds.pictionary.strokes=[{id:'saved-drawing'}];
 r=change(r,'jack','restart_game',{game:'memory',roundId:memoryId,confirmRestart:true});
 assert.equal(r.rounds.pictionary.deadline,null);assert.equal(r.rounds.pictionary.pausedMs,70000);
 assert.deepEqual(r.rounds.pictionary.strokes,[{id:'saved-drawing'}]);assert.equal(r.rounds.memory.phase,'ready');
 assert.equal(r.ledger.length,0);
});


test('late player can select a free name at a fresh game menu without restarting',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);
 r=change(r,'stu','join',{player:'stu'});assert.equal(snapshot(r,actors.stu,seen,time).me,'stu');assert.deepEqual(r.participants,['stu','jack']);assert.equal(r.stage,'menu');
});
test('late selection during a live round reserves the name without altering its roster or score',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);r=change(r,'jack','choose',{game:'memory'});r=change(r,'jack','begin_game',{game:'memory',roundId:r.rounds.memory.id});const id=r.rounds.memory.id;
 r=change(r,'stu','join',{player:'stu'});assert.equal(snapshot(r,actors.stu,seen,time).me,'stu');assert.deepEqual(r.participants,['jack']);assert.equal(r.rounds.memory.id,id);assert.equal(r.stage,'playing');
});
test('an abandoned solo room reopens without clearing the score or round',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);r=change(r,'jack','choose',{game:'memory'});r=change(r,'jack','adjust',{player:'jack',points:2,reason:'Practice bonus'});const id=r.rounds.memory.id;
 const expired={...seen,'session:jack':time-21000};r=transition(r,actors.stu,command('join',{player:'stu'}),expired,time);
 assert.equal(r.stage,'lobby');assert.equal(r.rounds.memory.id,id);assert.equal(r.ledger[0].points,2);assert.equal(snapshot(r,actors.stu,expired,time).me,'stu');
});


test('Jack can start immediately and players arriving during intro join the first game',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});r=change(r,'jack','start');
 for(const id of ['stu','richard','lauren'])r=change(r,id,'join',{player:id},time+100);
 assert.deepEqual(r.participants,roster.map(p=>p.id));
 r=change(r,'jack','choose',{game:'pictionary'},r.intro.endsAt);assert.equal(r.rounds.pictionary.turns.length,8);
 for(const id of ['stu','richard','lauren'])assert.equal(snapshot(r,actors[id],seen,r.intro.endsAt).isHost,false);
});
test('late arrival joins the next game; a paused solo game can restart for the full team',()=>{
 let r=change(newRoom(),'jack','join',{player:'jack'});r=change(r,'jack','start',{},time-INTRO_DURATION-INTRO_LEAD_IN);r=change(r,'jack','choose',{game:'memory'});r=change(r,'jack','begin_game',{game:'memory',roundId:r.rounds.memory.id});
 const old=r.rounds.memory.id;r=change(r,'stu','join',{player:'stu'});assert.deepEqual(r.participants,['jack']);
 r=change(r,'jack','menu');assert.deepEqual(r.participants,['stu','jack']);
 assert.equal(snapshot(r,actors.jack,seen,time).games.find(g=>g.id==='memory').needsRestart,true);
 r=change(r,'jack','choose',{game:'hangman'});assert.deepEqual(r.rounds.hangman.turns,['stu','jack']);
 r=change(r,'jack','restart_game',{game:'memory',roundId:old,confirmRestart:true});assert.deepEqual(r.rounds.memory.turns,['stu','jack']);assert.notEqual(r.rounds.memory.id,old);
});


test('championship totals all games and resolves a tied lead by completed competitive Battleships placing',()=>{
 let r=readyRoom();r.scoringVersion=1;r.participants=roster.map(p=>p.id);r.rounds.battleships={complete:true,solo:false,turns:r.participants,results:[{player:'stu',rank:1,points:5},{player:'jack',rank:2,points:3},{player:'richard',rank:3,points:1},{player:'lauren',rank:4,points:0}]};
 r.ledger=[{key:'pictionary:x:0',player:'jack',points:1},{key:'hangman:y:0',player:'jack',points:1},{key:'memory:z:ranking',player:'jack',points:3},{key:'battleships:b:ranking',player:'jack',points:3},{key:'memory:z:ranking',player:'stu',points:3},{key:'battleships:b:ranking',player:'stu',points:5},{key:'adjust:bonus',player:'richard',points:2}];
 const result=championship(r);assert.deepEqual(result.winners,['stu']);assert.equal(result.tiebreak,'battleships');assert.equal(result.standings.find(p=>p.id==='jack').score,8);assert.equal(result.standings.find(p=>p.id==='richard').adjustment,2);assert.equal(result.standings.find(p=>p.id==='lauren').score,0);assert.deepEqual(snapshot(r,actors.jack,seen,time).championship,result);
 r.rounds.battleships.complete=false;assert.deepEqual(championship(r).winners,['stu','jack']);assert.equal(championship(r).tiebreak,null);
});


test('equal-weight championship shares tied places and ignores solo or unfinished rounds',()=>{
 let r=readyRoom();r.participants=roster.map(p=>p.id);r.rounds.pictionary={complete:true,turns:r.participants};r.rounds.memory={rulesVersion:2,phase:'complete',boards:{},complete:true,turns:r.participants,results:[{player:'jack',clicks:24},{player:'stu',clicks:24},{player:'richard',clicks:30},{player:'lauren',clicks:40}]};r.rounds.hangman={complete:false,turns:r.participants};r.rounds.battleships={complete:true,solo:true,turns:['jack']};
 r.ledger=[{key:'pictionary:x:0',player:'jack',points:2},{key:'pictionary:x:1',player:'stu',points:2},{key:'hangman:x:1',player:'richard',points:100}];const c=championship(r);assert.equal(c.standings.find(p=>p.id==='jack').score,16);assert.equal(c.standings.find(p=>p.id==='stu').score,16);assert.deepEqual(c.winners,['stu','jack']);assert.equal(c.standings.find(p=>p.id==='richard').score,4.5);assert.equal(c.results.battleships,undefined);
 r.stage='menu';r=change(r,'jack','podium');assert.equal(r.stage,'tiebreak');assert.equal(snapshot(r,actors.stu,seen,time).finale.answer,null);
 r=change(r,'stu','tie_answer',{question:0,answer:360});assert.equal(snapshot(r,actors.jack,seen,time).finale.answers,null);r=change(r,'jack','tie_answer',{question:0,answer:368});assert.equal(r.finale.winner,null);r=change(r,'jack','tie_next');assert.equal(r.finale.question,1);r=change(r,'stu','tie_answer',{question:1,answer:604800});r=change(r,'jack','tie_answer',{question:1,answer:600000});assert.equal(r.finale.winner,'stu');r=change(r,'jack','tie_next');assert.equal(r.stage,'podium');assert.deepEqual(championship(r).winners,['stu']);
});


test('practice is isolated from the championship and cannot alter its scores',()=>{let r=readyRoom();r=change(r,'jack','practice_start');assert.deepEqual(r.participants,['jack']);r=change(r,'jack','choose',{game:'hangman'},r.intro.endsAt);assert.deepEqual(r.rounds.hangman.turns,['jack']);assert.throws(()=>change(r,'jack','adjust',{player:'jack',points:5,reason:'practice'}),/Practice/);r=change(r,'jack','practice_end');assert.equal(r.stage,'lobby');assert.equal(r.ledger.length,0);assert.equal(Object.keys(r.rounds).length,0);assert.equal(r.players.filter(p=>p.owner).length,4);});


test('championship movement records rank change after each game',()=>{let r=readyRoom();r.participants=roster.map(p=>p.id);r.rounds.pictionary={complete:true,turns:r.participants};r.rounds.hangman={complete:true,turns:r.participants};r.completedOrder=['pictionary','hangman'];r.ledger=[{key:'pictionary:x',player:'jack',points:4},{key:'pictionary:x',player:'stu',points:2},{key:'hangman:x',player:'stu',points:6},{key:'hangman:x',player:'lauren',points:3}];const c=championship(r);assert.equal(c.standings[0].id,'stu');assert.equal(c.standings[0].rank,1);assert.equal(c.standings[0].movement,1);assert.equal(c.standings.find(p=>p.id==='jack').movement,-1);});
