'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {gzipSync}=require('node:zlib');

const assetFiles=new Map([
  ['/',['index.html','text/html; charset=utf-8']],
  ['/app.js',['app.js','text/javascript; charset=utf-8']],
  ['/style.css',['style.css','text/css; charset=utf-8']]
]);

function acceptedEncodings(value=''){
  const weights=new Map();
  for(const part of value.toLowerCase().split(',')){
    const [encoding,...params]=part.trim().split(';').map(s=>s.trim());
    if(!encoding)continue;
    const raw=params.find(p=>/^q\s*=/.test(p));
    const weight=raw===undefined?1:Number(raw.split('=',2)[1].trim());
    weights.set(encoding,Number.isFinite(weight)&&weight>=0&&weight<=1?weight:0);
  }
  const wildcard=weights.get('*');
  const gzip=weights.get('gzip')??wildcard??0;
  const identity=weights.get('identity')??(wildcard===0?0:1);
  return {gzip,identity,preferGzip:gzip>0&&(!weights.has('identity')||gzip>=identity)};
}

function variant(body){
  return {body,etag:'"'+crypto.createHash('sha256').update(body).digest('base64url')+'"'};
}
function etagMatches(value,etag){
  return typeof value==='string'&&value.split(',').some(part=>{
    const tag=part.trim();
    return tag==='*'||tag.replace(/^W\//,'')===etag;
  });
}

function createStaticServer(directory,version,production){
  function read(file){
    return file==='index.html'?Buffer.from(fs.readFileSync(path.join(directory,file),'utf8').replaceAll('__APP_VERSION__',version)):fs.readFileSync(path.join(directory,file));
  }
  const assets=new Map();
  if(production){
    for(const [route,[file,type]] of assetFiles){
      const body=read(file);
      const gzip=gzipSync(body);
      assets.set(route,{type,plain:variant(body),gzip:gzip.length<body.length?variant(gzip):null});
    }
  }
  return (req,res,pathname)=>{
    const file=assetFiles.get(pathname);
    if(!file){res.writeHead(404);return res.end('Not found');}
    if(!['GET','HEAD'].includes(req.method)){
      res.writeHead(405,{Allow:'GET, HEAD'});return res.end('Method not allowed');
    }
    if(!production){
      const body=read(file[0]);
      res.writeHead(200,{'Cache-Control':'no-cache','Content-Type':file[1],'Content-Length':body.length});
      return res.end(req.method==='HEAD'?undefined:body);
    }
    const asset=assets.get(pathname),weights=acceptedEncodings(req.headers['accept-encoding']);
    const useGzip=Boolean(asset.gzip&&weights.preferGzip);
    if(!useGzip&&!weights.identity){
      res.writeHead(406,{Vary:'Accept-Encoding'});return res.end();
    }
    const chosen=useGzip?asset.gzip:asset.plain;
    const headers={'Cache-Control':'no-cache',Vary:'Accept-Encoding',ETag:chosen.etag,'Content-Type':asset.type,...(useGzip?{'Content-Encoding':'gzip'}:{})};
    if(etagMatches(req.headers['if-none-match'],chosen.etag)){
      res.writeHead(304,headers);return res.end();
    }
    res.writeHead(200,{...headers,'Content-Length':chosen.body.length});
    return res.end(req.method==='HEAD'?undefined:chosen.body);
  };
}

module.exports={createStaticServer};
