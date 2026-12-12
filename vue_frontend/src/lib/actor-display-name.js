/** 依設定挑女優顯示名。缺中文名時仍顯示日文名，缺日文名時改顯示中文名。 */

export function displayActorName(actor, language) {
  const japanese = String(actor?.name || '').trim()
  const chinese = String(actor?.profile?.name_zh || actor?.name_zh || '').trim()
  if (language === 'zh') return chinese || japanese
  return japanese || chinese
}
