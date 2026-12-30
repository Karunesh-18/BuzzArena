import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import {syncBuiltinESMExports} from 'node:module';
import {createArena} from '../server/index.js';

test('default QR prefers Wi-Fi over link-local and virtual adapters',async t=>{
  const previous=process.env.LAN_IP;
  delete process.env.LAN_IP;
  const ipv4=address=>[{family:'IPv4',internal:false,address}];
  const mock=t.mock.method(os,'networkInterfaces',()=>({
    Tailscale:ipv4('169.254.83.107'),
    'Ethernet 3':ipv4('192.168.56.1'),
    'Wi-Fi':ipv4('192.168.1.10')
  }));
  syncBuiltinESMExports();
  t.after(()=>{
    mock.mock.restore();
    syncBuiltinESMExports();
    if(previous===undefined)delete process.env.LAN_IP;
    else process.env.LAN_IP=previous;
  });
  const arena=await createArena({port:0,dbPath:':memory:',listen:'127.0.0.1'});
  t.after(()=>arena.close());
  const links=await (await fetch('http://127.0.0.1:'+arena.port+'/api/network')).json();
  assert.equal(links[0].url,'http://192.168.1.10:'+arena.port);
  process.env.LAN_IP='192.168.56.1';
  assert.equal(arena.addresses()[0],'http://192.168.56.1:'+arena.port);
});
