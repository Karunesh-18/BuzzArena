import React,{useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import {motion} from 'framer-motion';
import './style.css';

const socket=io({autoConnect:false,transports:['websocket'],reconnection:true});
const host=location.pathname==='/host';
const seconds=n=>(n/1000).toFixed(3)+' s';
const effects={buzzer:'Classic',boom:'Meme boom',duck:'Squeaky duck',boing:'Cartoon boing'};
let audioCtx,customClip,effect='buzzer';
const clips=new Map();
try{
  const saved=localStorage.getItem('buzzarena-effect');
  if(Object.hasOwn(effects,saved))effect=saved;
}catch{}
function SoundPicker({enable}){
  const [choice,setChoice]=useState(effect);
  const [error,setError]=useState('');
  function choose(key){
    effect=key;setChoice(key);setError('');enable(true);
    if(key!=='custom')try{localStorage.setItem('buzzarena-effect',key)}catch{}
    armSound();sound();
  }
  async function upload(e){
    const file=e.target.files[0];
    if(!file)return;
    e.target.value='';
    if(file.size>5000000)return setError('Choose audio under 5 MB.');
    try{
      await armSound();
      customClip=await audioCtx.decodeAudioData(await file.arrayBuffer());
      choose('custom');
    }catch{setError('Cannot play this file. Try WAV or MP3.')}
  }
  return <div className="effect-picker">
    <select aria-label="Buzzer sound" value={choice} onChange={e=>choose(e.target.value)}>
      {Object.entries(effects).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      {customClip&&<option value="custom">Custom clip</option>}
    </select>
    <label>Load audio<input type="file" accept="audio/*" onChange={upload}/></label>
    {error&&<span role="alert">{error}</span>}
  </div>
}

async function armSound(){
  try{
    audioCtx ||= new (window.AudioContext||window.webkitAudioContext)();
    await audioCtx.resume();
    const key=effect;
    if(key==='custom')return customClip;
    if(!clips.has(key)){
      clips.set(key,fetch('/'+key+'.wav').then(r=>r.arrayBuffer()).then(b=>audioCtx.decodeAudioData(b)).catch(()=>{clips.delete(key)}));
    }
    return await clips.get(key);
  }catch{}
}
async function sound(first=true){
  if(!audioCtx)return;
  try{const buffer=await armSound();if(!buffer||audioCtx.state!=='running')return;const s=audioCtx.createBufferSource(),g=audioCtx.createGain();s.buffer=buffer;s.playbackRate.value=first?1:1.26;g.gain.value=first?.9:.5;s.connect(g).connect(audioCtx.destination);s.start(0,0,3);}catch{}
}
const ask=(event,data={})=>new Promise(resolve=>socket.timeout(4500).emit(event,data,(err,r)=>resolve(err?{ok:false,timeout:true,error:'No response. Check your connection.'}:r)));
const fmt=n=>Number(n).toLocaleString('en-US',{maximumFractionDigits:15});
const signed=n=>n>0?'+'+fmt(n):fmt(n);
const defaultPresets=[5,-5,2.5,-2.5,0];
const readPresets=()=>{try{const p=JSON.parse(localStorage.getItem('buzzarena-presets'));return Array.isArray(p)&&p.length===5&&p.every(n=>typeof n==='number'&&Number.isFinite(n))?p:defaultPresets}catch{return defaultPresets}};
const getToken=()=>{try{return localStorage.getItem('buzzarena-token')||''}catch{return ''}};
const saveToken=t=>{try{t?localStorage.setItem('buzzarena-token',t):localStorage.removeItem('buzzarena-token')}catch{}};
function Brand(){return <div className="brand"><span className="brand-icon">ϟ</span><span>BUZZ<span className="brand-light">ARENA</span></span></div>}
function Dot({connected}){return <span className={'connection '+(connected?'online':'')}><i/>{connected?'Connected':'Disconnected'}</span>}
function Player(){
  const [connected,setConnected]=useState(false),[game,setGame]=useState(null),[name,setName]=useState(''),[answer,setAnswer]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[soundOn,setSoundOn]=useState(false);
  const token=useRef(getToken()),round=useRef(null);
  useEffect(()=>{
    const reconnect=()=>{socket.disconnect();socket.connect()};
    const connected=async()=>{
      setConnected(true);setError('');
      if(!token.current)return;
      const id=socket.id;
      const r=await ask('player:join',{token:token.current});
      if(socket.id!==id||!token.current)return;
      if(!r.ok){
        if(r.timeout){reconnect();return;}
        token.current='';saveToken('');setGame(null);setError(r.error);
      }
    };
    function sync(){
      if(document.hidden||!token.current)return;
      if(!socket.connected){socket.connect();return;}
      const id=socket.id;
      socket.timeout(2500).emit('player:sync',{},(err,r)=>{
        if(socket.id===id&&token.current&&(err||!r?.ok))reconnect();
      });
    }
    const interval=setInterval(sync,3000);
    document.addEventListener('visibilitychange',sync);
    window.addEventListener('pageshow',sync);
    const disconnected=()=>{setConnected(false);setBusy(false)};
    const state=g=>{if(round.current!==g.round){setBusy(false);setAnswer('');setError('');round.current=g.round}setGame(g);};
    const replaced=()=>{token.current='';setGame(null);setError('This session was opened in another tab.');};
    const ended=()=>{token.current='';saveToken('');setGame(null);setError('The host started a new game. Rejoin with your name.');setTimeout(()=>socket.connect(),250);};
    const probe=ack=>ack();
    socket.on('connect',connected).on('disconnect',disconnected).on('player:state',state).on('session:replaced',replaced).on('session:ended',ended).on('latency:probe',probe);socket.connect();
    return()=>{
      clearInterval(interval);
      document.removeEventListener('visibilitychange',sync);
      window.removeEventListener('pageshow',sync);
      socket.off('connect',connected).off('disconnect',disconnected).off('player:state',state).off('session:replaced',replaced).off('session:ended',ended).off('latency:probe',probe);socket.disconnect()};
  },[]);
  async function join(e){e.preventDefault();if(busy)return;setBusy(true);setError('');armSound();setSoundOn(true);if(!socket.connected)socket.connect();const r=await ask('player:join',{name});setBusy(false);if(r.ok){token.current=r.token;saveToken(r.token)}else setError(r.error)}
  const me=game?.players.find(p=>p.id===game.me);
  const mine=game?.buzzes.find(b=>b.id===game.me);
  const ready=connected&&game?.phase==='open'&&!mine&&!busy;
  async function buzz(){if(!ready)return;setBusy(true);setError('');armSound();setSoundOn(true);const r=await ask('buzz',{round:game.round,gate:game.gate});if(round.current!==game.round)return;setBusy(false);if(r.ok){sound(r.position===1);navigator.vibrate?.(r.position===1?[80,35,80]:60)}else setError(r.error)}
  async function submit(e){e.preventDefault();setBusy(true);const r=await ask('answer',{round:game.round,answer});if(round.current!==game.round)return;setBusy(false);if(!r.ok)setError(r.error);else setError('')}
  return <main className="player-shell"><header className="player-top"><Brand/><Dot connected={connected}/></header>
    {!game?<section className="join panel"><div className="eyebrow">LOCAL QUIZ SESSION</div><h1>Ready to buzz?</h1><p>Enter your name to join the game.</p><form onSubmit={join}><label htmlFor="name">Your name</label><input id="name" autoComplete="given-name" maxLength={32} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Karunesh" required/><button className="primary wide" disabled={busy||!name.trim()}>{busy?'Joining…':'Join game →'}</button></form>{error&&<p className="error">{error}</p>}<small>Same Wi-Fi. No accounts needed.</small></section>:<>
    <section className="round-head"><div><div className="eyebrow">ROUND {String(game.round).padStart(2,'0')}</div><h1>{me?.name}</h1></div><button className="small" onClick={()=>{armSound();setSoundOn(true);sound()}}>{soundOn?'♫ Test sound':'♫ Enable sound'}</button></section>
    <section className="player-buzzer panel"><div className={'status-pill '+(ready?'green':mine?'gold':'')}>{!connected?'OFFLINE':mine?'BUZZ REGISTERED':game.phase==='countdown'?'GET READY':game.phase==='open'?'BUZZERS OPEN':'WAITING FOR HOST'}</div>
      <motion.button whileTap={ready?{scale:.95}:{}} className={'buzzer '+(ready?'ready':mine?'hit':'locked')} disabled={!ready} onClick={buzz} aria-label="Buzz now"><span className="buzzer-inner"><span className="bolt">ϟ</span><strong>{mine?'#'+mine.position:'BUZZ'}</strong><small>{mine?'RECEIVED':ready?'TAP TO BUZZ':'LOCKED'}</small></span></motion.button>
      <p>{mine?.position===1?'You are first! Answer out loud.':mine?'You made it into the queue.':ready?'Be the first to hit the buzzer.':game.phase==='countdown'?'Wait until the buzzer opens.':'The host will open the buzzer.'}</p>
    </section>
    {mine&&mine.position>1&&<section className="panel answer"><h2>Private answer <span className="muted">⌑</span></h2>{game.submitted?<div className="success">✓ Answer submitted to host</div>:<form onSubmit={submit}><p>Only the host can see your answer.</p><textarea maxLength={1000} rows={3} placeholder="Type your answer…" value={answer} onChange={e=>setAnswer(e.target.value)}/><button className="primary wide" disabled={!connected||busy||!answer.trim()}>Submit answer</button></form>}</section>}
    <SoundPicker enable={setSoundOn}/>
    <section className="panel queue-player"><div className="section-title"><h2>Buzzer order</h2><span className="muted">{game.buzzes.length} / {game.players.length}</span></div>{game.buzzes.length?game.buzzes.map((b,i)=><div key={b.id} className={'queue-row '+(b.id===game.me?'own':'')}><span className={'rank '+(!i?'first':'')}>{i+1}</span><b>{game.players.find(p=>p.id===b.id)?.name}{b.id===game.me?' (you)':''}</b><span className="mono muted">+{seconds(b.ms-game.buzzes[0].ms)}</span></div>):<p className="muted">No buzzes yet.</p>}</section>
    {error&&<p role="alert" className="error">{error}</p>}
    </>}
  </main>
}
function Leaderboard({players,totals}){
  const ranked=[...players].sort((a,b)=>totals[b.id]-totals[a.id]);
  let rank=0;
  return <section className="panel standings">
    <div className="section-title"><h2>Leaderboard</h2><span className="muted">Total points</span></div>
    <p className="muted">Save points in Manual scoring to update the standings.</p>
    {ranked.map((p,i)=>{
      if(!i||totals[p.id]!==totals[ranked[i-1].id])rank=i+1;
      return <div className="queue-row" key={p.id}><span className={'rank '+(rank===1?'first':'')}>{rank}</span><b>{p.name}</b><strong className="mono">{fmt(totals[p.id])}</strong></div>
    })}
    {!players.length&&<p>Waiting for players to join.</p>}
  </section>
}
function Host(){
  const [connected,setConnected]=useState(false),[game,setGame]=useState(null),[links,setLinks]=useState([]),[linkIndex,setLinkIndex]=useState(0),[error,setError]=useState(''),[tab,setTab]=useState('live'),[random,setRandom]=useState(false),[latencies,setLatencies]=useState({}),[soundEnabled,setSoundEnabled]=useState(false),[chosen,setChosen]=useState(null),[draft,setDraft]=useState({}),[dirty,setDirty]=useState(false),[saving,setSaving]=useState(false),[notice,setNotice]=useState('');
  const [presets,setPresets]=useState(readPresets);
  function changePresets(){const raw=prompt('Enter five quick-point values separated by commas:',presets.join(', '));if(raw===null)return;const parts=raw.split(',').map(x=>x.trim());const values=parts.map(Number);if(parts.length!==5||parts.some(x=>!x)||values.some(n=>!Number.isFinite(n)||Math.abs(n)>1e9)){setError('Enter exactly five valid point values.');return;}setPresets(values);try{localStorage.setItem('buzzarena-presets',JSON.stringify(values))}catch{};}
  const latest=useRef(null),draftRevision=useRef(0);
  useEffect(()=>{
    const connect=async()=>{setConnected(true);const r=await ask('host:join');if(!r.ok)setError(r.error)};
    const disconnect=()=>setConnected(false);
    const state=g=>{
      if(latest.current&&latest.current.gameId!==g.gameId){
        setChosen(null);setDirty(false);setDraft({});setNotice('');setError('');
      }
      latest.current=g;setGame(g);
    };
    const latency=l=>setLatencies(l);
    const buzz=d=>sound(d.position===1);
    socket.on('connect',connect).on('disconnect',disconnect).on('host:state',state).on('host:latency',latency).on('host:buzz',buzz);socket.connect();
    fetch('/api/network').then(r=>r.ok?r.json():[]).then(setLinks).catch(()=>{});
    return()=>{socket.off('connect',connect).off('disconnect',disconnect).off('host:state',state).off('host:latency',latency).off('host:buzz',buzz);socket.disconnect()};
  },[]);
  const activeRound=chosen??game?.round;
  const record=game?.rounds.find(r=>r.id===activeRound);
  useEffect(()=>{if(!dirty&&record){draftRevision.current=record.revision??0;setDraft(Object.fromEntries(Object.entries(record.scores).map(([id,n])=>[id,String(n)])))}},[record,dirty]);
  async function action(event,data={}){setError('');const r=await ask(event,{gameId:game.gameId,...data});if(!r.ok)setError(r.error);return r}
  const pickRound=id=>{if(dirty&&!confirm('Discard unsaved scoring entries?'))return;setDirty(false);setChosen(id);setNotice('')};
  function edit(id,v){setChosen(activeRound);setDirty(true);setDraft(d=>({...d,[id]:v}));setNotice('')}
  async function save(){if(!record||saving)return;const points={};for(const p of game.players){const value=draft[p.id]??'';const n=Number(value);if(!Number.isFinite(n)||Math.abs(n)>1e9){setError('Invalid points for '+p.name);return}points[p.id]=n;}setSaving(true);const r=await action('host:score',{round:activeRound,points,revision:draftRevision.current});setSaving(false);if(r.ok){setDirty(false);setNotice('Round '+activeRound+' points saved.');}}
  async function undo(){if(dirty&&!confirm('Discard unsaved entries and undo last saved scoring change?'))return;const r=await action('host:undo');if(r.ok){setDirty(false);setChosen(r.round);setNotice('Undo complete.');}}
  const current=game?.rounds.at(-1),players=game?.players??[],link=links[linkIndex];
  if(!game)return <main className="player-shell"><header className="player-top"><Brand/><Dot connected={connected}/></header><div className="panel join"><h1>Host console</h1><p>{error||'Connecting to local server…'}</p><p>Open this page on the hosting PC via localhost.</p></div></main>
  return <main className="host-shell">
    <header className="host-top"><Brand/><span className="host-label">HOST CONSOLE</span><div className="spacer"/><Dot connected={connected}/><button className="small" onClick={()=>{armSound();setSoundEnabled(true);sound()}}>{soundEnabled?'♫ Test sound':'♫ Enable sound'}</button></header>
    <div className="host-heading"><div><div className="eyebrow">QUIZ SESSION</div><h1>Round {String(game.round).padStart(2,'0')}</h1></div><div className="host-actions"><button disabled={!connected||game.phase==='open'||game.phase==='countdown'||game.buzzes.length>0} className="primary" onClick={()=>{armSound();setSoundEnabled(true);action('host:open',{random,gate:game.gate})}}>ϟ Open buzzers</button><button disabled={!connected||game.phase==='locked'} onClick={()=>action('host:lock',{gate:game.gate})}>Lock buzzers</button><button disabled={!connected} onClick={()=>{action('host:next',{random,gate:game.gate})}}>Next round →</button></div></div>
    <div className="toolbar"><SoundPicker enable={setSoundEnabled}/><span className={'status-pill '+(game.phase==='open'?'green':game.phase==='countdown'?'gold':'')}>{game.phase==='open'?'● OPEN':game.phase==='countdown'?'● GET READY':'● LOCKED'}</span><label className="check"><input type="checkbox" checked={random} onChange={e=>setRandom(e.target.checked)}/> Random opening delay</label><span className="muted">{players.filter(p=>p.online).length} / {players.length} online</span></div>
    {error&&<div role="alert" className="error banner">{error}</div>}
    <nav className="tabs"><button className={tab==='live'?'active':''} onClick={()=>setTab('live')}>Live round</button><button className={tab==='scores'?'active':''} onClick={()=>setTab('scores')}>Manual scoring{dirty?' •':''}</button><button className={tab==='leaders'?'active':''} onClick={()=>setTab('leaders')}>Leaderboard</button></nav>
    <div className="host-grid"><div className="main-column">
    {tab==='leaders'?<Leaderboard players={players} totals={game.totals}/>:tab==='live'?<section className="panel"><div className="section-title"><h2>Buzzer queue & private answers</h2><span className="muted">{game.buzzes.length} buzzed</span></div>
    {current.buzzes.length?<><div className="winner"><div><div className="eyebrow">FIRST TO BUZZ</div><h2>{players.find(p=>p.id===current.buzzes[0].id)?.name}</h2><p>Verbal answer · {seconds(current.buzzes[0].ms)} after opening</p></div><span className="winner-num">#1</span></div>
    <div className="queue-table"><div className="queue-header"><span>ORDER / PLAYER</span><span>PRIVATE ANSWER</span><span>GAP</span></div>{current.buzzes.map((b,i)=><div key={b.id} className="host-queue-row"><div className="person"><span className={'rank '+(!i?'first':'')}>{i+1}</span><b>{players.find(p=>p.id===b.id)?.name}</b></div><div className={i&&b.answer?'answer-text':'muted'}>{!i?'Verbal answer':b.answer??'Awaiting answer'}</div><div className="mono"><span>+{seconds(b.ms-current.buzzes[0].ms)}</span>{i>0&&b.ms-current.buzzes[i-1].ms<=30&&<small className="tie">Close buzz</small>}</div></div>)}</div></>:<div className="empty"><div className="empty-icon">ϟ</div><h3>Waiting for a buzz</h3><p>{game.phase==='open'?'Players can buzz now.':game.phase==='countdown'?'Buzzers will open shortly.':'Open buzzers when ready.'}</p></div>}
    <div className="panel-footer">Server-received order · Gaps ≤ 0.030 s are flagged for review.</div></section>:
    <section className="panel scoring"><div className="section-title"><div><h2>Manual scoring</h2><p className="muted">Assign points now or after the quiz.</p></div><button disabled={!connected||!game.canUndo||saving} onClick={undo}>↶ Undo</button></div>
    <div className="round-select"><label htmlFor="scoring-round">Scoring round</label><select id="scoring-round" value={activeRound} onChange={e=>pickRound(Number(e.target.value))}>{game.rounds.map(r=><option value={r.id} key={r.id}>Round {r.id} {Object.keys(r.scores).length?'· Scored':'· Not scored'}{r.id===game.round?' (current)':''}</option>)}</select><button disabled={activeRound<=1} onClick={()=>pickRound(activeRound-1)}>←</button><button disabled={activeRound>=game.round} onClick={()=>pickRound(activeRound+1)}>→</button></div>
    <div className="preset-settings">{dirty&&<button className="small" onClick={()=>{setError('');pickRound(activeRound)}}>Reload saved points</button>}<button className="small" onClick={changePresets}>Edit quick points</button><button className="small" onClick={()=>{setPresets(defaultPresets);try{localStorage.removeItem('buzzarena-presets')}catch{}}}>Restore defaults</button></div><div className="score-list">{players.length?players.map(p=>{const i=record?.buzzes.findIndex(b=>b.id===p.id)??-1;const b=record?.buzzes[i];return <div className="score-row" key={p.id}><div className="score-info"><strong>{p.name}</strong><small>{i===0?'#1 · Verbal answer':i>0?'#'+(i+1)+' · '+(b.answer??'No answer submitted'):'Did not buzz'}</small></div><div className="score-total"><small>Total</small><b>{fmt(game.totals[p.id]??0)}</b></div><div className="score-controls"><div className="presets">{presets.map((n,idx)=><button key={idx} className={'preset '+(n>0?'positive':n<0?'negative':'neutral')+(draft[p.id]!==undefined&&draft[p.id]!==''&&Number(draft[p.id])===n?' selected':'')} onClick={()=>edit(p.id,String(n))}>{signed(n)}</button>)}</div><input aria-label={'Round points for '+p.name} type="number" step="any" placeholder="0" value={draft[p.id]??''} onChange={e=>edit(p.id,e.target.value)}/></div></div>}):<p className="muted">Players will appear here after joining.</p>}</div>
    <div className="score-footer"><span className={dirty?'tie':'muted'}>{dirty?'Unsaved changes':notice||'Blank entries save as 0.'}</span><button onClick={()=>{setChosen(activeRound);setNotice('');setDraft({});setDirty(true)}}>Clear inputs</button><button className="primary" disabled={!connected||saving||!players.length} onClick={save}>{saving?'Saving…':'Save round points'}</button></div></section>}
    </div><aside className="side-column">
    <section className="panel join-side"><div className="section-title"><h2>Join the game</h2><span className="muted">Same Wi-Fi</span></div>{link?<><img className="qr" src={link.qr} alt={'QR code for '+link.url}/><a className="join-url" href={link.url} target="_blank" rel="noreferrer">{link.url}</a>{links.length>1&&<select aria-label="Network adapter" value={linkIndex} onChange={e=>setLinkIndex(Number(e.target.value))}>{links.map((l,i)=><option key={l.url} value={i}>{l.url}</option>)}</select>}<button className="wide" onClick={()=>{const node=document.createElement('textarea');node.value=link.url;document.body.append(node);node.select();try{document.execCommand('copy')}catch{}node.remove()}}>Copy player link</button></>:<p>No LAN adapter detected. Connect this PC to Wi-Fi.</p>}</section>
    <section className="panel roster"><div className="section-title"><h2>Players</h2><span className="muted">{players.length}</span></div>{players.length?players.map(p=><div className="roster-row" key={p.id}><span className={'tiny-dot '+(p.online?'green-dot':'')}/><b>{p.name}</b><span className="muted mono">{p.online?(latencies[p.id]??p.latency)!=null?seconds(latencies[p.id]??p.latency):'online':'offline'}</span></div>):<p className="muted">Waiting for players to join.</p>}</section>
    <button className="newgame" disabled={!connected} onClick={()=>{if(confirm('Start a new game? This removes all players, answers and scores.')){setDirty(false);setChosen(null);setDraft({});setNotice('');action('host:newgame');}}}>Start new game</button>
    </aside></div>
  </main>
}
createRoot(document.getElementById('root')).render(host?<Host/>:<Player/>);
