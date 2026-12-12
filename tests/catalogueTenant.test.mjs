import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { randomBytes, createHash } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { createServer as netServer } from 'node:net';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../dist/app.js';
import { Store } from '../dist/store.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

let service, listener, upstream, base, ark, clientInfo;
const callback='https://chatgpt.com/connector_platform_oauth_redirect';
const read='ark:read',write='ark:write';
const freePort=async()=>{const s=netServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;};
const jsonPost=(url,data,extra={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(data),redirect:'manual'});
const formPost=(url,data,extra={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...extra},body:new URLSearchParams(data),redirect:'manual'});
before(async()=>{
  upstream=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    res.setHeader('Content-Type','application/json');
    if(req.url==='/ark/rest/auth/signin'){
      const body=JSON.parse(Buffer.concat(chunks).toString());
      if(body.tenant==='RATE-LIMITED'){res.writeHead(429,{'Retry-After':'60'});res.end('{}');return;}
      if(body.tenant==='FORBIDDEN'){res.writeHead(403);res.end('{}');return;}
      if(body.password!=='fake-password'){res.writeHead(401);res.end('{}');return;}
      res.end(JSON.stringify({accessToken:'ARK-'+body.tenant,refreshToken:'fake'}));return;
    }
    if(req.url==='/ark/rest/empresas/findEmpresaPrincipal'){
      res.end(JSON.stringify({nombre:'Empresa '+String(req.headers.authorization).replace('Bearer ARK-','')}));return;
    }
    res.writeHead(404);res.end('{}');
  });
  await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
  ark=new URL(`http://127.0.0.1:${upstream.address().port}/ark/rest`);
  base=new URL(`http://127.0.0.1:${await freePort()}`);
  service=createApp({publicUrl:base,arkUrl:ark,encryptionKey:randomBytes(32),dbPath:':memory:',redirects:new Set([callback]),allowLocalHttp:true,enableWrites:true});
  listener=service.app.listen(Number(base.port),'127.0.0.1');
  await new Promise(r=>listener.once('listening',r));
  const response=await jsonPost(new URL('/register',base),{redirect_uris:[callback],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']});
  assert.equal(response.status,201);clientInfo=await response.json();
});
after(async()=>{await new Promise(r=>listener.close(r));await new Promise(r=>upstream.close(r));service.close();});

async function begin(scopes=read){
  const verifier=randomBytes(40).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const url=new URL('/authorize',base);
  url.search=new URLSearchParams({response_type:'code',client_id:clientInfo.client_id,redirect_uri:callback,scope:scopes,state:'test-state',code_challenge:challenge,code_challenge_method:'S256',resource:new URL('/mcp',base).href}).toString();
  const response=await fetch(url,{redirect:'manual'});assert.equal(response.status,302);
  const cookie=response.headers.get('set-cookie').split(';')[0];
  const login=new URL(response.headers.get('location'),base);
  const html=await (await fetch(login,{headers:{Cookie:cookie}})).text();
  const csrf=html.match(/name="csrf" value="([^"]+)"/)[1];
  return {verifier,cookie,login,csrf};
}
async function authorize(tenant,scopes=read,allowWrite=false){
  const flow=await begin(scopes);
  const response=await formPost(flow.login,{tenant,username:'test-user',password:'fake-password',csrf:flow.csrf,...(allowWrite?{write:'yes'}:{})},{Cookie:flow.cookie,Origin:base.origin});
  assert.equal(response.status,302);
  const target=new URL(response.headers.get('location'));assert.equal(target.searchParams.get('state'),'test-state');
  return {...flow,code:target.searchParams.get('code')};
}
async function exchange(flow,overrides={}){
  return formPost(new URL('/token',base),{grant_type:'authorization_code',client_id:clientInfo.client_id,code:flow.code,code_verifier:flow.verifier,redirect_uri:callback,resource:new URL('/mcp',base).href,...overrides});
}
async function connect(token){
  const client=new Client({name:'ark-work-test',version:'1.0.0'});
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp',base),{requestInit:{headers:{Authorization:'Bearer '+token}}}));
  return client;
}

test('catalogue writes are restricted to authenticated allowlisted tenants with write consent',async()=>{
  const keys=['WORK_ENABLE_CATALOG_WRITES','WORK_CATALOG_ALLOWED_TENANTS'];
  const old=keys.map(k=>process.env[k]);
  const clients=[];
  try {
    process.env.WORK_ENABLE_CATALOG_WRITES='true';
    process.env.WORK_CATALOG_ALLOWED_TENANTS='CAT-TEST';
    const names=['ark_actualizar_articulo','ark_actualizar_tarifas','ark_actualizar_articulos_masivo','ark_crear_articulo'];
    for(const [tenant,consent,expected] of [['CAT-TEST',true,true],['CAT-OTHER',true,false],['CAT-TEST',false,false]]){
      const token=await (await exchange(await authorize(tenant,read+' '+write,consent))).json();
      const c=await connect(token.access_token);clients.push(c);
      const tools=(await c.listTools()).tools;
      for(const name of names)assert.equal(tools.some(t=>t.name===name),expected);
      if(!expected)assert.equal((await c.callTool({name:names[0],arguments:{}})).isError,true);
    }
    process.env.WORK_CATALOG_ALLOWED_TENANTS='';
    const tools=(await clients[0].listTools()).tools;
    assert.ok(!tools.some(t=>names.includes(t.name)));
  }finally{
    for(const c of clients)await c.close();
    keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);
  }
});

test('article delete requires independent opt-in, exact tenant and OAuth write consent',async()=>{
  const keys=['WORK_ENABLE_CATALOG_WRITES','WORK_CATALOG_ALLOWED_TENANTS','WORK_ENABLE_ARTICLE_DELETE','WORK_ARTICLE_DELETE_ALLOWED_TENANTS'];
  const old=keys.map(k=>process.env[k]);const clients=[];
  try{
    process.env.WORK_ENABLE_CATALOG_WRITES='true';
    process.env.WORK_CATALOG_ALLOWED_TENANTS='CAT-TEST,CAT-OTHER';
    process.env.WORK_ENABLE_ARTICLE_DELETE='true';
    process.env.WORK_ARTICLE_DELETE_ALLOWED_TENANTS='CAT-TEST';
    for(const [tenant,consent,expected] of [['CAT-TEST',true,true],['CAT-OTHER',true,false],['CAT-TEST',false,false]]){
      const token=await (await exchange(await authorize(tenant,read+' '+write,consent))).json();
      const c=await connect(token.access_token);clients.push(c);
      const tool=(await c.listTools()).tools.find(t=>t.name==='ark_eliminar_articulo');
      assert.equal(Boolean(tool),expected);
      if(tool){assert.equal(tool.annotations.readOnlyHint,false);assert.equal(tool.annotations.destructiveHint,true);}
      else assert.equal((await c.callTool({name:'ark_eliminar_articulo',arguments:{idArticulo:101,idTerminal:1}})).isError,true);
    }
    process.env.WORK_ENABLE_ARTICLE_DELETE='false';
    assert.ok(!(await clients[0].listTools()).tools.some(t=>t.name==='ark_eliminar_articulo'));
  }finally{for(const c of clients)await c.close();keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
