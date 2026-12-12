import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { patchRemoteSettings } from '../../desktop/scripts/remote-settings-adapter.mjs'
import { summarizePeerStats } from '../src/transport/remote-diagnostics.js'
import { remoteSettingsRequest } from '../src/transport/remote-settings-api.js'

const packages = fileURLToPath(new URL('../node_modules/.pnpm/', import.meta.url))
const parser = readdirSync(packages).find((name) => name.startsWith('@babel+parser@'))
const require = createRequire(import.meta.url)
const { parse } = require(path.join(packages, parser, 'node_modules/@babel/parser'))
const fixture = `import {z as ref,s as h} from "./index-hash.js";
const Sidebar={__name:"SettingsSidebarMenu",setup(props){return()=>props.items.map(item=>item.svg?h("svg"):h("span"))}};
const View={__name:"SettingsView",setup(){const active=ref("general");const menu=[{id:"general"},{id:"cookies"}];const allowed=new Set(["general","cookies"]);return()=>active.value==="cookies"?h("div"):h("main")}};`

test('preserved settings receives a route-aware remote category, a real SVG and the shared settings page', () => {
  const result = patchRemoteSettings(fixture, {
    parse,
    pageUrl: '/insights-addon/remote-settings.html',
  })
  parse(result, { sourceType: 'module' })
  assert.ok(result.includes('name:"遠端存取"'))
  assert.ok(result.includes('new Set(["general","cookies","remote-access"])'))
  assert.ok(result.includes('src:"/insights-addon/remote-settings.html"'))
  assert.ok(result.includes('class:"w-6 h-6 shrink-0"'))
  assert.throws(
    () => patchRemoteSettings(result, { parse, pageUrl: '/unused' }),
    /already installed/
  )
  assert.throws(
    () =>
      patchRemoteSettings(fixture.replace('new Set(["general","cookies"])', 'new Set([])'), {
        parse,
      }),
    /not unique/
  )
})

test('diagnostics uses selected ICE stats and distinguishes missing metrics, direct paths and relay paths', () => {
  const report = new Map([
    ['transport', { type: 'transport', selectedCandidatePairId: 'pair' }],
    [
      'pair',
      {
        type: 'candidate-pair',
        localCandidateId: 'local',
        remoteCandidateId: 'remote',
        bytesSent: 2000,
        bytesReceived: 3000,
        currentRoundTripTime: 0.025,
      },
    ],
    ['local', { candidateType: 'host' }],
    ['remote', { candidateType: 'srflx' }],
  ])
  const direct = summarizePeerStats(report)
  assert.equal(direct.route, 'p2p')
  assert.equal(direct.rttMs, 25)
  assert.equal(direct.sendBytesPerSecond, null)
  report.set('local', { candidateType: 'relay' })
  assert.equal(summarizePeerStats(report).route, 'turn')
  const missing = summarizePeerStats(new Map())
  assert.equal(missing.route, 'unknown')
  assert.equal(missing.rttMs, null)
  assert.equal(missing.bytesReceived, null)
  const reset = summarizePeerStats(report, {
    timestamp: Date.now() - 1000,
    bytesSent: 9999,
    bytesReceived: 9999,
  })
  assert.equal(reset.sendBytesPerSecond, null)
})

test('desktop settings is unavailable on the public PWA and only invokes the typed desktop bridge', async () => {
  await assert.rejects(remoteSettingsRequest('start', {}, { parent: null }), /桌面版/)
  const calls = []
  const parent = {
    nassavDesktop: {
      remote: async (...args) => {
        calls.push(args)
        return { phase: 'stopped' }
      },
    },
  }
  assert.deepEqual(await remoteSettingsRequest('status', {}, { parent }), { phase: 'stopped' })
  assert.deepEqual(calls, [['status', {}]])
})
