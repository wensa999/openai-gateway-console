// Node 22.18+ / 24 原生 TS type stripping；无网络、无数据库访问。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GARDEN_NOTES, GARDEN_SCENES, parseGardenPreferences, localWatch } from './src/lib/inkGarden.ts'

test('无偏好时桌面展开、手机收起；动景与灯火默认开启', () => {
  assert.deepEqual(parseGardenPreferences(null, true), { open: true, motion: true, lit: true, scene: 'clear' })
  assert.deepEqual(parseGardenPreferences(null, false), { open: false, motion: true, lit: true, scene: 'clear' })
})
test('坏 JSON、数组、非对象都可恢复默认', () => {
  for (const raw of ['{bad', 'null', 'true', '3', '"雪"', '[]', '[1,2]']) {
    assert.deepEqual(parseGardenPreferences(raw, false), parseGardenPreferences(null, false))
  }
})
test('仅接受明确布尔值，未知景致回退晴山', () => {
  const raw = JSON.stringify({ open: 'true', lit: 1, motion: 'false', scene: 'external-url' })
  assert.deepEqual(parseGardenPreferences(raw, false), { open: false, motion: true, lit: true, scene: 'clear' })
})
test('保存与恢复每种景致，忽略不相关字段', () => {
  for (const { id } of GARDEN_SCENES) {
    const saved = { open: true, lit: false, motion: false, scene: id }
    assert.deepEqual(parseGardenPreferences(JSON.stringify({ ...saved, key: 'not-an-api-setting' }), false), saved)
  }
})
test('24 小时正确归属十二时辰，子时跨日', () => {
  const names = ['子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时']
  for (let hour = 0; hour < 24; hour++) {
    for (const minute of [0, 59]) {
      const info = localWatch(new Date(2026, 0, 1, hour, minute))
      assert.equal(info.name, names[Math.floor(((hour + 1) % 24) / 2)], `${hour}:${minute}`)
      assert.ok(info.alias && info.range)
    }
  }
  assert.equal(localWatch(new Date(2026, 0, 1, 23, 59)).name, '子时')
  assert.equal(localWatch(new Date(2026, 0, 2, 0, 0)).name, '子时')
})
test('无效日期不给出错误时辰', () => {
  assert.equal(localWatch(new Date('invalid')).name, '—')
})
test('诗笺和景致列表完整、无重复', () => {
  assert.equal(GARDEN_NOTES.length, 6)
  assert.equal(new Set(GARDEN_NOTES.map(n => n.join(''))).size, GARDEN_NOTES.length)
  assert.ok(GARDEN_NOTES.every(n => n.length === 2 && n.every(line => typeof line === 'string' && line.length > 0)))
  assert.deepEqual(GARDEN_SCENES.map(s => s.id), ['clear', 'rain', 'snow'])
})
