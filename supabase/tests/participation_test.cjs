// Real Edge request handler, isolated in-memory tables: no live user posts or votes.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {webcrypto,createHash}=require('node:crypto'),ts=require('../../app/node_modules/typescript');
const filename=process.argv[2]||path.join(__dirname,'../functions/board/index.ts');
const source=fs.readFileSync(filename,'utf8').replace(/^import .* from 'https[^\n]+\n/gm,'');
const token='isolated-participation-device',hash=createHash('sha256').update(token).digest('hex');
let now=Date.parse('2026-12-10T14:59:59.999Z'),handler,readError=false,writeError=false,blocked=false;
const tables={board_posts:[],community_daily_votes:[],board_blocks:[],board_settings:[{id:true}]};let writes=0;
class Clock extends Date {constructor(...args){super(...(args.length?args:[now]))}static now(){return now}}
const db={from(name){let conditions=[],sort,limit=Infinity,operation=null,value;
 const q={select(){return q},eq(k,v){conditions.push(r=>r[k]===v);return q},gte(k,v){conditions.push(r=>r[k]>=v);return q},is(k,v){conditions.push(r=>r[k]===v);return q},order(k,{ascending}={}){sort={k,ascending};return q},limit(v){limit=v;return q},
 insert(v){operation='insert';value=v;return q},upsert(v){operation='upsert';value=v;return q},
 async maybeSingle(){if(readError)return {data:null,error:{message:'simulated read error'}};let rows=name==='board_blocks'?(blocked?[{owner_token:hash}]:[]):(tables[name]||[]);rows=rows.filter(r=>conditions.every(c=>c(r)));if(sort)rows=rows.slice().sort((a,b)=>String(a[sort.k]).localeCompare(String(b[sort.k]))*(sort.ascending?1:-1));return {data:rows.slice(0,limit)[0]||null,error:null}},
 async single(){if(operation){const result=await execute();return {data:result.error?null:{id:'post-'+writes},error:result.error}}return q.maybeSingle()},
 then(resolve,reject){return execute().then(resolve,reject)}};
 async function execute(){if(writeError)return {data:null,error:{message:'simulated write error'}};if(operation){writes++;const row={id:'post-'+writes,created_at:new Clock().toISOString(),post_kind:'post',is_notice:false,...value};if(operation==='insert'||!(tables[name]||[]).some(r=>r.owner_token===row.owner_token&&r.participation_day===row.participation_day))(tables[name]||=[]).push(row)}return {data:null,error:null}}
 return q}};
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const context=vm.createContext({exports:{},serve:h=>handler=h,createClient:()=>db,AwsClient:class{},Deno:{env:{get:()=> 'isolated'}},crypto:webcrypto,TextEncoder,Request,Response,Date:Clock,console:{error(){}},atob,btoa});vm.runInContext(code,context);
async function call(action,extra={},ownerToken=token){const r=await handler(new Request('https://isolated.invalid',{method:'POST',body:JSON.stringify({action,ownerToken,...extra})}));return {code:r.status,...await r.json()}}
;(async()=>{
 let r=await call('getParticipationStatus');assert.equal(r.status.day,'2026-12-10');assert.equal(r.status.requiresFirstPost,true);assert.equal(r.status.unlocked,false);assert.equal(writes,0);
 r=await call('participateVote',{day:r.status.day,optionId:r.status.question.options[0].id});assert.equal(r.code,400);assert.equal(writes,0);
 assert.equal((await call('createPost',{nickname:'수달27',title:'😊',content:'😊',avatarId:'bitti_01'})).code,200);
 r=await call('getParticipationStatus');assert.equal(r.status.requiresFirstPost,false);assert.equal(r.status.unlocked,true);
 now=Date.parse('2026-12-10T15:00:00Z');r=await call('getParticipationStatus');assert.equal(r.status.day,'2026-12-11');assert.equal(r.status.requiresFirstPost,false);assert.equal(r.status.unlocked,false);
 const today=r.status;let before=writes;
 assert.equal((await call('participateVote',{day:'2026-12-10',optionId:today.question.options[0].id})).code,409);
 assert.equal((await call('participateVote',{day:today.day,optionId:'forged'})).code,400);assert.equal(writes,before);
 writeError=true;r=await call('participateVote',{day:today.day,optionId:today.question.options[0].id});assert.equal(r.code,500);assert.equal(tables.community_daily_votes.length,0);writeError=false;
 r=await call('participateVote',{day:today.day,optionId:today.question.options[0].id});assert.equal(r.code,200);assert.equal(r.status.unlocked,true);assert.equal(r.status.voteOptionId,today.question.options[0].id);assert.equal(tables.community_daily_votes.length,1);
 await call('participateVote',{day:today.day,optionId:today.question.options[1].id});assert.equal(tables.community_daily_votes.length,1);assert.equal(tables.community_daily_votes[0].option_id,today.question.options[0].id);
 assert.equal((await call('getParticipationStatus',{},'another-device')).status.unlocked,false);
 now=Date.parse('2026-12-11T15:00:00Z');r=await call('getParticipationStatus');assert.equal(r.status.unlocked,false);
 readError=true;assert.equal((await call('getParticipationStatus')).code,500);readError=false;
 blocked=true;assert.equal((await call('getParticipationStatus')).code,403);blocked=false;
 tables.board_posts[0].created_at='2026-12-11T15:00:00+00:00';r=await call('getParticipationStatus');assert.equal(r.status.unlocked,true);
 console.log('Passed: first-post gate, actual emoji post, KST midnight, vote success/failure/idempotency, stale/forged choices, owner isolation, blocked devices and offset timestamps. No live writes.');
})().catch(e=>{console.error(e);process.exitCode=1})
