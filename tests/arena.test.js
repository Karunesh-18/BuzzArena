import {test} from 'node:test';
import assert from 'node:assert/strict';
import {io} from 'socket.io-client';
import {createArena} from '../server/index.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,networkInterfaces} from 'node:os';
import {join} from 'node:path';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const waitFor=async fn=>{for(let i=0;i<100;i++){if(fn())return;await sleep(15)}throw Error('State did not arrive')};
const send=(s,e,d={})=>new Promise((r,j)=>s.timeout(3000).emit(e,d,(err,result)=>err?j(err):r(result)));
test('full quiz workflow including role isolation, ordering, private answers, scoring, undo and persistence',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'buzzarena-'));let arena;let clients=[];
  try{
    arena=await createArena({port:0,dbPath:join(dir,'arena.sqlite')});
    const make=async(base='http://127.0.0.1:'+arena.port,origin=base)=>{
      const s=io(base,{transports:['websocket'],extraHeaders:{Origin:origin},reconnection:false});
      clients.push(s);s.on('player:state',g=>s.player=g);s.on('host:state',g=>s.host=g);
      s.on('latency:probe',ack=>ack());
      await new Promise((r,j)=>{s.once('connect',r);s.once('connect_error',j)});return s;
    };
    const h=await make(),a=await make(),b=await make();
    assert.equal((await send(h,'host:join')).ok,true);await waitFor(()=>h.host);
    const pa=await send(a,'player:join',{name:'Alice'});assert.ok(pa.token);
    await sleep(500);assert.equal((await send(b,'player:join',{name:'alice'})).ok,false);
    await sleep(500);const pb=await send(b,'player:join',{name:'Bob'});assert.ok(pb.token);
    await waitFor(()=>a.player?.players.length===2&&b.player);
    assert.equal(a.player.phase,'open');
    await send(h,'host:lock');await waitFor(()=>a.player.phase==='locked');
    assert.equal((await send(a,'host:open')).ok,false);
    assert.equal((await send(a,'host:join')).ok,false);
    assert.equal((await send(a,'buzz',{round:1,gate:a.player.gate})).ok,false);
    assert.equal((await send(h,'host:open',{random:true})).ok,true);
    await waitFor(()=>a.player.phase==='countdown');
    assert.equal((await send(a,'buzz',{round:1,gate:a.player.gate})).ok,false);
    await send(h,'host:lock');await waitFor(()=>a.player.phase==='locked');
    await send(h,'host:open');await waitFor(()=>a.player.phase==='open'&&b.player.phase==='open');
    const gate=a.player.gate;
    assert.equal((await send(a,'buzz',{round:1,gate})).position,1);
    assert.equal((await send(b,'buzz',{round:1,gate})).position,2);
    assert.equal((await send(a,'buzz',{round:1,gate})).ok,false);
    assert.equal((await send(a,'answer',{round:1,answer:'verbal'})).ok,false);
    assert.equal((await send(b,'answer',{round:1,answer:'CLASSIFIED'})).ok,true);
    assert.equal((await send(b,'answer',{round:1,answer:'replacement'})).ok,false);
    await waitFor(()=>h.host.rounds[0].buzzes[1].answer==='CLASSIFIED'&&b.player.submitted);
    assert.ok(!JSON.stringify(a.player).includes('CLASSIFIED'));assert.ok(!JSON.stringify(b.player).includes('CLASSIFIED'));
    assert.ok(!('totals'in a.player));assert.ok(!('rounds'in a.player));
    assert.ok(!JSON.stringify(h.host).includes(pa.token));
    assert.ok(h.host.buzzes[1].ms>=h.host.buzzes[0].ms);
    const aid=a.player.me,bid=b.player.me;
    await send(h,'host:next');await waitFor(()=>a.player.round===2);assert.equal(a.player.phase,'open');
    assert.equal((await send(a,'buzz',{round:1,gate})).ok,false);
    assert.equal((await send(b,'answer',{round:1,answer:'late'})).ok,false);
    assert.equal((await send(h,'host:score',{round:1,points:{[aid]:5,[bid]:2.5}})).ok,true);
    assert.equal((await send(h,'host:score',{round:2,points:{[aid]:-2.5,[bid]:-5}})).ok,true);
    await waitFor(()=>h.host.totals[aid]===2.5&&h.host.totals[bid]===-2.5);
    assert.equal((await send(h,'host:score',{round:1,points:{[aid]:1.25,[bid]:0}})).ok,true);
    await waitFor(()=>h.host.totals[aid]===-1.25&&h.host.totals[bid]===-5);
    assert.equal((await send(h,'host:undo')).ok,true);
    await waitFor(()=>h.host.totals[aid]===2.5&&h.host.totals[bid]===-2.5);
    b.disconnect();const b2=await make();assert.equal((await send(b2,'player:join',{token:pb.token})).ok,true);
    await waitFor(()=>b2.player?.me===bid);assert.equal(b2.player.round,2);
    // Network access must not grant host role or dashboard.
    let ip;try{ip=Object.values(networkInterfaces()).flat().find(n=>n.family==='IPv4'&&!n.internal)?.address;}catch{}
    if(ip){const lan='http://'+ip+':'+arena.port;const outsider=await make(lan);assert.equal((await send(outsider,'host:join')).ok,false);assert.equal((await fetch(lan+'/host')).status,403);assert.equal((await fetch(lan+'/api/network')).status,403);}
    assert.equal((await fetch('http://127.0.0.1:'+arena.port+'/api/health')).status,200);
    const fakeLan=io('http://127.0.0.1:'+arena.port,{transports:['websocket'],extraHeaders:{Host:'192.168.1.50:'+arena.port,Origin:'http://192.168.1.50:'+arena.port},reconnection:false});clients.push(fakeLan);
    await new Promise((r,j)=>{fakeLan.once('connect',r);fakeLan.once('connect_error',j)});
    assert.equal((await send(fakeLan,'host:join')).ok,false);
    for(const c of clients)c.disconnect();clients=[];await arena.close();arena=null;
    arena=await createArena({port:0,dbPath:join(dir,'arena.sqlite')});
    const restored=await make();await send(restored,'host:join');await waitFor(()=>restored.host);
    assert.equal(restored.host.round,2);assert.equal(restored.host.totals[aid],2.5);assert.equal(restored.host.rounds[0].buzzes[1].answer,'CLASSIFIED');assert.equal(restored.host.phase,'open');
    assert.equal((await send(restored,'host:newgame')).ok,true);await waitFor(()=>restored.host.round===1&&restored.host.players.length===0);
  }finally{for(const c of clients)c.disconnect();if(arena)await arena.close();rmSync(dir,{recursive:true,force:true});}
});
for(const scenario of ['duplicate next round','conflicting scores','manual lock after restart','second startup on busy port']){
  test(scenario,async t=>{
    const dir=mkdtempSync(join(tmpdir(),'arena-host-'));
    const dbPath=join(dir,'game.sqlite');
    let arena=await createArena({port:0,dbPath});
    const clients=[];
    t.after(async()=>{
      clients.forEach(c=>c.disconnect());
      await arena.close();
      rmSync(dir,{recursive:true,force:true});
    });
    async function host(){
      const url='http://127.0.0.1:'+arena.port;
      const s=io(url,{transports:['websocket'],extraHeaders:{Origin:url},reconnection:false});
      clients.push(s);
      s.on('host:state',g=>s.host=g);
      await send(s,'host:join');
      await waitFor(()=>s.host);
      return s;
    }
    const h=await host(),other=await host();
    if(scenario==='duplicate next round'){
      const request={gate:h.host.gate};
      assert.ok((await send(h,'host:next',request)).ok);
      assert.equal((await send(other,'host:next',request)).ok,false);
      assert.equal(other.host.round,2);
    }else if(scenario==='conflicting scores'){
      const url='http://127.0.0.1:'+arena.port;
      const p=io(url,{transports:['websocket'],reconnection:false});
      clients.push(p);
      await send(p,'player:join',{name:'Ravi'});
      await waitFor(()=>h.host.players.length);
      const id=h.host.players[0].id;
      const draft={round:1,revision:0,points:{[id]:5}};
      assert.ok((await send(h,'host:score',draft)).ok);
      assert.equal((await send(other,'host:score',{...draft,points:{[id]:2}})).ok,false);
      assert.equal(other.host.totals[id],5);
    }else if(scenario==='manual lock after restart'){
      await send(h,'host:lock');
      await arena.close();
      arena=await createArena({port:0,dbPath});
      assert.equal((await host()).host.phase,'locked');
    }else{
      const {DatabaseSync}=await import('node:sqlite');
      const db=new DatabaseSync(dbPath);
      try{
        const read=()=>db.prepare('SELECT state FROM game').get().state;
        const before=read();
        await assert.rejects(createArena({port:arena.port,dbPath}),{code:'EADDRINUSE'});
        assert.equal(read(),before);
      }finally{db.close()}
    }
  });
}
