import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

import { loadTsModule } from './load-ts-module.mjs'

/**
 * REQ-447e8c6a：登录后的页面有「枢纽」「经典」两套皮肤。
 * 这里覆盖三件事：风格偏好的读写与应用（src/uiStyle.ts 的纯逻辑）、接入点与它保持一致、
 * 枢纽样式里的每条规则都挂在 <html data-style="hub"> 之下（否则经典风格会被改到）。
 */
const {
  DEFAULT_UI_STYLE,
  STANDALONE_PATH_PATTERN,
  UI_STYLE_ATTRIBUTE,
  UI_STYLE_STORAGE_KEY,
  applyUiStyle,
  isShellRoute,
  normalizeUiStyle,
  readUiStyle,
  writeUiStyle,
} = await loadTsModule(new URL('../src/uiStyle.ts', import.meta.url))

const read = (relative) => readFileSync(new URL(relative, import.meta.url), 'utf8')

const fakeStorage = (initial = {}) => {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data,
  }
}

const fakeRoot = () => {
  const attributes = new Map()
  return {
    attributes,
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  }
}

test('只有 classic 和 hub 是合法的风格值，其余一律归到默认的枢纽', () => {
  assert.equal(DEFAULT_UI_STYLE, 'hub')
  assert.equal(normalizeUiStyle('classic'), 'classic')
  assert.equal(normalizeUiStyle('hub'), 'hub')
  for (const value of [undefined, null, '', 'HUB', 'Classic', 'dark', 0, {}, []]) {
    assert.equal(normalizeUiStyle(value), 'hub', `应把 ${JSON.stringify(value)} 归为 hub`)
  }
})

test('读偏好：存了经典才是经典；没存或存储不可用时是枢纽，不向外抛', () => {
  assert.equal(readUiStyle(fakeStorage({ [UI_STYLE_STORAGE_KEY]: 'classic' })), 'classic')
  assert.equal(readUiStyle(fakeStorage({ [UI_STYLE_STORAGE_KEY]: 'hub' })), 'hub')
  assert.equal(readUiStyle(fakeStorage()), 'hub')
  assert.equal(readUiStyle(fakeStorage({ [UI_STYLE_STORAGE_KEY]: 'whatever' })), 'hub')
  const broken = { getItem: () => { throw new Error('denied') } }
  assert.equal(readUiStyle(broken), 'hub')
})

test('写偏好：写入的是归一后的值；写不进去时函数正常返回', () => {
  const storage = fakeStorage()
  writeUiStyle('classic', storage)
  assert.equal(storage.data.get(UI_STYLE_STORAGE_KEY), 'classic')
  writeUiStyle('not-a-style', storage)
  assert.equal(storage.data.get(UI_STYLE_STORAGE_KEY), 'hub')
  const broken = { setItem: () => { throw new Error('QuotaExceededError') } }
  assert.doesNotThrow(() => writeUiStyle('classic', broken))
})

test('应用偏好：写 <html> 的 data-style 属性；传 null 表示不在登录后的页面里，摘掉属性', () => {
  const root = fakeRoot()
  applyUiStyle('classic', root)
  assert.equal(root.attributes.get(UI_STYLE_ATTRIBUTE), 'classic')
  applyUiStyle('hub', root)
  assert.equal(root.attributes.get(UI_STYLE_ATTRIBUTE), 'hub')
  applyUiStyle(null, root)
  assert.equal(root.attributes.has(UI_STYLE_ATTRIBUTE), false)
})

test('独立页面：登录、企微回调、MCP 授权不带风格属性，其余路径都带', () => {
  for (const path of ['/login', '/login/wecom', '/oauth/authorize', '/mcp/approvals/abc123']) {
    assert.equal(STANDALONE_PATH_PATTERN.test(path), true, `${path} 是独立页面`)
  }
  for (const path of ['/', '/dashboard', '/demands/list', '/loginx', '/oauth/authorize-page', '/mcp/resources']) {
    assert.equal(STANDALONE_PATH_PATTERN.test(path), false, `${path} 是登录后的页面`)
  }
})

test('布局路由及其子路由算登录后的页面', () => {
  const route = (...meta) => ({ matched: meta.map((item) => ({ meta: item })) })
  assert.equal(isShellRoute(route({ shell: true })), true)
  assert.equal(isShellRoute(route({ shell: true }, { title: '工作台' })), true)
  assert.equal(isShellRoute(route({ public: true })), false)
  assert.equal(isShellRoute(route({})), false)
  assert.equal(isShellRoute(route()), false)
})

test('接入点与 uiStyle.ts 一致：内联脚本的存储键与独立页面路径、样式引入顺序、布局路由标记', () => {
  const html = read('../index.html')
  assert.ok(html.includes(`localStorage.getItem('${UI_STYLE_STORAGE_KEY}') === 'classic'`), '内联脚本读同一个存储键')
  assert.ok(html.includes(`/${STANDALONE_PATH_PATTERN.source}/.test(location.pathname)`), '内联脚本用同一个独立页面正则')
  assert.ok(html.includes(`setAttribute('${UI_STYLE_ATTRIBUTE}', style)`), '内联脚本写同一个属性')
  assert.ok(html.indexOf('<script>') < html.indexOf('<script type="module"'), '内联脚本排在应用脚本之前')

  const main = read('../src/main.ts')
  const baseCss = main.indexOf("import './assets/main.css'")
  const hubCss = main.indexOf("import './styles/hub/index.css'")
  const elementCss = main.indexOf("import 'element-plus/dist/index.css'")
  assert.ok(elementCss >= 0 && baseCss > elementCss, '先引入 Element Plus 的样式')
  assert.ok(hubCss > baseCss, '枢纽样式排在经典的全局样式之后，才能覆盖它')
  assert.ok(main.includes('syncUiStyleWithRouter(router,'), '路由切换后同步风格属性')

  const router = read('../src/router/index.ts')
  const layoutRoute = router.slice(router.indexOf("path: '/',"), router.indexOf("children: [", router.indexOf("path: '/',")))
  assert.ok(layoutRoute.includes('meta: { shell: true }'), '布局路由带 meta.shell')
  assert.equal((router.match(/shell: true/g) || []).length, 1, '只有布局路由带这个标记')

  const globalCss = read('../src/assets/main.css')
  assert.equal(globalCss.includes('data-style'), false, '经典的全局样式里不出现风格属性')
})

/** 只在括号外面切分选择器列表：:is(.a, .b) 里的逗号不属于列表分隔 */
function splitSelectors(prelude) {
  const parts = []
  let depth = 0
  let current = ''
  for (const char of prelude) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map((item) => item.trim()).filter(Boolean)
}

/** 粗略切分 CSS：返回每个规则的选择器列表，跳过注释、@import 和 @keyframes 的内部。 */
function selectorsOf(css, file) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const selectors = []
  const stack = []
  let buffer = ''
  let keyframes = 0
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') {
      const prelude = buffer.trim()
      buffer = ''
      if (/^@keyframes\b/.test(prelude)) {
        keyframes += 1
        stack.push(null)
      } else if (/^@(media|supports|layer|container)\b/.test(prelude)) {
        stack.push(null)
      } else {
        const list = splitSelectors(prelude)
        selectors.push(...list.map((selector) => ({ selector, file })))
        stack.push(true)
      }
    } else if (char === '}') {
      buffer = ''
      const opened = stack.pop()
      if (opened === null && keyframes > 0 && stack.every((entry) => entry === null)) {
        keyframes = Math.max(0, keyframes - 1)
      }
    } else if (char === ';' && stack.length === 0) {
      buffer = ''
    } else {
      buffer += char
    }
  }
  return selectors
}

test('枢纽样式里的每条规则都挂在 <html data-style="hub"> 之下，经典风格不会被改到', () => {
  const dir = new URL('../src/styles/hub/', import.meta.url)
  const files = readdirSync(dir).filter((name) => name.endsWith('.css')).sort()
  assert.deepEqual(files, ['base.css', 'dashboard.css', 'index.css', 'intake-list.css', 'overlays.css', 'shell.css'])
  const entry = read('../src/styles/hub/index.css')
  const order = [...entry.matchAll(/@import '\.\/([\w-]+)\.css';/g)].map((match) => `${match[1]}.css`)
  assert.deepEqual(order, ['base.css', 'shell.css', 'overlays.css', 'dashboard.css', 'intake-list.css'], '引入顺序固定：令牌在前，页面在后')
  for (const file of files) {
    const css = readFileSync(new URL(file, dir), 'utf8')
    for (const { selector } of selectorsOf(css, file)) {
      assert.ok(selector.startsWith("html[data-style='hub']"), `${file} 里有规则没有挂在枢纽之下：${selector}`)
    }
  }
})
