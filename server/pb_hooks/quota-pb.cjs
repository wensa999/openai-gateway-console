const { exhaustedQuota } = require(__hooks + '/quota.cjs')

function check(app, origin, key, status, raw) {
  if (origin.get('auto_remove_exhausted') !== true) return null
  if (!exhaustedQuota(status, raw)) return null
  let removed = false
  try {
    app.runInTransaction(function (tx) {
      const current = tx.findRecordById('gw_origins', origin.id)
      const record = tx.findRecordById('gw_keys', key.id)
      if (current.get('auto_remove_exhausted') !== true || !current.get('enabled') ||
          current.get('base_url') !== origin.get('base_url') || !record.get('enabled') ||
          record.get('origin') !== origin.id || record.get('key') !== key.get('key')) return
      tx.delete(record)
      removed = true
    })
  } catch (_) {
    return { removed: false, message: '额度用尽，自动移除失败' }
  }
  return { removed, message: removed ? '额度用尽，已自动移除密钥' : '额度用尽，密钥或配置已变更' }
}
module.exports = { check }
