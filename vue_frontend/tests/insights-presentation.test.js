import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarWeeks, durationLabel, recommendationReason } from '../src/lib/insights-presentation.js'
test('calendar aligns Monday and includes leap day without inventing activity', () => {
 const cells = calendarWeeks('2024-02-28','2024-03-03',{'2024-02-29':120}).flat()
 assert.equal(cells[0].date,'2024-02-26')
 assert.equal(cells.filter(cell=>cell.valid).length,5)
 assert.equal(cells.find(cell=>cell.date==='2024-02-29').seconds,120)
 assert.equal(cells.find(cell=>cell.date==='2024-03-01').seconds,0)
})
test('calendar rejects reversed ranges and caps a long range',()=>{
 assert.deepEqual(calendarWeeks('2025-02-01','2025-01-01'),[])
 assert.ok(calendarWeeks('2020-01-01','2025-12-31').flat().filter(cell=>cell.valid).length<=366)
})
test('duration adapts units and recommendation reasons use recorded facts',()=>{
 assert.equal(durationLabel(30),'30 秒')
 assert.equal(durationLabel(120),'2.0 分鐘')
 assert.equal(durationLabel(3600),'1.0 小時')
 assert.match(recommendationReason({favorite:true}),/收藏/)
 assert.match(recommendationReason({replay_seconds:10}),/回味/)
})
