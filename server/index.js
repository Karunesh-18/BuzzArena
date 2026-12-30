import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomInt} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import {mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import QRCode from 'qrcode';

export async function createArena({port=Number(process.env.PORT||3000),dbPath=process.env.BUZZ_DB||'data/arena.sqlite',listen='0.0.0.0'}={}){
  if(dbPath!==':memory:') mkdirSync(resolve(dbPath,'..'),{recursive:true});
  const db=new DatabaseSync(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)');
  const fresh=()=>({gameId:randomUUID(),players:[],rounds:[{id:1,buzzes:[],scores:{}}],phase:'open',gate:randomUUID(),undo:[]});
  let state=JSON.parse(db.prepare('SELECT state FROM game WHERE id=1').get()?.state||'null')||fresh();
  state.gameId??=randomUUID();
  if(state.rounds.at(-1).buzzes.length||state.phase==='countdown')state.phase='locked';
  state.gate=randomUUID();
  const persist=()=>db.prepare('INSERT INTO game VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state').run(JSON.stringify(state));
  let opened=performance.now(),base=0,timer=null;
  const sessions=new Map(),latency=new Map(),lastJoin=new Map();
  const app=express(),server=createServer(app);
  const isLocal=ip=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(ip);
  const hostName=h=>/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(h||'');
  const hostOrigin=o=>{try {const u=new URL(o);return u.protocol==='http:'&&hostName(u.host)&&Number(u.port||80)===server.address()?.port;}catch{return false;}};
  const current=()=>state.rounds.at(-1);
  const publicState=()=>({round:current().id,phase:state.phase,gate:state.gate,players:state.players.map(p=>({id:p.id,name:p.name,online:sessions.has(p.id)})),buzzes:current().buzzes.map(({id,ms},i)=>({id,ms,position:i+1}))});
  const totals=()=>Object.fromEntries(state.players.map(p=>[p.id,Number(state.rounds.reduce((s,r)=>s+(r.scores[p.id]??0),0).toPrecision(15))]));
  const hostState=()=>({...publicState(),gameId:state.gameId,rounds:state.rounds,totals:totals(),canUndo:state.undo.length>0,players:state.players.map(p=>({id:p.id,name:p.name,online:sessions.has(p.id),latency:latency.get(p.id)??null}))});
  const addresses=()=>{
    const override=process.env.LAN_IP;
    let ips=[];
    try{
      // The host displays the first URL as the default QR code.
      ips=Object.entries(networkInterfaces()).flatMap(([name,entries])=>{
        const wifi=/^(wi-?fi|wireless|wlan|wlp)/i.test(name);
        return (entries??[]).filter(n=>n.family==='IPv4'&&!n.internal)
          .map(({address})=>({address,priority:address.startsWith('169.254.')?2:wifi?0:1}));
      }).sort((a,b)=>a.priority-b.priority).map(n=>n.address);
    }catch{}
    if(override&&/^\d{1,3}(?:\.\d{1,3}){3}$/.test(override))ips.unshift(override);
    return [...new Set(ips)].map(ip=>'http://'+ip+':'+server.address().port);
  };
  const io=new Server(server,{maxHttpBufferSize:16384,allowRequest:(req,cb)=>{
    const origin=req.headers.origin;if(!origin)return cb(null,true);
    try{const u=new URL(origin);cb(null,u.host===req.headers.host&&u.protocol==='http:');}catch{cb(null,false);}
  }});
  function sendPlayerState(s){
    const mine=current().buzzes.find(b=>b.id===s.data.id);
    s.emit('player:state',{...publicState(),me:s.data.id,submitted:typeof mine?.answer==='string'});
  }
  function push(){
    for(const s of io.sockets.sockets.values()){
      if(s.data.role==='host')s.emit('host:state',hostState());
      else if(s.data.role==='player')sendPlayerState(s);
    }
  }
  function commit(){persist();push();}
  app.disable('x-powered-by');
  app.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
  app.get('/host',(req,res,next)=>isLocal(req.socket.remoteAddress)&&hostName(req.headers.host)?next():res.status(403).send('Host dashboard is only available on the hosting PC at http://localhost:'+server.address().port+'/host'));
  app.get('/api/network',async(req,res)=>{
    if(!isLocal(req.socket.remoteAddress)||!hostName(req.headers.host))return res.sendStatus(403);
    const urls=addresses(); const links=await Promise.all(urls.map(async url=>({url,qr:await QRCode.toDataURL(url,{width:240,margin:2})})));
    res.json(links);
  });
  app.get('/api/health',(_req,res)=>res.json({ok:true}));
  app.use(express.static(resolve('dist')));
  app.get('/host',(_req,res)=>existsSync(resolve('dist/index.html'))?res.sendFile(resolve('dist/index.html')):res.status(503).send('Run npm run build first.'));
  app.get('/',(_req,res)=>existsSync(resolve('dist/index.html'))?res.sendFile(resolve('dist/index.html')):res.status(503).send('Run npm run build first.'));
  const fail=(ack,msg)=>ack?.({ok:false,error:msg});
  const succeed=(ack,extra={})=>ack?.({ok:true,...extra});
  function open(){
    if(state.phase==='open')return;
    clearTimeout(timer);timer=null;state.phase='open';state.gate=randomUUID();
    opened=performance.now();base=current().buzzes.length?current().buzzes.at(-1).ms+1:0;
    commit();
  }
  io.on('connection',s=>{
    const hostAllowed=isLocal(s.request.socket.remoteAddress)&&hostName(s.handshake.headers.host)&&hostOrigin(s.handshake.headers.origin);
    const on=(event,fn)=>s.on(event,(data,ack)=>{
      if(typeof ack!=='function')return;
      try{fn(data??{},ack);}catch(e){console.error(event,e);fail(ack,'Request failed.');}
    });
    const host=(event,fn)=>on(event,(data,ack)=>{
      if(s.data.role!=='host')return fail(ack,'Host only.');
      if(data.gameId!==undefined&&data.gameId!==state.gameId)return fail(ack,'The game has changed.');
      if(data.gate!==undefined&&data.gate!==state.gate)return fail(ack,'The round has already changed.');
      fn(data,ack);
    });
    on('host:join',(_,ack)=>{
      if(!hostAllowed||s.data.role==='player')return fail(ack,'Host access is restricted to the hosting PC.');
      s.data.role='host';succeed(ack);push();
    });
    on('player:join',(d,ack)=>{
      if(s.data.role==='host')return fail(ack,'Host cannot join as a player in this tab.');
      if(s.data.role==='player')return succeed(ack,{token:state.players.find(p=>p.id===s.data.id).token});
      let p=typeof d.token==='string'?state.players.find(p=>p.token===d.token):null;
      if(!p){
        const now=Date.now(),key=s.request.socket.remoteAddress;
        if(now-(lastJoin.get(key)||0)<450)return fail(ack,'Wait a moment before joining again.');
        lastJoin.set(key,now);
        if(d.token)return fail(ack,'Session expired. Join again.');
        const name=typeof d.name==='string'?d.name.trim().replace(/\s+/g,' '):'';
        if(!name||name.length>32||/[\x00-\x1f\x7f]/.test(name))return fail(ack,'Use a name of 1–32 characters.');
        if(state.players.some(p=>p.name.normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase()))return fail(ack,'That name is already taken on this game.');
        if(state.players.length>=100)return fail(ack,'Game is full.');
        p={id:randomUUID(),token:randomUUID(),name};state.players.push(p);
      }
      const old=sessions.get(p.id);sessions.set(p.id,s.id);
      s.data.role='player';s.data.id=p.id;
      if(old&&old!==s.id){io.sockets.sockets.get(old)?.emit('session:replaced');io.sockets.sockets.get(old)?.disconnect(true);}
      succeed(ack,{token:p.token});commit();
    });
    const player=(event,fn)=>on(event,(d,ack)=>s.data.role==='player'&&sessions.get(s.data.id)===s.id?fn(d,ack):fail(ack,'Join first.'));
    player('player:sync',(_,ack)=>{sendPlayerState(s);succeed(ack);});
    player('buzz',(d,ack)=>{
      const r=current();
      if(d.round!==r.id||d.gate!==state.gate||state.phase!=='open')return fail(ack,'Buzzers are locked or the round changed.');
      if(r.buzzes.some(b=>b.id===s.data.id))return fail(ack,'Already buzzed.');
      const ms=Math.max(r.buzzes.at(-1)?.ms??0,Math.round(base+performance.now()-opened));
      r.buzzes.push({id:s.data.id,ms});
      succeed(ack,{position:r.buzzes.length});commit();
      for(const h of io.sockets.sockets.values())if(h.data.role==='host')h.emit('host:buzz',{position:r.buzzes.length});
    });
    player('answer',(d,ack)=>{
      const r=current(),i=r.buzzes.findIndex(b=>b.id===s.data.id);
      if(d.round!==r.id||i<=0)return fail(ack,'Only subsequent buzzers can answer privately in this round.');
      if(typeof r.buzzes[i].answer==='string')return fail(ack,'Answer already submitted.');
      const answer=typeof d.answer==='string'?d.answer.trim():'';
      if(!answer||answer.length>1000)return fail(ack,'Enter an answer of 1–1000 characters.');
      r.buzzes[i].answer=answer;succeed(ack);commit();
    });
    function startRound(random){
      if(random){state.phase='countdown';state.gate=randomUUID();commit();timer=setTimeout(open,randomInt(1000,3501));}
      else open();
    }
    host('host:open',(d,ack)=>{
      if(state.phase==='open'||state.phase==='countdown')return fail(ack,'Already active.');
      // A resumed round keeps order but timing across pause is not comparable.
      if(current().buzzes.length)return fail(ack,'Reset for the next round before reopening.');
      startRound(d.random);succeed(ack);
    });
    host('host:lock',(_,ack)=>{clearTimeout(timer);timer=null;state.phase='locked';state.gate=randomUUID();commit();succeed(ack);});
    host('host:next',(d,ack)=>{clearTimeout(timer);timer=null;state.phase='locked';state.gate=randomUUID();state.rounds.push({id:current().id+1,buzzes:[],scores:{}});startRound(d.random);succeed(ack);});
    host('host:score',(d,ack)=>{
      const r=state.rounds.find(r=>r.id===d.round);
      if(!r||!d.points||typeof d.points!=='object'||Array.isArray(d.points))return fail(ack,'Invalid scoring data.');
      if(d.revision!==undefined&&d.revision!==(r.revision??0)){
        return fail(ack,'Scores changed in another tab. Reload saved points before editing again.');
      }
      const clean={};
      for(const [id,v] of Object.entries(d.points)){
        if(!state.players.some(p=>p.id===id)||typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e9)return fail(ack,'Invalid score.');
        clean[id]=v;
      }
      state.undo.push({round:r.id,scores:{...r.scores}});r.scores={...r.scores,...clean};r.revision=(r.revision??0)+1;commit();succeed(ack);
    });
    host('host:undo',(_,ack)=>{
      const edit=state.undo.pop();if(!edit)return fail(ack,'Nothing to undo.');
      const r=state.rounds.find(r=>r.id===edit.round);
      r.scores=edit.scores;r.revision=(r.revision??0)+1;commit();succeed(ack,{round:edit.round});
    });
    host('host:newgame',(_,ack)=>{
      clearTimeout(timer);timer=null;
      for(const c of io.sockets.sockets.values())if(c.data.role==='player'){c.emit('session:ended');c.disconnect(true);}
      sessions.clear();latency.clear();state=fresh();opened=performance.now();base=0;commit();succeed(ack);
    });
    s.on('disconnect',()=>{if(sessions.get(s.data.id)===s.id){sessions.delete(s.data.id);latency.delete(s.data.id);push();}});
  });
  const pingTimer=setInterval(()=>{
    for(const [id,sid] of sessions){
      const s=io.sockets.sockets.get(sid);if(!s)continue;
      const start=performance.now();
      s.timeout(3000).emit('latency:probe',(err)=>{if(!err&&sessions.get(id)===sid){latency.set(id,Math.round(performance.now()-start));}});
    }
    for(const s of io.sockets.sockets.values())if(s.data.role==='host')s.emit('host:latency',Object.fromEntries(latency));
  },4000);pingTimer.unref();
  try{
    await new Promise((ok,err)=>{
      server.once('error',err);
      server.listen(port,listen,()=>{server.off('error',err);ok()});
    });
    persist();
  }catch(error){
    clearInterval(pingTimer);
    await io.close();
    db.close();
    throw error;
  }
  return {server,io,port:server.address().port,addresses,close:async()=>{clearTimeout(timer);clearInterval(pingTimer);await new Promise(r=>io.close(r));db.close();}};
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url))){
  const arena=await createArena();
  console.log('\nBuzzArena ready!\nHost: http://localhost:'+arena.port+'/host\nPlayers: '+arena.addresses().join('  ')+'\nKeep this terminal open.\n');
}

