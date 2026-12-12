/** Bookmarklet: extract metadata on external pages and open NASSAV /add with query prefill. */

export const BOOKMARKLET_FROM = 'bookmarklet'

/** @see django_backend/nassav normalization — common AVID token shapes */
export const AVID_TOKEN_RE =
  /\b([A-Z]{2,10}-\d{2,7}(?:-C(?:E)?)?(?:-UNCENSORED-LEAK)?|FC2-PPV-\d{5,7})\b/i

const MAX_PAGE_URL_LEN = 2048
const MAX_TITLE_LEN = 280
const MAX_AVID_LEN = 64

const KNOWN_SOURCES = new Set(['missav', 'jable', 'any'])

export const ACTOR_PROFILE_IMPORT_FLAG = 'profile_import'

export const ACTOR_PROFILE_IMPORT_QUERY_KEYS = [
  ACTOR_PROFILE_IMPORT_FLAG,
  'name',
  'name_zh',
  'name_en',
  'birthday',
  'height_cm',
  'bust_cm',
  'waist_cm',
  'hip_cm',
  'cup_size',
]

const MEASUREMENT_LIMITS = {
  height_cm: [100, 250],
  bust_cm: [40, 200],
  waist_cm: [40, 200],
  hip_cm: [40, 200],
}

/**
 * @param {string} segment
 * @returns {string | null}
 */
export function normalizePathSegmentForAvid(segment) {
  if (!segment) return null
  let value = decodeURIComponent(String(segment))
  value = value.replace(/\.html$/i, '')
  value = value.replace(/-chinese-subtitle$/i, '')
  value = value.replace(/-uncensored-leak$/i, '')
  value = value.replace(/-ce$/i, '')
  const match = value.match(AVID_TOKEN_RE)
  if (match) return match[1].toUpperCase()
  if (/^[a-z0-9]+-\d+[a-z0-9-]*$/i.test(value)) {
    const inner = value.toUpperCase().match(AVID_TOKEN_RE)
    if (inner) return inner[1].toUpperCase()
  }
  return null
}

/**
 * @param {string} pathname
 * @returns {string | null}
 */
export function extractAvidFromPathname(pathname) {
  const parts = String(pathname || '')
    .split('/')
    .filter(Boolean)
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const avid = normalizePathSegmentForAvid(parts[index])
    if (avid) return avid
  }
  return null
}

/**
 * @param {string} text
 * @returns {string | null}
 */
export function extractAvidFromText(text) {
  const match = String(text || '').match(AVID_TOKEN_RE)
  return match ? match[1].toUpperCase() : null
}

/**
 * @param {string} hostname
 * @returns {string}
 */
export function guessSourceFromHostname(hostname) {
  const host = String(hostname || '').toLowerCase()
  if (host.includes('missav')) return 'missav'
  if (host.includes('jable')) return 'jable'
  return 'any'
}

/**
 * Browser-only: read current tab context.
 * @param {Location} location
 * @param {Document} document
 */
export function collectPageImportContext(location, document) {
  const pathname = location?.pathname || ''
  let avid = extractAvidFromPathname(pathname)
  const ogTitle =
    document?.querySelector?.('meta[property="og:title"]')?.getAttribute?.('content') || ''
  const pageTitle = ogTitle || document?.title || ''
  if (!avid) avid = extractAvidFromText(pageTitle)

  const canonical =
    document?.querySelector?.('link[rel="canonical"]')?.getAttribute?.('href') || ''
  let pageUrl = String(location?.href || '').trim()
  if (canonical) {
    try {
      pageUrl = new URL(canonical, pageUrl).href
    } catch {
      /* keep location.href */
    }
  }

  const source = guessSourceFromHostname(location?.hostname)
  let title = pageTitle.trim()
  if (title.length > MAX_TITLE_LEN) title = title.slice(0, MAX_TITLE_LEN)

  return {
    avid,
    pageUrl: pageUrl.slice(0, MAX_PAGE_URL_LEN),
    title,
    source,
  }
}

/**
 * @param {string | URL} appOrigin
 * @param {ReturnType<typeof collectPageImportContext>} context
 */
export function buildAddPageImportUrl(appOrigin, context) {
  if (!context?.avid) {
    throw new Error('AVID is required')
  }
  const origin = String(appOrigin || '').replace(/\/$/, '')
  const url = new URL(`${origin}/add`)
  url.searchParams.set('from', BOOKMARKLET_FROM)
  url.searchParams.set('avid', context.avid.slice(0, MAX_AVID_LEN))
  if (context.pageUrl) url.searchParams.set('page_url', context.pageUrl)
  if (context.title) url.searchParams.set('title', context.title)
  if (context.source && context.source !== 'any') {
    url.searchParams.set('source', context.source)
  }
  return url.toString()
}

/**
 * @param {Record<string, string | string[] | undefined> | URLSearchParams} rawQuery
 * @returns {null | { avid: string, pageUrl: string, title: string, source: string }}
 */
export function parseBookmarkletImportQuery(rawQuery) {
  const params =
    rawQuery instanceof URLSearchParams
      ? rawQuery
      : new URLSearchParams(
          Object.entries(rawQuery || {}).flatMap(([key, value]) => {
            if (value == null || value === '') return []
            return [[key, Array.isArray(value) ? value[0] : String(value)]]
          })
        )

  if (params.get('from') !== BOOKMARKLET_FROM) return null

  const avidRaw = params.get('avid') || ''
  const avid = extractAvidFromText(avidRaw) || normalizePathSegmentForAvid(avidRaw)
  if (!avid) return null

  let pageUrl = String(params.get('page_url') || '').trim()
  if (pageUrl) {
    try {
      const parsed = new URL(pageUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') pageUrl = ''
      else pageUrl = parsed.href.slice(0, MAX_PAGE_URL_LEN)
    } catch {
      pageUrl = ''
    }
  }

  let title = String(params.get('title') || '').trim()
  if (title.length > MAX_TITLE_LEN) title = title.slice(0, MAX_TITLE_LEN)

  let source = String(params.get('source') || 'any').trim().toLowerCase()
  if (!KNOWN_SOURCES.has(source)) source = 'any'

  return { avid, pageUrl, title, source }
}

/**
 * @param {string} hostname
 * @param {string} pathname
 */
export function isJavrateActorDetail(hostname, pathname) {
  const host = String(hostname || '').toLowerCase()
  return host.includes('javrate') && String(pathname || '').includes('/actor/detail/')
}

/**
 * @param {ParentNode | { querySelectorAll?: Function, querySelector?: Function }} documentNode
 * @param {string} label
 */
function labeledFieldText(documentNode, label) {
  const headings = documentNode?.querySelectorAll?.('h3') || []
  for (const heading of headings) {
    const text = String(heading?.textContent || '').replace(/\s+/g, '')
    if (!text.startsWith(label)) continue
    const row = heading.closest?.('.row')
    return String(row?.querySelector?.('h4')?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
  }
  return ''
}

/**
 * @param {string} value
 */
function firstNumber(value) {
  const matched = String(value ?? '').match(/\d+/)
  return matched ? matched[0] : ''
}

/**
 * @param {string} text
 * @param {string} mark
 */
function measurementNumber(text, mark) {
  const matched = String(text || '').match(new RegExp(`${mark}\\s*(\\d+)`))
  return matched ? matched[1] : ''
}

/**
 * Read a JavRate actress detail page. Returns null on any other page.
 * @param {Location | { hostname?: string, pathname?: string }} location
 * @param {Document | { querySelectorAll?: Function, querySelector?: Function }} documentNode
 */
export function collectJavrateActorImport(location, documentNode) {
  if (!isJavrateActorDetail(location?.hostname, location?.pathname)) return null

  let person = null
  const scripts = documentNode?.querySelectorAll?.('script[type="application/ld+json"]') || []
  for (const node of scripts) {
    try {
      const data = JSON.parse(node.textContent || '')
      if (data && data['@type'] === 'Person') {
        person = data
        break
      }
    } catch {
      /* ignore malformed blocks */
    }
  }
  const name = String(person?.name || '').trim()
  if (!name) return null

  const props = {}
  for (const item of person.additionalProperty || []) {
    if (item?.name) props[item.name] = String(item.value ?? '').trim()
  }
  const aliases = Array.isArray(person.alternateName) ? person.alternateName : []
  const nameEn = aliases.find((alias) => /^[A-Za-z]/.test(String(alias || ''))) || ''
  const measurements = labeledFieldText(documentNode, '三圍')

  return {
    name: name.slice(0, 200),
    name_en: String(nameEn).trim().slice(0, 80),
    birthday: /^\d{4}-\d{2}-\d{2}$/.test(person.birthDate || '') ? person.birthDate : '',
    height_cm: firstNumber(props['身長'] || labeledFieldText(documentNode, '身長') || person.height),
    bust_cm: measurementNumber(measurements, '胸') || firstNumber(props['胸圍']),
    waist_cm: measurementNumber(measurements, '腰') || firstNumber(props['腰圍']),
    hip_cm: measurementNumber(measurements, '臀') || firstNumber(props['臀圍']),
    cup_size: String(props['罩杯'] || labeledFieldText(documentNode, '罩杯') || '')
      .replace(/\s+/g, '')
      .toUpperCase(),
  }
}

/**
 * @param {string | URL} appOrigin
 * @param {ReturnType<typeof collectJavrateActorImport>} actor
 */
export function buildActorProfileImportUrl(appOrigin, actor) {
  if (!actor?.name) throw new Error('actor name is required')
  const origin = String(appOrigin || '').replace(/\/$/, '')
  const url = new URL(`${origin}/resources/actors`)
  const query = actorProfileImportQuery(actor)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, value)
  }
  return url.toString()
}

/**
 * @param {NonNullable<ReturnType<typeof collectJavrateActorImport>> | ReturnType<typeof parseActorProfileImportQuery>} actor
 */
export function actorProfileImportQuery(actor) {
  const query = {
    [ACTOR_PROFILE_IMPORT_FLAG]: '1',
    name: String(actor?.name || '').trim(),
  }
  if (!query.name) throw new Error('actor name is required')
  const nameZh = String(actor?.name_zh || '').trim()
  if (nameZh) query.name_zh = nameZh.slice(0, 80)
  const nameEn = String(actor?.name_en || '').trim()
  if (nameEn) query.name_en = nameEn.slice(0, 80)
  if (/^\d{4}-\d{2}-\d{2}$/.test(actor?.birthday || '')) query.birthday = actor.birthday
  if (/^[A-Z]{1,4}$/.test(String(actor?.cup_size || ''))) query.cup_size = actor.cup_size
  for (const [field, [minimum, maximum]] of Object.entries(MEASUREMENT_LIMITS)) {
    const raw = actor?.[field]
    if (raw == null || raw === '') continue
    if (!/^\d+$/.test(String(raw))) continue
    const value = Number(raw)
    if (value < minimum || value > maximum) continue
    query[field] = String(value)
  }
  return query
}

/**
 * @param {Record<string, string | string[] | undefined> | URLSearchParams} rawQuery
 */
export function parseActorProfileImportQuery(rawQuery) {
  const params =
    rawQuery instanceof URLSearchParams
      ? rawQuery
      : new URLSearchParams(
          Object.entries(rawQuery || {}).flatMap(([key, value]) => {
            if (value == null || value === '') return []
            return [[key, Array.isArray(value) ? value[0] : String(value)]]
          })
        )
  if (params.get(ACTOR_PROFILE_IMPORT_FLAG) !== '1') return null
  const name = String(params.get('name') || '').trim()
  if (!name) return null

  const query = actorProfileImportQuery({
    name,
    name_zh: params.get('name_zh') || '',
    name_en: params.get('name_en') || '',
    birthday: params.get('birthday') || '',
    height_cm: params.get('height_cm'),
    bust_cm: params.get('bust_cm'),
    waist_cm: params.get('waist_cm'),
    hip_cm: params.get('hip_cm'),
    cup_size: String(params.get('cup_size') || '').toUpperCase(),
  })
  return {
    name: query.name,
    name_zh: query.name_zh || '',
    name_en: query.name_en || '',
    birthday: query.birthday || '',
    height_cm: query.height_cm != null ? Number(query.height_cm) : null,
    bust_cm: query.bust_cm != null ? Number(query.bust_cm) : null,
    waist_cm: query.waist_cm != null ? Number(query.waist_cm) : null,
    hip_cm: query.hip_cm != null ? Number(query.hip_cm) : null,
    cup_size: query.cup_size || '',
  }
}

/**
 * Inline script executed in the bookmark bar (no module loader).
 * Actress extraction stays aligned with collectJavrateActorImport.
 * @param {string} appOrigin
 */
export function buildBookmarkletHref(appOrigin) {
  const origin = JSON.stringify(String(appOrigin || '').replace(/\/$/, ''))
  const body = `
var O=${origin};
var loc=window.location;
var doc=document;
function num(v){var m=String(v==null?'':v).match(/\\d+/);return m?m[0]:'';}
function fieldText(label){
  var nodes=doc.querySelectorAll('h3');
  for(var i=0;i<nodes.length;i++){
    if(String(nodes[i].textContent||'').replace(/\\s+/g,'').indexOf(label)===0){
      var row=nodes[i].closest&&nodes[i].closest('.row');
      var value=row&&row.querySelector('h4');
      return value?String(value.textContent||'').replace(/\\s+/g,' ').trim():'';
    }
  }
  return '';
}
function measure(text,mark){
  var re=mark==='\\u80f8'?/\\u80f8\\s*(\\d+)/:mark==='\\u8170'?/\\u8170\\s*(\\d+)/:/\\u81c0\\s*(\\d+)/;
  var hit=String(text||'').match(re);
  return hit?hit[1]:'';
}
function javrateActor(){
  var host=(loc.hostname||'').toLowerCase();
  if(host.indexOf('javrate')<0||String(loc.pathname||'').indexOf('/actor/detail/')<0)return null;
  var person=null;
  var scripts=doc.querySelectorAll('script[type="application/ld+json"]');
  for(var i=0;i<scripts.length;i++){
    try{
      var data=JSON.parse(scripts[i].textContent||'');
      if(data&&data['@type']==='Person'){person=data;break;}
    }catch(e){}
  }
  if(!person||!String(person.name||'').trim())return null;
  var props={};
  var extra=person.additionalProperty||[];
  for(var j=0;j<extra.length;j++){
    if(extra[j]&&extra[j].name)props[extra[j].name]=String(extra[j].value==null?'':extra[j].value).trim();
  }
  var aliases=person.alternateName||[];
  var nameEn='';
  for(var k=0;k<aliases.length;k++){
    if(/^[A-Za-z]/.test(String(aliases[k]||''))){nameEn=String(aliases[k]).trim();break;}
  }
  var measurements=fieldText('\\u4e09\\u570d');
  var cup=String(props['\\u7f69\\u676f']||fieldText('\\u7f69\\u676f')||'').replace(/\\s+/g,'').toUpperCase();
  return {
    name:String(person.name).trim(),
    name_en:nameEn,
    birthday:/^\\d{4}-\\d{2}-\\d{2}$/.test(person.birthDate||'')?person.birthDate:'',
    height_cm:num(props['\\u8eab\\u9577']||fieldText('\\u8eab\\u9577')||person.height),
    bust_cm:measure(measurements,'\\u80f8')||num(props['\\u80f8\\u570d']),
    waist_cm:measure(measurements,'\\u8170')||num(props['\\u8170\\u570d']),
    hip_cm:measure(measurements,'\\u81c0')||num(props['\\u81c0\\u570d']),
    cup_size:cup
  };
}
var actor=javrateActor();
var onActor=(loc.hostname||'').toLowerCase().indexOf('javrate')>=0&&String(loc.pathname||'').indexOf('/actor/detail/')>=0;
if(onActor&&!actor){alert('\\u7121\\u6cd5\\u5f9e\\u6b64\\u9801\\u9762\\u8b80\\u53d6\\u5973\\u512a\\u8cc7\\u6599');return;}
if(actor){
  var au=new URL(O+'/resources/actors');
  au.searchParams.set('profile_import','1');
  au.searchParams.set('name',actor.name);
  if(actor.name_en)au.searchParams.set('name_en',actor.name_en);
  if(actor.birthday)au.searchParams.set('birthday',actor.birthday);
  if(actor.height_cm)au.searchParams.set('height_cm',actor.height_cm);
  if(actor.bust_cm)au.searchParams.set('bust_cm',actor.bust_cm);
  if(actor.waist_cm)au.searchParams.set('waist_cm',actor.waist_cm);
  if(actor.hip_cm)au.searchParams.set('hip_cm',actor.hip_cm);
  if(actor.cup_size)au.searchParams.set('cup_size',actor.cup_size);
  loc.href=au.toString();
  return;
}
var path=loc.pathname||'';
var re=${AVID_TOKEN_RE.toString()};
function normSeg(seg){
  if(!seg)return null;
  var v=decodeURIComponent(String(seg)).replace(/\\.html$/i,'');
  v=v.replace(/-chinese-subtitle$/i,'').replace(/-uncensored-leak$/i,'');
  var m=v.match(re);if(m)return m[1].toUpperCase();
  if(/^[a-z0-9]+-\\d+[a-z0-9-]*$/i.test(v)){var u=v.toUpperCase().match(re);if(u)return u[1].toUpperCase();}
  return null;
}
var parts=path.split('/').filter(Boolean);
var avid=null;
for(var i=parts.length-1;i>=0&&!avid;i--) avid=normSeg(parts[i]);
var og=doc.querySelector('meta[property="og:title"]');
var title=(og&&og.content)||doc.title||'';
if(!avid){var tm=title.match(re);if(tm)avid=tm[1].toUpperCase();}
if(!avid){alert('\\u7121\\u6cd5\\u5f9e\\u6b64\\u9801\\u9762\\u8fa8\\u8b58 AVID');return;}
var host=(loc.hostname||'').toLowerCase();
var src='any';
if(host.indexOf('missav')>=0)src='missav';
else if(host.indexOf('jable')>=0)src='jable';
if(title.length>280)title=title.slice(0,280);
var u=new URL(O+'/add');
u.searchParams.set('from','bookmarklet');
u.searchParams.set('avid',avid);
u.searchParams.set('page_url',loc.href);
if(title)u.searchParams.set('title',title);
if(src!=='any')u.searchParams.set('source',src);
loc.href=u.toString();
`.replace(/\n/g, '')
  return `javascript:${encodeURIComponent(`(function(){${body}})();`)}`
}
