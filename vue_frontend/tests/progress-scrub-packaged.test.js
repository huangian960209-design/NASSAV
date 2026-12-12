import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { test } from 'node:test'
import { patchProgressScrub } from '../../desktop/scripts/progress-scrub-adapter.mjs'

const require = createRequire(import.meta.url)
const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const parser = readdirSync(packages).find((name) => name.startsWith('@babel+parser@'))
const { parse } = require(`${packages}/${parser}/node_modules/@babel/parser`)
const overlaySource = readFileSync(new URL('../src/components/ProgressScrubPreviewOverlay.vue', import.meta.url), 'utf8')
const fixture = `
let currentTime = -1;
const listeners = new Map();
const video = {currentTime:0,duration:100,
  addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name)=>listeners.delete(name)};
function scrub() {
  const clock={value:0}, duration={value:100};
  const ratio=computed(()=>{const dur=duration.value;return clock.value/dur});
  function apply(x,y) {
    if (!inside(x,y,0,100)) return;
    clock.value = video.currentTime;
    currentTime = Math.min(100,Math.max(0,x));
  }
  function seek(e) { apply(e.clientX,e.clientY); const main=video; main.currentTime=currentTime; }
  function seeked(){clock.value=video.currentTime;}
  function bind(){video.addEventListener('seeked',seeked);}
  bind();
  globalThis.playhead=()=>clock.value/duration.value;
  return {seekMainVideoToPointer:seek,handleScrubPointerMove:()=>{},mainPlayheadRatio:ratio};
}
const component = {__name:"ProgressScrubPreviewOverlay",setup() {
  const {seekMainVideoToPointer:seek,handleScrubPointerMove:move} = scrub();
  const track={style:{},onPointerdown:()=>{},onPointermove:move,onClick:seek};
  const props={duration:0};
  globalThis.hasTrack=()=>props.duration>0;
  globalThis.hasPreview=()=>props.duration>0;
  globalThis.visible=()=>false?(0,['h-4 w-1','h-5 w-1']):null;
  return track;
}};
globalThis.track=component.setup();
globalThis.time=()=>currentTime;
globalThis.tick=(seconds)=>{video.currentTime=seconds;listeners.get('timeupdate')()};
`

test('packaged track captures drag, clamps outside bounds, and ends on release/cancel', () => {
  const code = patchProgressScrub(fixture, { parse, overlaySource })
  const context = vm.createContext({ inside: (x) => x >= 0 && x <= 100, computed: (fn) => fn })
  vm.runInContext(code, context)
  assert.equal(context.visible(), null, 'preserves the original hover visibility condition')
  assert.equal(context.hasTrack(), false, 'preserves the parent duration gate')
  assert.equal(context.hasPreview(), false, 'preserves the preview duration gate')
  const captures = new Set()
  const target = {
    setPointerCapture: (id) => captures.add(id),
    hasPointerCapture: (id) => captures.has(id),
    releasePointerCapture: (id) => captures.delete(id),
  }
  const event = { pointerId: 1, button: 0, isPrimary: true, clientX: 30,
    clientY: 0, currentTarget: target, preventDefault() {}, stopPropagation() {} }
  context.track.onPointerdown(event)
  assert.equal(context.time(), 30)
  assert.equal(captures.has(1), true)
  context.track.onPointermove({ ...event, pointerId: 2, clientX: 80 })
  assert.equal(context.time(), 30)
  context.track.onPointermove({ ...event, clientX: 200 })
  assert.equal(context.time(), 100)
  context.track.onPointerup({ ...event, type: 'pointerup', clientX: -20 })
  assert.equal(context.time(), 0)
  assert.equal(captures.size, 0)
  context.track.onPointerdown(event)
  context.track.onPointercancel({ ...event, type: 'pointercancel', clientX: 70 })
  context.track.onPointermove({ ...event, clientX: 90 })
  assert.equal(context.time(), 30)
  assert.equal(captures.size, 0)
  context.track.onPointerdown({ ...event, button: 2 })
  assert.equal(captures.size, 0)
})

test('refuses missing or ambiguous packaged anchors', () => {
  assert.throws(() => patchProgressScrub('', { parse, overlaySource }), /overlay/)
  assert.throws(() => patchProgressScrub(fixture.replace('seekMainVideoToPointer:seek', 'other:seek'),
    { parse, overlaySource }), /return value/)
})
