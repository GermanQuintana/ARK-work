import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { ArkClient } from '../dist/arkClient.js';
test('an ambiguous network failure never automatically retries a clinical write',async()=>{
  let writes=0,reads=0;
  const server=createServer(async(req,res)=>{
    for await(const chunk of req) { /* consume synthetic input */ }
    if(req.url==='/auth/signin'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({accessToken:'fake',refreshToken:'fake'}));return;}
    if(req.url==='/write'){writes++;req.socket.destroy();return;}
    reads++;req.socket.destroy();
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const client=new ArkClient({baseUrl:`http://127.0.0.1:${server.address().port}`,tenant:'fake',username:'fake',password:'fake'});
  try{
    await assert.rejects(client.post('/write',{}));assert.equal(writes,1);
    await assert.rejects(client.putSearch('/read',{}));assert.equal(reads,3);
  }finally{await new Promise(r=>server.close(r));}
});

test('upstream status codes are not retried and Retry-After is preserved on 429',async()=>{
  let login=0, calls=0, loginStatus=200;
  const server=createServer(async(req,res)=>{
    for await(const chunk of req) {}
    if(req.url==='/auth/signin'){
      login++;
      if(loginStatus===429){res.writeHead(429,{'Retry-After':'90'});res.end('{}');return;}
      res.end(JSON.stringify({accessToken:'fake'}));return;
    }
    calls++;
    const status=Number(req.url.slice(1));
    res.writeHead(status,{'Retry-After':'90'});
    res.end(JSON.stringify({message:'private upstream body'}));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const config={baseUrl:`http://127.0.0.1:${server.address().port}`,tenant:'fake',username:'fake',password:'fake'};
  try{
    const client=new ArkClient(config);
    for(const status of [400,403,404,409,429]){
      await assert.rejects(client.put('/'+status,{}),e=>e.status===status&&e.retryAfter==='90');
    }
    assert.equal(calls,5);assert.equal(login,1);
    loginStatus=429;
    await assert.rejects(new ArkClient(config).get('/404'),e=>e.status===429&&e.retryAfter==='90');
    assert.equal(login,2);assert.equal(calls,5);
  }finally{await new Promise(r=>server.close(r));}
});
