// 앱의 약관·개인정보 본문을 공개 웹페이지에도 동일하게 반영한다.
// node scripts/sync-public-legal.cjs ../moit-web [--check]
const fs = require('fs')
const path = require('path')
const ts = require('../app/node_modules/typescript')
const destination = path.resolve(process.argv[2] || '../moit-web')
const check = process.argv.includes('--check')
const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function html(node) {
  if (ts.isJsxText(node)) {
    const lines = node.text.split(/\r\n|\n|\r/)
    let last = lines.length - 1
    while (last >= 0 && !lines[last].trim()) last--
    return escape(lines.map((line, i) => {
      let text = line.replace(/\t/g, ' ')
      if (i > 0) text = text.replace(/^ +/, '')
      if (i < lines.length - 1) text = text.replace(/ +$/, '')
      return text ? text + (i < last ? ' ' : '') : ''
    }).join(''))
  }
  if (ts.isJsxExpression(node)) {
    if (!node.expression) return ''
    if (!ts.isStringLiteral(node.expression)) throw new Error('Unsupported legal expression')
    return escape(node.expression.text).replace(/\n/g, '<br>')
  }
  if (ts.isJsxElement(node)) return '<strong>' + node.children.map(html).join('') + '</strong>'
  throw new Error('Unsupported legal node: ' + node.kind)
}
for (const [name, title] of [['terms', '이용약관'], ['privacy', '개인정보처리방침']]) {
  const source = fs.readFileSync(path.resolve(__dirname, '../app/app/' + name + '.tsx'), 'utf8')
  const ast = ts.createSourceFile(name + '.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let scroll
  function find(node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'ScrollView') scroll = node
    ts.forEachChild(node, find)
  }
  find(ast)
  if (!scroll) throw new Error('No legal content: ' + name)
  let section = 0
  const links = []
  const content = scroll.children.filter(ts.isJsxElement).map(node => {
    const style = node.openingElement.attributes.properties.find(p => p.name?.text === 'style')?.initializer?.expression?.getText(ast)
    const body = node.children.map(html).join('')
    if (style === 'styles.date') return '<header><h1>' + title + '</h1><div class="date">소개팅모아 · ' + body + '</div></header>'
    if (style === 'styles.sectionTitle') {
      const id = 'sec' + ++section
      links.push('<li><a class="block py-1.5 text-[13px] leading-snug text-on-surface-variant hover:text-primary transition-colors" href="#' + id + '">' + body + '</a></li>')
      return '<h2 id="' + id + '">' + body + '</h2>'
    }
    return '<p>' + body + '</p>'
  }).join('\n')
  const target = path.join(destination, name + '.html')
  const old = fs.readFileSync(target, 'utf8')
  const updated = old.replace(/(<article\b[^>]*>)[\s\S]*?<\/article>/, '$1\n' + content + '\n</article>')
    .replace(/(<aside\b[\s\S]*?<ul>)[\s\S]*?(<\/ul>)/, '$1' + links.join('') + '$2')
  if (check) { if (old !== updated) throw new Error(name + ': app/web legal content differs') }
  else fs.writeFileSync(target, updated)
  console.log(name + ': ' + (check ? 'matched' : 'synced') + ', sections=' + section)
}
