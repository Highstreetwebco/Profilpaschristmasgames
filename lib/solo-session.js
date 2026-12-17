import {newRoom,transition,snapshot} from './room-engine.js';

// Browser-only practice: no network, shared player token or live room is used.
const KEY='profilpas-christmas-2026:isolated-solo-v1';
const actor={key:'local-solo-jack'};
export function createSoloSession(storage,clock=()=>Date.now()){
 let state,version=0;
 try{const saved=JSON.parse(storage?.getItem(KEY)||'null');if(saved?.room?.scoringVersion===2&&saved.room.players?.some(p=>p.id==='jack'&&p.owner===actor.key)){state=saved.room;version=saved.version||0;}}catch{}
 const persist=()=>{try{storage?.setItem(KEY,JSON.stringify({room:state,version}));}catch{}};
 if(!state){const now=clock();state=transition(newRoom(),actor,{type:'join',player:'jack'},{[actor.key]:now},now);persist();}
 function request(command){
  const now=clock(),presence={[actor.key]:now};
  try{
   if(command){
    if(command.type==='join'&&command.player!=='jack'||command.type==='leave')throw Object.assign(new Error('This private practice room is for Jack only.'),{status:403});
    if(command.type==='adjust'||command.type==='podium'||command.type.startsWith('tie_'))throw Object.assign(new Error('Solo practice never awards championship points.'),{status:400});
    let input=state,action=command;
    if(command.type==='start'&&state.stage==='lobby'){
     if(!Object.keys(state.rounds).length)action={...command,type:'practice_start'};
     else input={...state,practice:false}; // Reopen the intro while retaining local practice progress.
    }
    state=transition(input,actor,action,presence,now);
    if(action.type==='start'||action.type==='practice_start')state.practice=true;
    if(action.type==='reset'){state=transition(state,actor,{type:'join',player:'jack'},presence,now);}
    version++;persist();
   }
   return {status:200,data:snapshot(state,actor,presence,now,version)};
  }catch(error){return {status:error.status||400,data:{error:error.message||'Practice action failed.'}};}
 }
 return {request};
}
let localSession;
export function soloFetch(init={}){
 if(!localSession){let storage;try{storage=globalThis.sessionStorage;}catch{}localSession=createSoloSession(storage);}
 let command;try{if((init.method||'GET').toUpperCase()==='POST')command=JSON.parse(init.body);}catch{return Promise.resolve(new Response(JSON.stringify({error:'Invalid practice action.'}),{status:400,headers:{'Content-Type':'application/json'}}));}
 const {status,data}=localSession.request(command);
 return Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}}));
}
