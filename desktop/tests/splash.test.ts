import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import type { StartupProgress } from '../src/main/types.js'

// A small DOM adapter runs the actual renderer without starting local services.
class Element {
  className = ''
  textContent = ''
  innerHTML = ''
  disabled = false
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  attributes: Record<string, string> = {}
  children: Element[] = []
  events: Record<string, () => Promise<void>> = {}
  classes = new Set<string>()
  classList = {
    add: (name: string) => this.classes.add(name),
    remove: (name: string) => this.classes.delete(name),
    toggle: (name: string, enabled: boolean) =>
      enabled ? this.classes.add(name) : this.classes.delete(name),
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value
  }
  removeAttribute(name: string) {
    delete this.attributes[name]
  }
  replaceChildren(...children: Element[]) {
    this.children = children
  }
  querySelector(selector: string) {
    return this.children.find((child) => `.${child.className}` === selector)
  }
  addEventListener(name: string, callback: () => Promise<void>) {
    this.events[name] = callback
  }
}

function renderer() {
  const elements = new Map<string, Element>()
  const get = (selector: string) => {
    if (!elements.has(selector)) elements.set(selector, new Element())
    return elements.get(selector)!
  }
  const stages = ['configuration', 'runtime', 'port', 'build', 'health', 'operator'].map((name) => {
    const stage = new Element()
    stage.dataset.stage = name
    stage.textContent = name
    return stage
  })
  let progress!: (event: StartupProgress) => void
  let launch!: () => void
  const api = {
    onProgress: (callback: typeof progress) => {
      progress = callback
    },
    onSetupRequired: () => undefined,
    onLaunchReady: (callback: typeof launch) => {
      launch = callback
    },
    retry: async () => undefined,
    openLogs: async () => undefined,
  }
  const body = new Element()
  const context = vm.createContext({
    window: { nassavDesktop: api },
    document: {
      body,
      querySelector: get,
      querySelectorAll: () => stages,
      createElement: () => new Element(),
    },
  })
  vm.runInContext(readFileSync(path.resolve('src/renderer/splash.js'), 'utf8'), context)
  return {
    get,
    stages,
    body,
    api,
    progress: (event: StartupProgress) => progress(event),
    launch: () => launch(),
  }
}

test('splash counts only completed events, including duplicate and ready events', () => {
  const ui = renderer()
  ui.progress({ stage: 'configuration', state: 'running', message: 'preparing' })
  assert.equal(ui.get('#startup-progress').attributes['aria-valuenow'], '0')
  ui.progress({ stage: 'configuration', state: 'complete', message: 'done' })
  ui.progress({ stage: 'configuration', state: 'complete', message: 'done' })
  assert.equal(ui.get('#progress-count').textContent, '1 / 6 階段')
  for (const stage of ['runtime', 'port', 'build', 'health', 'operator'] as const) {
    ui.progress({ stage, state: 'complete', message: 'done' })
  }
  ui.progress({ stage: 'ready', state: 'complete', message: 'opening' })
  assert.equal(ui.get('#progress-fill').style.width, '100%')
  assert.equal(ui.get('#progress-title').textContent, '系統已就緒')
  assert.equal(ui.body.classes.has('launch-ready'), false)
  ui.launch()
  assert.equal(ui.body.classes.has('launch-ready'), true)
})

test('splash marks the failing stage and clears stale states on a new attempt', () => {
  const ui = renderer()
  ui.progress({ stage: 'configuration', state: 'complete', message: 'done' })
  ui.progress({ stage: 'build', state: 'running', message: 'Redis · Byparr · API · Workers' })
  ui.progress({ stage: 'services', state: 'error', message: '<service failed>' })
  assert.equal(ui.stages[3].dataset.state, 'error')
  assert.equal(ui.get('#startup-error-message').textContent, '<service failed>')
  assert.equal(ui.get('#startup-error').classes.has('hidden'), false)
  assert.equal(ui.get('#progress-count').textContent, '1 / 6 階段')
  ui.progress({ stage: 'configuration', state: 'running', message: 'retrying' })
  assert.equal(ui.get('#progress-count').textContent, '0 / 6 階段')
  assert.equal(ui.stages[3].dataset.state, 'waiting')
  assert.equal(ui.get('#startup-error').classes.has('hidden'), true)
})

test('splash exposes retry and log failures and re-enables their controls', async () => {
  const ui = renderer()
  ui.api.retry = async () => {
    throw new Error('retry unavailable')
  }
  await ui.get('#retry-button').events.click()
  assert.equal(ui.get('#startup-error-message').textContent, 'Error: retry unavailable')
  assert.equal(ui.get('#retry-button').disabled, false)
  ui.api.openLogs = async () => {
    throw new Error('logs unavailable')
  }
  await ui.get('#logs-button').events.click()
  assert.equal(ui.get('#logs-error').textContent, 'Error: logs unavailable')
  assert.equal(ui.get('#logs-button').disabled, false)
})
