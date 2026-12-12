import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRenderer, h, nextTick, ref } from 'vue'

const require = createRequire(import.meta.url)
const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const compilerPackage = readdirSync(packages).find((name) => name.startsWith('@vue+compiler-sfc@'))
const { parse, compileScript } = require(
  path.join(packages, compilerPackage, 'node_modules/@vue/compiler-sfc')
)
const file = new URL('../src/components/SubtitleCarouselSelector.vue', import.meta.url)
const { descriptor } = parse(readFileSync(file, 'utf8'))
const code = compileScript(descriptor, { id: 'carousel-test', inlineTemplate: true })
  .content.replace(/from (['"])vue\1/g, `from '${pathToFileURL(require.resolve('vue')).href}'`)
  .replace(
    "from '../lib/subtitle-carousel.js'",
    `from '${new URL('../src/lib/subtitle-carousel.js', import.meta.url).href}'`
  )
const { default: Selector } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
)

function node(tag) {
  return {
    tag,
    children: [],
    props: {},
    style: {},
    clientWidth: 200,
    animate() {
      return { finished: Promise.resolve(), cancel() {} }
    },
    setPointerCapture() {},
    hasPointerCapture() {
      return true
    },
    releasePointerCapture() {},
  }
}
function insert(child, parent) {
  if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
  child.parent = parent
  parent.children.push(child)
}
function walk(root) {
  return [root, ...root.children.flatMap(walk)]
}
const renderer = createRenderer({
  createElement: node,
  createText: (text) => ({ ...node('text'), text }),
  createComment: () => node('comment'),
  insert,
  remove: (child) => {
    child.parent?.children.splice(child.parent.children.indexOf(child), 1)
  },
  setText: (element, text) => {
    element.text = text
  },
  setElementText: (element, text) => {
    element.text = text
    element.children = []
  },
  patchProp: (element, key, _old, value) => {
    element.props[key] = value
  },
  parentNode: (element) => element.parent,
  nextSibling: () => null,
  setScopeId() {},
  insertStaticContent: (_html, parent) => {
    const child = node('static')
    insert(child, parent)
    return [child, child]
  },
})

test('actual selector keeps one centered label during arrows and pointer swipes, including empty subtitles', async () => {
  const value = ref('')
  const options = ref([
    { value: 'ja', label: '日本語' },
    { value: 'en', label: 'English' },
  ])
  const changes = []
  const root = node('root')
  const app = renderer.createApp({
    render: () =>
      h(Selector, {
        modelValue: value.value,
        options: options.value,
        'onUpdate:modelValue': (next) => {
          value.value = next
        },
        onChange: (next) => changes.push(next),
      }),
  })
  app.mount(root)
  const label = () => walk(root).filter((element) => element.tag === 'span')
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await nextTick()
      await Promise.resolve()
      assert.equal(label().length, 1, 'adjacent option labels must never coexist')
    }
  }
  try {
    assert.equal(label()[0].text, '關閉字幕')
    assert.match(label()[0].props.class, /text-center/)
    const buttons = walk(root).filter((element) => element.tag === 'button')
    buttons[1].props.onClick()
    await settle()
    assert.equal(value.value, 'ja')
    assert.equal(label()[0].text, '日本語')
    const viewport = walk(root).find((element) => element.props.onPointerdown)
    viewport.props.onPointerdown({
      isPrimary: true,
      button: 0,
      pointerId: 1,
      clientX: 100,
      currentTarget: viewport,
    })
    viewport.props.onPointermove({ pointerId: 1, clientX: 230 })
    assert.equal(label()[0].style.transform, 'translateX(130px)')
    viewport.props.onPointerup({ type: 'pointerup', pointerId: 1, currentTarget: viewport })
    await settle()
    assert.equal(value.value, '')
    assert.equal(label()[0].text, '關閉字幕')
    assert.deepEqual(changes, ['ja', ''])
    options.value = []
    await settle()
    assert.equal(label()[0].text, '關閉字幕')
    assert.ok(buttons.every((button) => button.props.disabled))
    viewport.props.onPointerdown({
      isPrimary: true,
      button: 0,
      pointerId: 2,
      clientX: 100,
      currentTarget: viewport,
    })
    viewport.props.onPointermove({ pointerId: 2, clientX: 250 })
    assert.equal(label()[0].style.transform, '')
    assert.deepEqual(changes, ['ja', ''])
  } finally {
    app.unmount()
  }
})
