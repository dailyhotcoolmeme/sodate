// Real Edge request handler, isolated in-memory tables: no live user posts or votes.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {webcrypto,createHash}=require('node:crypto'),ts=require('../../app/node_modules/typescript');
const filename=process.argv[2]||path.join(__dirname,'../functions/board/index.ts');
const source=fs.readFileSync(filename,'utf8').replace(/^import .* from 'https[^\n]+\n/gm,'');
const token='isolated-participation-device',hash=createHash('sha256').update(token).digest('hex');
let now=Date.parse('2026-12-10T14:59:59.999Z'),handler,readError=false,writeError=false,blocked=false;
const tables={board_posts:[],community_participation:[],board_blocks:[],board_settings:[{id:true}]};let writes=0;
class Clock extends Date {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
const db={from(name){let conditions=[],sort,limit=Infinity,operation=null,value;
 const q={select(){return q},eq(k,v){conditions.push(r=>r[k]===v);return q},gte(k,v){conditions.push(r=>r[k]>=v);return q},is(k,v){conditions.push(r=>r[k]===v);return q},order(k,{ascending}={}){sort={k,ascending};return q},limit(v){limit=v;return q},
 insert(v){operation='insert';value=v;return q},upsert(v){operation='upsert';value=v;return q},
 async maybeSingle(){if(readError)return {data:null,error:{message:'simulated read error'}};let rows=name==='board_blocks'?(blocked?[{owner_token:hash}]:[]):(tables[name]||[]);rows=rows.filter(r=>conditions.every(c=>c(r)));if(sort)rows=rows.slice().sort((a,b)=>String(a[sort.k]).localeCompare(String(b[sort.k]))*(sort.ascending?1:-1));return {data:rows.slice(0,limit)[0]||null,error:null}},
 async single(){if(operation){const result=await execute();return {data:result.error?null:{id:'post-'+writes},error:result.error}}return q.maybeSingle()},
 then(resolve,reject){return execute().then(resolve,reject)}};
 async function execute(){if(writeError)return {data:null,error:{message:'simulated write error'}};if(operation){writes++;const row={id:'post-'+writes,created_at:new Clock().toISOString(),post_kind:'post',is_notice:false,...value};if(operation==='insert'||!(tables[name]||[]).some(r=>r.owner_token===row.owner_token&&r.participation_day===row.participation_day))(tables[name]||=[]).push(row);if(name==='board_posts'&&row.post_kind==='post'&&!row.is_notice&&!tables.community_participation.some(r=>r.owner_token===row.owner_token))tables.community_participation.push({owner_token:row.owner_token,first_post_id:row.id})}return {data:null,error:null}}
 return q}};
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const context=vm.createContext({exports:{},serve:h=>handler=h,createClient:()=>db,AwsClient:class{},Deno:{env:{get:()=> 'isolated'}},crypto:webcrypto,TextEncoder,Request,Response,Date:Clock,console:{error(){}},atob,btoa});vm.runInContext(code,context);
async function call(action,extra={},ownerToken=token){const r=await handler(new Request('https://isolated.invalid',{method:'POST',body:JSON.stringify({action,ownerToken,...extra})}));return {code:r.status,...await r.json()}}
;(async()=>{
 let r=await call('getParticipationStatus');assert.equal(r.status.requiresFirstPost,true);assert.equal(r.status.unlocked,false);assert.equal(writes,0);assert.deepEqual(r.status.question.options,[]);
 assert.equal((await call('participateVote',{day:r.status.day,optionId:'disabled'})).code,400);assert.equal(writes,0);
 writeError=true;assert.equal((await call('createPost',{nickname:'수달27',title:'실패',content:'실패'})).code,500);assert.equal(tables.community_participation.length,0);writeError=false;
 assert.equal((await call('createPost',{nickname:'수달27',title:'😊',content:'😊',avatarId:'bitti_01'})).code,200);r=await call('getParticipationStatus');assert.equal(r.status.requiresFirstPost,false);assert.equal(r.status.unlocked,true);
 now=Date.parse('2027-12-11T15:00:00Z');tables.board_posts=[];r=await call('getParticipationStatus');assert.equal(r.status.unlocked,true);assert.equal(r.status.requiresFirstPost,false);
 assert.equal((await call('getParticipationStatus',{},'another-device')).status.unlocked,false);
 readError=true;assert.equal((await call('getParticipationStatus')).code,500);readError=false;blocked=true;assert.equal((await call('getParticipationStatus')).code,403);
 console.log('Passed: message-only gate, disabled voting, actual post save success/failure, permanent completion after date changes/deletion, owner isolation, blocked and failed reads. No live writes.');
})().catch(e=>{console.error(e);process.exitCode=1})
