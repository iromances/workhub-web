import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/** 源码里的导入语句：带 type 的是类型导入，转译后会消失；其余按相对路径找依赖。 */
const IMPORT = /^import\s+(type\s+)?[^;'"]*?from\s*['"](\.[^'"]+)['"]/gm
/** 转译结果里剩下的相对导入：依赖已经拼进同一个模块，这条语句去掉。 */
const RELATIVE_IMPORT = /^import\s+[^;]*?from\s+['"]\.[^'"]*['"];?/gm
/** 转译结果里剩下的相对再导出（export … from './x'）：这些名字已由依赖在那个模块里导出，再导出一次会重名，这条语句去掉。 */
const RELATIVE_REEXPORT = /^export\s+\{[^}]*\}\s*from\s+['"]\.[^'"]*['"];?/gm

function compile(source) {
  return ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext } }).outputText
}

/**
 * 加载纯逻辑模块（.ts）供 node --test 直接断言：连同它相对导入的本地依赖一起转译，按依赖先行的顺序拼成一个模块，
 * 用数据地址加载（数据地址里的模块不能相对导入，所以依赖的 import 语句被去掉，名字靠同一个模块作用域共用）。
 * 只适用于没有运行时第三方依赖的纯逻辑模块，沿用 agent-conversation.test.mjs 的做法，不依赖测试框架。
 *
 * @param {URL | string} entry 模块文件的地址或路径
 */
export async function loadTsModule(entry) {
  const file = entry instanceof URL ? fileURLToPath(entry) : entry
  const compiled = []
  const seen = new Set()
  const visit = path => {
    if (seen.has(path)) return
    seen.add(path)
    const source = readFileSync(path, 'utf8')
    for (const match of source.matchAll(IMPORT)) {
      if (match[1]) continue
      visit(resolve(dirname(path), /\.ts$/.test(match[2]) ? match[2] : `${match[2]}.ts`))
    }
    compiled.push(compile(source).replace(RELATIVE_IMPORT, '').replace(RELATIVE_REEXPORT, ''))
  }
  visit(resolve(file))
  const code = compiled.join('\n')
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}
