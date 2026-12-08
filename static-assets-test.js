'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {gunzipSync}=require('node:zlib');
const {createStaticServer}=require('./static-assets');

async function test(){
  const directory=path.join(__dirname,'public'),marker='9.8.7';
  const production=createStaticServer(directory,marker,true);
  const dev=createStaticServer(directory,marker,false);
  const server=http.createServer((req,res)=>req.url.startsWith('/dev')?dev(req,res,req.url.slice(4)):production(req,res,req.url));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  function read(pathname,headers={},method='GET'){
    return new Promise((resolve,reject)=>{
      const request=http.request({port,host:'127.0.0.1',path:pathname,headers,method},res=>{
        const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));res.on('error',reject);
      });
      request.on('error',reject);request.end();
    });
  }
  try{
    let before=0,after=0;
    for(const [route,file] of [['/','index.html'],['/app.js','app.js'],['/style.css','style.css']]){
      const plain=await read(route),gzip=await read(route,{'Accept-Encoding':'br, gzip, deflate'});
      const source=fs.readFileSync(path.join(directory,file),'utf8').replaceAll('__APP_VERSION__',marker);
      assert.equal(plain.status,200);assert.equal(gzip.status,200);
      assert.equal(plain.headers['content-encoding'],undefined);
      assert.equal(gzip.headers['content-encoding'],'gzip');
      assert.equal(plain.headers.vary,'Accept-Encoding');
      assert.equal(gzip.headers.vary,'Accept-Encoding');
      assert.equal(plain.body.toString(),source);
      assert.deepEqual(gunzipSync(gzip.body),plain.body);
      assert.notEqual(plain.headers.etag,gzip.headers.etag);
      const matching=await read(route,{'Accept-Encoding':'gzip','If-None-Match':`"other", W/${gzip.headers.etag}`});
      assert.equal(matching.status,304);assert.equal(matching.body.length,0);
      const different=await read(route,{'If-None-Match':gzip.headers.etag});
      assert.equal(different.status,200);
      const head=await read(route,{'Accept-Encoding':'gzip'},'HEAD');
      assert.equal(head.status,200);assert.equal(head.body.length,0);
      assert.equal(Number(head.headers['content-length']),gzip.body.length);
      before+=plain.body.length;after+=gzip.body.length;
    }
    assert.equal((await read('/app.js',{'Accept-Encoding':'*, gzip;q=0'})).headers['content-encoding'],undefined);
    assert.equal((await read('/app.js',{'Accept-Encoding':'identity;q=1, gzip;q=0.5'})).headers['content-encoding'],undefined);
    assert.equal((await read('/app.js',{'Accept-Encoding':'identity;q=0, gzip;q=0'})).status,406);
    assert.equal((await read('/missing')).status,404);
    assert.equal((await read('/app.js',{},'POST')).status,405);
    assert.equal((await read('/dev/app.js',{'Accept-Encoding':'gzip'})).headers['content-encoding'],undefined);
    console.log(`Static HTTP checks passed; empty-cache transfer ${before} → ${after} bytes.`);
  }finally{await new Promise(resolve=>server.close(resolve));}
}
test().catch(error=>{console.error(error);process.exitCode=1;});
