import fs from 'fs'
import path from 'path'
import ts from 'typescript'
const root = path.resolve(__dirname, '..')
function allSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? allSources(path.join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [path.join(dir, entry.name)] : [])
}
it('has no old brand in app screen literals, JSX text or active logo references', () => {
  const violations: string[] = []
  for (const file of [...allSources(path.join(root, 'app')), ...allSources(path.join(root, 'components'))]) {
    const source = fs.readFileSync(file, 'utf8')
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    function inspect(node: ts.Node) {
      if ((ts.isStringLiteralLike(node) || ts.isJsxText(node)) && new RegExp(String.fromCodePoint(0xbaa8, 0xc787) + '|logo-stack\\.png|logo-wordmark\\.png').test(node.text)) violations.push(path.relative(root, file) + ': ' + node.text)
      ts.forEachChild(node, inspect)
    }
    inspect(ast)
  }
  expect(violations).toEqual([])
})
it('keeps all three details on external reviews and removes obsolete review entry points', () => {
  for (const file of ['app/event/[id].tsx', 'app/place/[id].tsx']) {
    const source = fs.readFileSync(path.join(root, file), 'utf8')
    expect(source).toContain('<ReviewSection reviews={reviews')
    expect(source).not.toMatch(/ReviewSheet|ReviewCard|후기 작성|r\.source === 'user'/)
  }
  const my = fs.readFileSync(path.join(root, 'app/my/index.tsx'), 'utf8')
  expect(my).not.toContain('내가 쓴 후기')
  expect(fs.existsSync(path.join(root, 'components/ReviewSheet.tsx'))).toBe(false)
  expect(fs.existsSync(path.join(root, 'components/ReviewCard.tsx'))).toBe(false)
})
it('keeps partnership in My and excludes the retired settings screen and entry', () => {
  expect(fs.readFileSync(path.join(root, 'app/my/index.tsx'), 'utf8')).toContain('openOutlink(PARTNER_PAGE_URL)')
  for (const file of ['app/settings.tsx', 'components/ProfileSheet.tsx', 'stores/profileSheetStore.ts']) {
    expect(fs.existsSync(path.join(root, file))).toBe(false)
  }
  for (const file of [...allSources(path.join(root, 'app')), ...allSources(path.join(root, 'components'))]) {
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/['\"]\/settings['\"]|name=\"settings\"|ProfileSheet/)
  }
})
