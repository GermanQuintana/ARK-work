import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createArkServer } from '../dist/tools.js';

test('reminders limit batches, preview without writing, and never retry ambiguous sends',async()=>{
  let writes=0, disconnect=false, query;
  const upstream=createServer(async(req,res)=>{
    for await(const chunk of req) {}
    if(req.url==='/auth/signin'){res.end(JSON.stringify({accessToken:'fake'}));return;}
    if(req.url.startsWith('/emailOrders/sendRecordatoriosMascotaEmail')){
      writes++;query=new URL(req.url,'http://fixture.invalid').searchParams;
      if(disconnect){req.socket.destroy();return;}
      res.end('{}');return;
    }
    res.writeHead(404);res.end('{}');
  });
  await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
  const srv=createArkServer({baseUrl:`http://127.0.0.1:${upstream.address().port}`,tenant:'fake',username:'fake',password:'fake'},true);
  const c=new Client({name:'reminders-test',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await srv.connect(b);await c.connect(a);
  const rows=Array.from({length:51},(_,i)=>({idRecordatorioMascota:i+1,emailPropietario:'fake@example.invalid',permitirComunicacionesPropietario:true}));
  const call=(recordatorios,confirmar)=>c.callTool({name:'ark_enviar_recordatorios_email',arguments:{idEmailTemplate:1,recordatorios,confirmar}});
  try {
    assert.equal((await call(rows,true)).isError,true);assert.equal(writes,0);
    assert.equal((await call(rows.slice(0,50),false)).isError,undefined);assert.equal(writes,0);
    const result=await call(rows.slice(0,50),true);
    assert.equal(writes,1);assert.equal(query.has('reenviar'),false);
    assert.equal(JSON.parse(result.content[0].text).solicitados,50);
    disconnect=true;
    assert.equal((await call(rows.slice(0,1),true)).isError,true);assert.equal(writes,2);
  } finally {await c.close();await srv.close();await new Promise(r=>upstream.close(r));}
});
