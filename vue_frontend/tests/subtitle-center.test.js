import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRenderer, h, nextTick, reactive } from 'vue'
import { subtitlePresets } from '../src/lib/subtitle-presets.js'
import { getSubtitleEntities } from '../src/lib/subtitle-entities.js'

const require = createRequire(import.meta.url)
const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const compiler = readdirSync(packages).find((name) => name.startsWith('@vue+compiler-sfc@'))
const { parse, compileScript } = require(
  path.join(packages, compiler, 'node_modules/@vue/compiler-sfc')
)
async function loadComponent(relative, expose = '') {
  const file = new URL(relative, import.meta.url)
  const source = readFileSync(file, 'utf8').replace(
    '</script>',
    `${expose ? `defineExpose({${expose}})` : ''}\n</script>`
  )
  const { descriptor } = parse(source)
  const code = compileScript(descriptor, { id: 'subtitle-center-test', inlineTemplate: true })
    .content.replace(/from (['"])vue\1/g, `from '${pathToFileURL(require.resolve('vue')).href}'`)
    .replace(/import (\w+) from ['"][^'"]+\.vue['"]/g, 'const $1 = { render: () => null }')
    .replace(
      /from (['"])(\.\.?\/[^'"]+\.js)\1/g,
      (_all, _quote, target) => `from '${new URL(target, file).href}'`
    )
  return (
    await import(
      'data:text/javascript;base64,' +
        Buffer.from(code + '\n//# sourceURL=subtitle-center-component.js').toString('base64')
    )
  ).default
}
const Panel = await loadComponent(
  '../src/components/SubtitlePanel.vue',
  'dictionaryOpen,savedEntityBook,confirmDiscardEntities,requestDictionaryClose,discardEntityDraft,entityBook,entityDirty,entityError,updateEntityBook,saveEntities,tab, selected, chosenLanguages, outputLanguages, preset, quality, translation, contextEnabled, refine, rerecognize, segmentation, job, busy, postDisabled, importOpen, importCandidate, importLanguage, error, formatting, pendingFormatting, generationBody, generateSubtitles, postprocess, runFormatting, applyPreset, toggleAllTracks, refresh, submitImport, chooseImport, act, toolReason'
)
const Task = await loadComponent('../src/components/subtitles/SubtitleTaskStatus.vue')
const Dictionary = await loadComponent(
  '../src/components/subtitles/SubtitleCharacterDictionary.vue',
  'query,status,selectedId,person,visiblePeople,editing,mergeTarget,choose,updatePerson,mergePerson,confirmPerson,addPerson,requestDelete,deletePerson,deletion,excludeOnDelete,restoreExcluded'
)
function node(tag) {
  return {
    tag,
    tagName: tag.toUpperCase(),
    children: [],
    props: {},
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getAttribute(key) {
      return this.props[key]
    },
    setAttribute(key, value) {
      this.props[key] = value
    },
  }
}
function insert(child, parent, anchor = null) {
  if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1)
  child.parent = parent
  const index = anchor ? parent.children.indexOf(anchor) : -1
  if (index < 0) parent.children.push(child)
  else parent.children.splice(index, 0, child)
}
const renderer = createRenderer({
  createElement: node,
  createText: (text) => ({ ...node('text'), text }),
  createComment: () => node('comment'),
  insert,
  remove: (child) => child.parent?.children.splice(child.parent.children.indexOf(child), 1),
  setText: (el, text) => {
    el.text = text
  },
  setElementText: (el, text) => {
    el.text = text
    el.children = []
  },
  patchProp: (el, key, _old, value) => {
    el.props[key] = value
    if (['type', 'value'].includes(key)) el[key] = value
  },
  parentNode: (el) => el.parent,
  nextSibling: (el) => el.parent?.children[el.parent.children.indexOf(el) + 1] || null,
  setScopeId() {},
  insertStaticContent: (_html, parent) => {
    const child = node('static')
    insert(child, parent)
    return [child, child]
  },
})
function walk(root) {
  return [root, ...root.children.flatMap(walk)]
}
async function settle() {
  for (let i = 0; i < 15; i++) {
    await nextTick()
    await Promise.resolve()
  }
}
async function fixture({ empty = false, protectedTrack = false, state = 'done' } = {}) {
  const calls = []
  let job = null
  let attempt = 0
  let failNext = false
  const tracks = empty
    ? []
    : ['ja', 'en', 'zh-TW'].map((language) => ({
        language,
        label: language,
        protected: protectedTrack && language === 'ja',
      }))
  const previous = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
  }
  globalThis.document = { cookie: '' }
  globalThis.localStorage = { getItem: () => 'off', setItem() {} }
  globalThis.fetch = async (url, init) => {
    const body =
      init.body instanceof FormData ? init.body : init.body ? JSON.parse(init.body) : null
    calls.push({ url, method: init.method, body })
    if (failNext && init.method !== 'GET') {
      failNext = false
      return new Response(JSON.stringify({ message: '測試錯誤' }), { status: 400 })
    }
    let data
    if (url.endsWith('/entities'))
      data =
        init.method === 'PUT'
          ? { ...body, revision: body.revision + 1 }
          : { revision: 0, characters: [] }
    else {
      if (init.method === 'POST')
        job = { ...body, attempt: String(++attempt), state, stage: 'done' }
      if (init.method === 'DELETE') job = { ...job, state: 'cancelled' }
      data = {
        tracks,
        job,
        engine_ready: true,
        hy_mt3_ready: true,
        hy_mt3_7b_ready: true,
        management: { cache_ready: true, realign_ready: false, alignment_notice: '不支援獨立對齊' },
      }
    }
    return new Response(JSON.stringify({ data: init.method === 'POST' ? job : data }))
  }
  const trackNodes = []
  const video = {
    style: { setProperty() {} },
    setAttribute() {},
    querySelectorAll: () => trackNodes,
    append: (el) => trackNodes.push(el),
    ownerDocument: {
      createElement: () => ({
        dataset: {},
        track: {},
        addEventListener() {},
        remove() {
          trackNodes.splice(trackNodes.indexOf(this), 1)
        },
      }),
    },
  }
  const props = reactive({ target: 'av:test', video })
  let instance
  const app = renderer.createApp({
    render: () =>
      h(Panel, {
        ...props,
        ref: (value) => {
          instance = value
        },
      }),
  })
  app.mount(node('root'))
  await settle()
  return {
    get ui() {
      return instance
    },
    calls,
    video: props.video,
    fail: () => {
      failNext = true
    },
    complete: async (state, replace = false) => {
      job = { ...job, state, ...(replace ? { attempt: 'replacement' } : {}) }
      await instance.refresh()
      await settle()
    },
    switchTarget: async () => {
      props.target = 'av:other'
      await settle()
    },
    close: () => {
      app.unmount()
      Object.assign(globalThis, previous)
    },
  }
}
test('playback selection and postprocessing selection stay independent; protection disables destructive tools', async () => {
  const f = await fixture({ protectedTrack: true })
  try {
    assert.equal(f.ui.tab, 'manage')
    f.ui.selected = 'ja'
    f.ui.toggleAllTracks()
    assert.equal(f.ui.selected, 'ja')
    assert.equal(f.ui.postDisabled, true)
    f.ui.toggleAllTracks()
    assert.deepEqual(f.ui.chosenLanguages, [])
    assert.equal(f.ui.selected, 'ja')
    assert.match(f.ui.toolReason('realign'), /不支援/)
  } finally {
    f.close()
  }
})
test('empty library defaults to generation; all presets preserve exact parameters and language subsets', async () => {
  const f = await fixture({ empty: true })
  try {
    assert.equal(f.ui.tab, 'generate')
    for (const [key, value] of Object.entries(subtitlePresets)) {
      f.ui.preset = key
      f.ui.applyPreset()
      const body = f.ui.generationBody()
      for (const field of ['quality', 'translation', 'context', 'refine', 'rerecognize'])
        assert.equal(body[field], value[field])
    }
    f.ui.outputLanguages = ['en', 'zh-TW']
    await f.ui.generateSubtitles()
    assert.deepEqual(f.calls.find((c) => c.method === 'POST').body.languages, ['en', 'zh-TW'])
    f.ui.outputLanguages = ['ja']
    const body = f.ui.generationBody()
    assert.equal(body.mode, 'ja')
    assert.equal(body.refine, false)
  } finally {
    f.close()
  }
})
test('independent tools retain their API operation without ASR or translation', async () => {
  const f = await fixture()
  try {
    for (const operation of ['punctuate', 'reflow', 'resegment', 'realign', 'optimize'])
      await f.ui.postprocess(operation)
    const bodies = f.calls.filter((c) => c.method === 'POST').map((c) => c.body)
    assert.deepEqual(
      bodies.map((b) => b.operation),
      ['punctuate', 'reflow', 'resegment', 'realign', 'optimize']
    )
    assert.ok(bodies.every((b) => !('quality' in b) && !('translation' in b)))
  } finally {
    f.close()
  }
})
test('combined formatting chains only after success and retains original languages', async () => {
  const f = await fixture({ state: 'running' })
  try {
    f.ui.chosenLanguages = ['en']
    f.ui.formatting = 'both'
    await f.ui.runFormatting()
    await settle()
    assert.deepEqual(
      f.calls.filter((c) => c.method === 'POST').map((c) => c.body.operation),
      ['punctuate']
    )
    f.ui.chosenLanguages = ['zh-TW']
    await f.complete('done')
    const posts = f.calls.filter((c) => c.method === 'POST')
    assert.deepEqual(
      posts.map((c) => c.body.operation),
      ['punctuate', 'reflow']
    )
    assert.deepEqual(posts[1].body.languages, ['en'])
  } finally {
    f.close()
  }
})
test('failure, cancellation, target changes and request errors stop chained formatting', async () => {
  for (const stop of ['failed', 'cancelled', 'cancel', 'target', 'request', 'replacement']) {
    const f = await fixture({ state: 'running' })
    try {
      f.ui.formatting = 'both'
      if (stop === 'request') f.fail()
      await f.ui.runFormatting()
      await settle()
      if (stop === 'cancel') await f.ui.act('DELETE')
      else if (stop === 'target') await f.switchTarget()
      else if (stop === 'replacement') await f.complete('done', true)
      else if (stop !== 'request') await f.complete(stop)
      await settle()
      assert.equal(f.calls.filter((c) => c.method === 'POST').length, 1, stop)
      assert.equal(f.ui.pendingFormatting, null, stop)
    } finally {
      f.close()
    }
  }
})
test('failed import keeps the dialog and chosen file; successful import preserves original PUT contract', async () => {
  const f = await fixture()
  try {
    const file = new File(['1\n00:00:00,000 --> 00:00:01,000\n字幕\n'], 'test.srt')
    f.ui.importOpen = true
    f.ui.chooseImport(file)
    f.fail()
    await f.ui.submitImport()
    assert.equal(f.ui.importOpen, true)
    assert.equal(f.ui.importCandidate, file)
    assert.match(f.ui.error, /測試錯誤/)
    await f.ui.submitImport()
    assert.equal(f.ui.importOpen, false)
    const body = f.calls.find((c) => c.method === 'PUT').body
    assert.equal(body.get('language'), 'zh-TW')
    assert.equal(body.get('file').name, 'test.srt')
  } finally {
    f.close()
  }
})
test('one task status hides idle progress, collapses completion and emits cancel/retry', async () => {
  for (const state of ['idle', 'running', 'done', 'failed', 'cancelled']) {
    const events = []
    const root = node('root')
    const app = renderer.createApp({
      render: () =>
        h(Task, {
          job: { attempt: '1', state, stage: 'transcribe_ja', progress: 42, operation: 'generate' },
          onCancel: () => events.push('cancel'),
          onRetry: () => events.push('retry'),
        }),
    })
    app.mount(root)
    await settle()
    const elements = walk(root)
    assert.equal(
      elements.filter((el) => el.props.role === 'progressbar').length,
      state === 'running' ? 1 : 0
    )
    assert.ok(elements.filter((el) => el.tag === 'details').every((el) => !el.props.open))
    const button = elements.find((el) => el.tag === 'button')
    if (button) {
      button.props.onClick()
      assert.equal(events[0], state === 'running' ? 'cancel' : 'retry')
    }
    app.unmount()
  }
})

test('nine-person dictionary renders one editor, preserves drafts across search and selection, and merges into the surviving identity', async () => {
  const people = Array.from({ length: 9 }, (_, index) => ({
    id: `person-${index}`,
    name_ja: `日文${index}`,
    name_zh: `人物${index}`,
    name_en: `Person ${index}`,
    aliases: [`Alias ${index}`],
    color: index % 6,
    confirmed: index === 0,
  }))
  const book = reactive({ value: { revision: 3, characters: people } })
  const root = node('root')
  let ui
  let saved = 0
  const app = renderer.createApp({
    render: () =>
      h(Dictionary, {
        book: book.value,
        video: { querySelectorAll: () => [] },
        ref: (value) => {
          ui = value
        },
        'onUpdate:book': (value) => {
          book.value = value
        },
        onSave: () => {
          saved++
        },
      }),
  })
  app.mount(root)
  await settle()
  try {
    assert.equal(
      walk(root).filter((el) => el.tag === 'input').length,
      5,
      'only one set of names, aliases and confirmation controls is rendered'
    )
    ui.updatePerson({ name_zh: '修改名稱', color: 4 })
    ui.choose(book.value.characters[3])
    await settle()
    ui.choose(book.value.characters[0])
    await settle()
    assert.equal(ui.person.name_zh, '修改名稱')
    assert.equal(ui.person.color, 4)
    ui.query = 'alias 3'
    await settle()
    assert.equal(ui.visiblePeople.length, 1)
    assert.equal(ui.person.id, 'person-3')
    ui.query = ''
    ui.status = 'confirmed'
    await settle()
    assert.equal(ui.visiblePeople.length, 1)
    ui.status = 'all'
    ui.choose(book.value.characters[3])
    await settle()
    ui.mergeTarget = 'person-0'
    ui.mergePerson()
    await settle()
    assert.equal(book.value.characters.length, 8)
    const survivor = book.value.characters.find((person) => person.id === 'person-0')
    assert.equal(survivor.color, 4)
    assert.equal(survivor.confirmed, true)
    assert.ok(survivor.aliases.includes('Person 3'))
    ui.confirmPerson()
    await settle()
    assert.equal(saved, 0)
    assert.equal(survivor.confirmed, true)
    assert.equal(book.value.characters.find((person) => person.id === 'person-0').confirmed, false)
  } finally {
    app.unmount()
  }
})

test('dictionary drafts survive completed-job refresh and failed saves', async () => {
  const f = await fixture()
  try {
    const book = {
      revision: 0,
      characters: [
        {
          id: 'draft',
          name_ja: '草稿',
          name_zh: '',
          name_en: '',
          aliases: [],
          confirmed: false,
          color: 0,
        },
      ],
    }
    f.ui.updateEntityBook(book)
    await f.ui.refresh()
    await settle()
    assert.equal(f.ui.entityBook.characters[0].name_ja, '草稿')
    f.fail()
    await f.ui.saveEntities()
    assert.equal(f.ui.entityDirty, true)
    assert.match(f.ui.entityError, /測試錯誤/)
    await f.ui.saveEntities()
    assert.equal(f.ui.entityDirty, false)
    assert.equal(f.ui.entityBook.revision, 1)
  } finally {
    f.close()
  }
})

test('dictionary deletion remains a draft until saved; close requires confirmation and discard restores persisted colors', async () => {
  const f = await fixture()
  try {
    const book = {
      revision: 0,
      characters: [
        {
          id: 'draft',
          name_ja: '田中',
          name_zh: '',
          name_en: '',
          aliases: ['Tanaka'],
          confirmed: true,
          color: 2,
        },
      ],
      excluded: [],
    }
    f.ui.updateEntityBook(book)
    await f.ui.saveEntities()
    f.ui.dictionaryOpen = true
    f.ui.updateEntityBook({ ...f.ui.entityBook, characters: [], excluded: [book.characters[0]] })
    assert.equal(getSubtitleEntities(f.video).characters.length, 1)
    f.ui.requestDictionaryClose(false)
    assert.equal(f.ui.confirmDiscardEntities, true)
    assert.equal(f.ui.dictionaryOpen, true)
    f.ui.discardEntityDraft()
    assert.equal(f.ui.entityBook.characters[0].color, 2)
    assert.equal(f.ui.entityDirty, false)
    f.ui.updateEntityBook({ ...f.ui.entityBook, characters: [], excluded: [book.characters[0]] })
    f.fail()
    await f.ui.saveEntities()
    assert.equal(f.ui.entityDirty, true)
    assert.equal(f.ui.entityBook.characters.length, 0)
    assert.equal(getSubtitleEntities(f.video).characters.length, 1)
    await f.ui.saveEntities()
    assert.equal(getSubtitleEntities(f.video).characters.length, 0)
    assert.equal(f.ui.savedEntityBook.excluded.length, 1)
  } finally {
    f.close()
  }
})
test('deleting the last selected confirmed person uses a confirmation draft and preserves all aliases in exclusions', async () => {
  const original = {
    id: 'last',
    name_ja: '田中',
    name_zh: '田中',
    name_en: 'Tanaka',
    aliases: ['田中さん'],
    confirmed: true,
    color: 4,
  }
  const book = reactive({ value: { revision: 2, characters: [original], excluded: [] } })
  let ui
  let saves = 0
  const root = node('root')
  const app = renderer.createApp({
    render: () =>
      h(Dictionary, {
        book: book.value,
        video: { querySelectorAll: () => [] },
        ref: (value) => {
          ui = value
        },
        'onUpdate:book': (value) => {
          book.value = value
        },
        onSave: () => {
          saves++
        },
      }),
  })
  app.mount(root)
  await settle()
  try {
    ui.requestDelete()
    assert.equal(book.value.characters.length, 1)
    ui.deletion = null
    assert.equal(book.value.characters.length, 1)
    ui.requestDelete()
    ui.excludeOnDelete = true
    ui.deletePerson()
    await settle()
    assert.equal(book.value.characters.length, 0)
    assert.equal(ui.person, null)
    assert.equal(ui.editing, false)
    assert.deepEqual(book.value.excluded[0].aliases, ['田中さん'])
    assert.equal(saves, 0)
    ui.restoreExcluded('last')
    await settle()
    assert.equal(book.value.excluded.length, 0)
  } finally {
    app.unmount()
  }
})
