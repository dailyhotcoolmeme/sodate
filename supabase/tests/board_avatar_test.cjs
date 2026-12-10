// Run the real board request handler in an isolated database stub. Never creates live posts.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { webcrypto } = require('node:crypto')
const ts = require('../../app/node_modules/typescript')
const sourcePath = process.argv[2] || path.join(__dirname, '../functions/board/index.ts')
const source = fs.readFileSync(sourcePath, 'utf8').replace(/^import .* from 'https[^\n]+\n/gm, '')
let handler
let writes = []
const supabase = { from(table) {
  let inserted = null
  const query = {
    select() { return query }, eq() { return query }, order() { return query }, limit() { return query }, gte() { return query }, is() { return query },
    insert(value) { inserted = value; writes.push({ table, value }); return query },
    async maybeSingle() { return { data: null, error: null } },
    async single() { return { data: inserted ? { id: 'isolated-id' } : table === 'board_settings' ? { post_cooldown_seconds: 30, comment_cooldown_seconds: 10 } : null, error: null } },
  }
  return query
} }
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
const context = vm.createContext({ exports: {}, serve: h => { handler = h }, createClient: () => supabase, AwsClient: class {}, Deno: { env: { get: () => 'isolated' } }, crypto: webcrypto, TextEncoder, Request, Response, console, Buffer, atob, btoa })
vm.runInContext(compiled, context)
async function request(action, avatarId, content = '😊❤️') {
  writes = []
  const response = await handler(new Request('https://isolated.invalid/board', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ action, ownerToken: 'isolated-token-not-a-live-device', nickname: '테스트수달27', title: content, content, postId:'test-post', avatarId }) }))
  const data = await response.json()
  assert.equal(response.status, 200, JSON.stringify(data))
  assert.equal(writes.length, 1)
  assert.equal(writes[0].table, action === 'createPost' ? 'board_posts' : 'board_comments')
  assert.equal(writes[0].value.content, content)
  return writes[0].value.avatar_id
}
;(async () => {
  for (const action of ['createPost','createComment']) {
    for (let i=1;i<=30;i++) {
      const id = `bitti_${String(i).padStart(2,'0')}`
      assert.equal(await request(action, id), id)
    }
    for (const id of ['thumbs_01','thumbs_24']) assert.equal(await request(action,id),id)
    const legacy = await request(action, undefined)
    assert.match(legacy, /^thumbs_(0[1-9]|1[0-9]|2[0-4])$/)
    for (const id of ['bitti_00','bitti_31','bitti_99','thumbs_25','https://bad.invalid/avatar','bitti_01\n',{}]) assert.equal(await request(action,id),legacy)
  }
  console.log('Passed: actual post/comment handlers preserve all 30 avatars, legacy IDs and emoji-only text; invalid IDs retain legacy fallback. No live writes.')
})().catch(e => { console.error(e); process.exitCode=1 })
