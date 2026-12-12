import { mergePhotos } from './paging.js'
import { photoApi } from './api.js'
import { masonry, visibleTiles } from './layout.js'
import './style.css'

// Share the running application's Vue and public UI components.
export function createPhotoLibrary(host) {
  const {
    h: createVNode,
    ref,
    computed,
    watch,
    onMounted,
    onBeforeUnmount,
    nextTick,
    useRoute,
    useRouter,
    SearchBar,
    CustomSelect,
    ConfirmDialog,
  } = host
  function h(type, props, children) {
    if (
      arguments.length === 2 &&
      (typeof props !== 'object' || Array.isArray(props) || props?.__v_isVNode)
    )
      return createVNode(type, null, props?.__v_isVNode ? [props] : props)
    return createVNode(type, props, children?.__v_isVNode ? [children] : children)
  }
  const savedViews = new Map()
  return {
    name: 'PhotoLibrary',
    setup() {
      const route = useRoute(),
        router = useRouter()
      let viewPath = route.path
      const saved = savedViews.get(route.path)
      let shuffleSeed = crypto.randomUUID()
      const items = ref([]),
        tags = ref([]),
        albums = ref([]),
        total = ref(0)
      const query = ref(String(route.query.search || '')),
        tag = ref(''),
        album = ref('')
      const sort = ref('random'),
        density = ref('normal'),
        page = ref(1),
        pageSize = ref(48)
      const busy = ref(false),
        uploading = ref(false),
        scanning = ref(false),
        error = ref(''),
        notice = ref('')
      const selection = ref([]),
        selecting = ref(false),
        batchAlbum = ref('')
      const selected = ref(null),
        draftTitle = ref(''),
        draftTags = ref(''),
        draftAlbums = ref('')
      const deleteSource = ref(false)
      const deleting = ref(false),
        saving = ref(false),
        dialog = ref(null),
        input = ref(null),
        wall = ref(null)
      const width = ref(1000),
        viewportTop = ref(0),
        viewportHeight = ref(900)
      const sentinel = ref(null),
        scrolled = ref(false)
      let intersection = null,
        pump = null
      const more = ref(true)
      const zoom = ref(1),
        pan = ref({ x: 0, y: 0 })
      const layout = computed(() => masonry(items.value, width.value, density.value))
      const tiles = computed(() =>
        visibleTiles(layout.value.tiles, viewportTop.value, viewportHeight.value)
      )
      const section = computed(() => route.path.split('/')[2] || 'all')
      let request = null,
        generation = 0,
        debounce = null,
        observer = null,
        poll = null,
        disposed = false
      let pointerStart = null,
        longPress = null,
        suppressClick = false,
        focusBefore = null
      const pointers = new Map()
      let pinchDistance = 0,
        pinchZoom = 1

      async function load(append = false) {
        if (append && (busy.value || !more.value || error.value)) return
        const nextPage = append ? page.value + 1 : 1
        if (!append) {
          more.value = true
          items.value = []
          page.value = 1
        }
        request?.abort()
        const current = ++generation
        request = new AbortController()
        busy.value = true
        error.value = ''
        try {
          const result = await photoApi.list(
            {
              page: nextPage,
              page_size: pageSize.value,
              search: query.value,
              tag: tag.value,
              album: album.value,
              sort: sort.value,
              seed: shuffleSeed,
              favorite: section.value === 'favorites' ? 'true' : '',
              recent: section.value === 'recent' ? 'true' : '',
            },
            request.signal
          )
          if (current !== generation || disposed) return
          items.value = mergePhotos(append ? items.value : [], result.data.items)
          page.value = nextPage
          more.value =
            result.data.items.length > 0 && nextPage * pageSize.value < result.pagination.total
          tags.value = result.data.tags
          albums.value = result.data.albums
          total.value = result.pagination.total
          if (!append) selection.value = []
          await nextTick()
          measure()
        } catch (failure) {
          if (failure.name !== 'AbortError' && current === generation) error.value = failure.message
        } finally {
          if (current === generation) {
            busy.value = false
            clearTimeout(pump)
            if (!disposed && !error.value && more.value) pump = setTimeout(checkSentinel, 0)
          }
        }
      }
      function refresh() {
        page.value = 1
        load()
      }
      function checkSentinel() {
        if (!disposed && sentinel.value?.getBoundingClientRect().top < window.innerHeight + 800)
          load(true)
      }
      function measure() {
        if (!wall.value) return
        const rect = wall.value.getBoundingClientRect()
        width.value = Math.max(1, rect.width)
        viewportTop.value = -rect.top
        // Route-enter transforms can move the wall before the user has scrolled.
        // Only the document scroll position determines the sticky glass state.
        scrolled.value = window.scrollY > 1
        viewportHeight.value = window.innerHeight
        checkSentinel()
      }
      function search(value) {
        query.value = value
        request?.abort()
        generation++
        busy.value = false
        more.value = false
        clearTimeout(debounce)
        debounce = setTimeout(refresh, 300)
      }
      async function upload(event) {
        const files = Array.from(event.target.files || [])
        if (!files.length || uploading.value) return
        uploading.value = true
        notice.value = ''
        error.value = ''
        let done = 0
        const failures = []
        for (const file of files) {
          if (disposed) break
          try {
            await photoApi.upload(file)
            done++
          } catch (failure) {
            failures.push(`${file.name}：${failure.message}`)
          }
          notice.value = `已處理 ${done + failures.length} / ${files.length} 張`
        }
        uploading.value = false
        event.target.value = ''
        await load()
        notice.value = `已匯入 ${done} 張（相同內容會自動去重）`
        if (failures.length) error.value = failures.join('；')
      }
      async function scan(silent = false) {
        if (scanning.value || uploading.value || disposed) return
        scanning.value = true
        try {
          const result = { imported: 0, duplicates: 0, failed: 0, more: true, directories: [] }
          let batches = 0
          while (result.more && !disposed && batches++ < 100) {
            const batch = (await photoApi.scan()).data
            for (const field of ['imported', 'duplicates', 'failed']) result[field] += batch[field]
            result.more = batch.more
            result.directories = batch.directories
            if (!silent)
              notice.value = `掃描中：已匯入 ${result.imported} 張、略過 ${result.duplicates} 張重複、${result.failed} 張無法讀取`
            // Stop on repeated IO failures rather than endlessly retrying the same batch.
            if (batch.more && !batch.imported && !batch.duplicates && batch.failed) break
          }
          if (disposed) return
          if (!silent)
            notice.value = `已匯入 ${result.imported} 張、略過 ${result.duplicates} 張重複、${result.failed} 張無法讀取。${result.more ? '尚有照片，下次掃描會接續。' : ''} 來源：${result.directories.join('、')}`
          if (result.imported) await load()
        } catch (failure) {
          if (!silent) error.value = failure.message
        } finally {
          scanning.value = false
        }
      }
      function toggleSelection(item) {
        const ids = new Set(selection.value)
        ids.has(item.id) ? ids.delete(item.id) : ids.add(item.id)
        selection.value = [...ids]
      }
      async function open(item) {
        if (suppressClick) {
          suppressClick = false
          return
        }
        if (selecting.value) {
          toggleSelection(item)
          return
        }
        focusBefore = document.activeElement
        selected.value = item
        draftTitle.value = item.title
        draftTags.value = item.tags.join(', ')
        draftAlbums.value = item.albums.join(', ')
        zoom.value = 1
        pan.value = { x: 0, y: 0 }
        pointers.clear()
        await nextTick()
        if (!dialog.value.open) dialog.value.showModal()
        photoApi.viewed(item.id).catch(() => {})
      }
      function close() {
        if (document.fullscreenElement === dialog.value) document.exitFullscreen?.().catch(() => {})
        dialog.value?.close()
        selected.value = null
        focusBefore?.focus?.({ preventScroll: true })
      }
      function move(delta) {
        const index = items.value.findIndex((item) => item.id === selected.value?.id)
        const item = items.value[index + delta]
        if (item) open(item)
      }
      function key(event) {
        if (!selected.value || /INPUT|TEXTAREA/.test(event.target.tagName)) return
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          move(-1)
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          move(1)
        }
      }
      async function update(item, values) {
        savedViews.clear()
        const result = await photoApi.update(item.id, values)
        Object.assign(item, result.data)
      }
      async function favorite(item) {
        try {
          await update(item, { is_favorite: !item.is_favorite })
        } catch (failure) {
          error.value = failure.message
        }
      }
      const split = (text) => [
        ...new Set(
          text
            .split(/[,，]/)
            .map((value) => value.trim())
            .filter(Boolean)
        ),
      ]
      async function save() {
        if (saving.value) return
        saving.value = true
        try {
          await update(selected.value, {
            title: draftTitle.value,
            tags: split(draftTags.value),
            albums: split(draftAlbums.value),
          })
          tags.value = [...new Set([...tags.value, ...selected.value.tags])].sort()
          albums.value = [...new Set([...albums.value, ...selected.value.albums])].sort()
          notice.value = '照片資料已儲存'
        } catch (failure) {
          error.value = failure.message
        } finally {
          saving.value = false
        }
      }
      async function batch(values) {
        if (saving.value) return
        saving.value = true
        try {
          for (const item of items.value.filter((item) => selection.value.includes(item.id))) {
            await update(item, typeof values === 'function' ? values(item) : values)
          }
          await load()
          notice.value = '批次更新完成'
        } catch (failure) {
          error.value = failure.message
        } finally {
          saving.value = false
        }
      }
      async function remove() {
        const ids = selecting.value
          ? [...selection.value]
          : selected.value
            ? [selected.value.id]
            : []
        saving.value = true
        try {
          for (const id of ids) await photoApi.remove(id, deleteSource.value)
          close()
          await load()
          notice.value = deleteSource.value
            ? `已完全刪除 ${ids.length} 張照片及記錄的來源原檔`
            : `已刪除 ${ids.length} 張照片庫副本，來源原檔保留`
        } catch (failure) {
          error.value = failure.message
          if (selected.value) dialog.value.showModal()
        } finally {
          saving.value = false
          deleting.value = false
        }
      }
      function askDelete(source = false) {
        deleteSource.value = source === true
        dialog.value?.close()
        deleting.value = true
      }
      function cancelDelete() {
        deleting.value = false
        if (selected.value) dialog.value.showModal()
      }
      function pointerDown(event) {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
        event.currentTarget.setPointerCapture(event.pointerId)
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()]
          pinchDistance = Math.hypot(a.x - b.x, a.y - b.y)
          pinchZoom = zoom.value
        }
        pointerStart = { x: event.clientX, y: event.clientY, pan: { ...pan.value } }
      }
      function pointerMove(event) {
        if (!pointers.has(event.pointerId)) return
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (pointers.size === 2) {
          const [a, b] = [...pointers.values()]
          zoom.value = Math.max(
            1,
            Math.min(5, (pinchZoom * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, pinchDistance))
          )
        } else if (pointerStart && zoom.value > 1) {
          pan.value = {
            x: pointerStart.pan.x + event.clientX - pointerStart.x,
            y: pointerStart.pan.y + event.clientY - pointerStart.y,
          }
        }
      }
      function pointerUp(event) {
        if (
          pointers.size === 1 &&
          pointerStart &&
          zoom.value === 1 &&
          Math.abs(event.clientX - pointerStart.x) > 70
        )
          move(event.clientX < pointerStart.x ? 1 : -1)
        pointers.delete(event.pointerId)
        pointerStart = null
      }
      watch(
        () => route.path,
        () => {
          if (!route.path.startsWith('/photos')) return
          viewPath = route.path
          shuffleSeed = crypto.randomUUID()
          sort.value = 'random'
          close()
          refresh()
        }
      )
      function clearPrivateCache(event) {
        if (event.detail?.config?.url === '/auth/logout') {
          savedViews.clear()
          disposed = true
        }
      }
      onMounted(async () => {
        window.addEventListener('nassav:insights:api', clearPrivateCache)
        if (saved) density.value = saved.density
        load()
        if (disposed) return
        intersection = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) checkSentinel()
          },
          { rootMargin: '800px' }
        )
        intersection.observe(sentinel.value)
        observer = new ResizeObserver(measure)
        observer.observe(wall.value)
        window.addEventListener('scroll', measure, true)
        window.addEventListener('resize', measure)
        poll = setInterval(() => {
          if (!document.hidden && !selected.value) scan(true)
        }, 60000)
      })
      onBeforeUnmount(() => {
        if (!disposed)
          savedViews.set(viewPath, {
            items: items.value,
            tags: tags.value,
            albums: albums.value,
            total: total.value,
            page: page.value,
            more: more.value,
            query: query.value,
            tag: tag.value,
            album: album.value,
            sort: sort.value,
            density: density.value,
            scroll: window.scrollY,
            seed: shuffleSeed,
          })
        disposed = true
        intersection?.disconnect()
        clearTimeout(pump)
        window.removeEventListener('nassav:insights:api', clearPrivateCache)
        generation++
        request?.abort()
        clearTimeout(debounce)
        clearTimeout(longPress)
        clearInterval(poll)
        observer?.disconnect()
        dialog.value?.close()
        window.removeEventListener('scroll', measure, true)
        window.removeEventListener('resize', measure)
      })
      const button = (text, action, options = {}) =>
        h('button', { type: 'button', class: 'photo-button', onClick: action, ...options }, text)
      const icon = (name) =>
        h(
          'svg',
          {
            class: 'w-5 h-5',
            width: 20,
            height: 20,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': 1.8,
            'aria-hidden': true,
          },
          [
            h('path', {
              d: {
                plus: 'M12 5v14M5 12h14',
                filter: 'M4 6h16M7 12h10M10 18h4',
                sort: 'M8 4v16m-4-4 4 4 4-4M15 6h6M15 12h4',
                layout: 'M3 3h7v18H3zM14 3h7v8h-7zM14 15h7v6h-7z',
                more: 'M5 11v2M12 11v2M19 11v2',
                close: 'M6 6l12 12M6 18L18 6',
                heart:
                  'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
                left: 'm15 5-7 7 7 7',
                right: 'm9 5 7 7-7 7',
                upload: 'M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5',
              }[name],
            }),
          ]
        )
      const select = (model, options, change, label) =>
        h(CustomSelect, {
          modelValue: model.value,
          options,
          'aria-label': label,
          'onUpdate:modelValue': (value) => {
            model.value = value
            change?.()
          },
        })
      const field = (label, model) =>
        h('label', { class: 'photo-field' }, [
          h('span', label),
          h('input', {
            value: model.value,
            maxlength: label === '標題' ? 255 : 1500,
            onInput: (event) => (model.value = event.target.value),
          }),
        ])
      return () =>
        h('section', { class: 'photo-library', 'aria-label': '照片庫' }, [
          h('header', { class: ['photo-toolbar', { 'is-scrolled': scrolled.value }] }, [
            h('div', { class: 'photo-search-row' }, [
              h(SearchBar, {
                searchOnly: true,
                placeholder: '搜尋照片標題或檔名',
                searchQuery: query.value,
                'onUpdate:searchQuery': search,
              }),
              h('details', { class: 'photo-popover' }, [
                h('summary', { 'aria-label': '新增照片', title: '新增照片' }, icon('plus')),
                h('div', { class: 'photo-popover-body' }, [
                  button(scanning.value ? '掃描中…' : '掃描下載資料夾', () => scan(), {
                    disabled: scanning.value,
                  }),
                  button(uploading.value ? '匯入中…' : '匯入照片', () => input.value.click(), {
                    disabled: uploading.value,
                  }),
                ]),
              ]),
              h('input', {
                ref: input,
                type: 'file',
                accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif',
                multiple: true,
                hidden: true,
                onChange: upload,
              }),
            ]),
            h('div', { class: 'photo-browse-row' }, [
              h('nav', { class: 'photo-categories', 'aria-label': '照片標籤' }, [
                button(
                  h('span', '全部'),
                  () => {
                    tag.value = ''
                    refresh()
                  },
                  { 'aria-pressed': !tag.value }
                ),
                ...tags.value.map((value) =>
                  button(
                    h('span', value),
                    () => {
                      tag.value = value
                      refresh()
                    },
                    { 'aria-pressed': tag.value === value }
                  )
                ),
              ]),
              h('div', { class: 'photo-tools' }, [
                h('details', { class: 'photo-popover' }, [
                  h('summary', { 'aria-label': '篩選照片', title: '篩選' }, icon('filter')),
                  h('div', { class: 'photo-popover-body' }, [
                    h('span', '標籤與相簿'),
                    select(
                      tag,
                      [
                        { value: '', label: '全部標籤' },
                        ...tags.value.map((value) => ({ value, label: value })),
                      ],
                      refresh,
                      '標籤'
                    ),
                    select(
                      album,
                      [
                        { value: '', label: '全部相簿' },
                        ...albums.value.map((value) => ({ value, label: value })),
                      ],
                      refresh,
                      '相簿'
                    ),
                  ]),
                ]),
                h('details', { class: 'photo-popover' }, [
                  h('summary', { 'aria-label': '照片排序', title: '排序' }, icon('sort')),
                  h('div', { class: 'photo-popover-body' }, [
                    select(
                      sort,
                      [
                        { value: 'newest', label: '最近加入' },
                        { value: 'oldest', label: '最早加入' },
                        { value: 'title', label: '標題排序' },
                        { value: 'random', label: '隨機探索' },
                      ],
                      refresh,
                      '排序'
                    ),
                  ]),
                ]),
                h('details', { class: 'photo-popover' }, [
                  h('summary', { 'aria-label': '縮圖布局', title: '布局' }, icon('layout')),
                  h('div', { class: 'photo-popover-body' }, [
                    select(
                      density,
                      [
                        { value: 'normal', label: '標準密度' },
                        { value: 'compact', label: '緊密' },
                        { value: 'large', label: '寬鬆' },
                      ],
                      null,
                      '縮圖密度'
                    ),
                  ]),
                ]),
                h('details', { class: 'photo-popover' }, [
                  h('summary', { 'aria-label': '更多照片操作', title: '更多' }, icon('more')),
                  h('div', { class: 'photo-popover-body' }, [
                    h('p', { class: 'photo-muted' }, total.value + ' 張照片'),
                    button(selecting.value ? '結束多選' : '多選管理', () => {
                      selecting.value = !selecting.value
                      selection.value = []
                    }),
                    button('最近瀏覽', () => router.push('/photos/recent')),
                  ]),
                ]),
              ]),
            ]),
          ]),
          error.value &&
            h('p', { class: 'photo-error', role: 'alert' }, [
              error.value,
              button('重試載入', () => {
                error.value = ''
                load(items.value.length > 0)
              }),
            ]),
          notice.value && h('p', { class: 'photo-muted', role: 'status' }, notice.value),
          selecting.value &&
            h('div', { class: 'photo-batch photo-actions' }, [
              button(
                `全選已載入 (${selection.value.length})`,
                () => (selection.value = items.value.map((item) => item.id))
              ),
              button('收藏所選', () => batch({ is_favorite: true }), {
                disabled: saving.value || !selection.value.length,
              }),
              h('input', {
                value: batchAlbum.value,
                placeholder: '加入相簿名稱',
                'aria-label': '批次相簿名稱',
                onInput: (event) => (batchAlbum.value = event.target.value),
              }),
              button(
                '加入相簿',
                () =>
                  batch((item) => ({
                    albums: [...new Set([...item.albums, batchAlbum.value.trim()])],
                  })),
                { disabled: saving.value || !selection.value.length || !batchAlbum.value.trim() }
              ),
              button('刪除所選', askDelete, {
                disabled: saving.value || !selection.value.length,
                class: 'photo-button photo-danger',
              }),
            ]),
          h(
            'div',
            {
              class: 'photo-wall',
              ref: wall,
              style: { height: `${layout.value.height}px` },
              'aria-busy': busy.value,
            },
            tiles.value.map(({ item, x, y, width: tileWidth, height }) =>
              h(
                'article',
                {
                  key: item.id,
                  class: 'photo-tile',
                  style: {
                    width: `${tileWidth}px`,
                    height: `${height}px`,
                    transform: `translate(${x}px,${y}px)`,
                  },
                },
                [
                  h(
                    'button',
                    {
                      class: 'photo-image-button',
                      'aria-label': `開啟 ${item.title}`,
                      'aria-pressed': selecting.value
                        ? selection.value.includes(item.id)
                        : undefined,
                      onClick: () => open(item),
                      onContextmenu: (event) => {
                        event.preventDefault()
                        selecting.value = true
                        toggleSelection(item)
                      },
                      onPointerdown: (event) => {
                        if (event.pointerType === 'touch')
                          longPress = setTimeout(() => {
                            selecting.value = true
                            toggleSelection(item)
                            suppressClick = true
                          }, 550)
                      },
                      onPointerup: () => clearTimeout(longPress),
                      onPointermove: () => clearTimeout(longPress),
                      onPointercancel: () => clearTimeout(longPress),
                    },
                    [
                      h('img', {
                        src: item.thumbnail_url,
                        srcset: `${item.thumbnail_small_url} 320w, ${item.thumbnail_url} 640w, ${item.thumbnail_large_url} 1280w`,
                        sizes: `${Math.ceil(tileWidth)}px`,
                        alt: item.title,
                        width: item.width,
                        height: item.height,
                        loading: 'lazy',
                        decoding: 'async',
                      }),
                      selecting.value &&
                        h(
                          'span',
                          { class: 'photo-selected' },
                          selection.value.includes(item.id) ? '已選取' : '選取'
                        ),
                    ]
                  ),
                  !selecting.value &&
                    button(icon('heart'), () => favorite(item), {
                      class: 'photo-favorite',
                      'aria-label': item.is_favorite ? '取消收藏' : '收藏照片',
                      'aria-pressed': item.is_favorite,
                    }),
                ]
              )
            )
          ),
          !items.value.length &&
            h(
              'div',
              { class: 'photo-empty', role: 'status' },
              busy.value
                ? '正在載入照片…'
                : error.value
                  ? '照片暫時無法載入'
                  : query.value || tag.value || album.value || section.value !== 'all'
                    ? '目前分類沒有照片，試試其他篩選。'
                    : '照片庫還是空的。匯入照片，或掃描下載資料夾開始收藏。'
            ),
          h('div', { ref: sentinel, class: 'photo-sentinel', 'aria-hidden': 'true' }),
          busy.value &&
            items.value.length > 0 &&
            h('p', { class: 'photo-muted', role: 'status' }, '正在載入照片…'),
          h(
            'dialog',
            {
              ref: dialog,
              class: 'photo-preview',
              'aria-label': '照片預覽',
              onCancel: close,
              onKeydown: key,
              onClick: (event) => {
                if (event.target === dialog.value) close()
              },
            },
            selected.value
              ? [
                  h('div', { class: 'photo-preview-bar photo-actions' }, [
                    button(icon('close'), close, { 'aria-label': '關閉照片' }),
                    button(icon('left'), () => move(-1), {
                      'aria-label': '上一張',
                      disabled: items.value[0]?.id === selected.value.id,
                    }),
                    button(icon('right'), () => move(1), {
                      'aria-label': '下一張',
                      disabled: items.value.at(-1)?.id === selected.value.id,
                    }),
                    button(
                      `${Math.round(zoom.value * 100)}%`,
                      () => {
                        zoom.value = zoom.value === 1 ? 2 : 1
                        pan.value = { x: 0, y: 0 }
                      },
                      { 'aria-label': '切換縮放比例' }
                    ),
                    button('全螢幕', () => {
                      const promise = document.fullscreenElement
                        ? document.exitFullscreen?.()
                        : dialog.value.requestFullscreen?.()
                      promise?.catch(() => {})
                    }),
                    button(selected.value.is_favorite ? '已收藏' : '收藏', () =>
                      favorite(selected.value)
                    ),
                    h(
                      'a',
                      {
                        class: 'photo-button',
                        href: selected.value.url,
                        download: selected.value.filename,
                      },
                      '下載原圖'
                    ),
                  ]),
                  h('div', { class: 'photo-preview-body' }, [
                    h(
                      'div',
                      {
                        class: 'photo-stage',
                        onPointerdown: pointerDown,
                        onPointermove: pointerMove,
                        onPointerup: pointerUp,
                        onPointercancel: (event) => {
                          pointers.delete(event.pointerId)
                          pointerStart = null
                        },
                        onWheel: (event) => {
                          event.preventDefault()
                          zoom.value = Math.max(
                            1,
                            Math.min(5, zoom.value + (event.deltaY < 0 ? 0.2 : -0.2))
                          )
                        },
                      },
                      [
                        h('img', {
                          src: selected.value.url,
                          alt: selected.value.title,
                          draggable: false,
                          style: {
                            transform: `translate(${pan.value.x}px,${pan.value.y}px) scale(${zoom.value})`,
                          },
                        }),
                      ]
                    ),
                    h('aside', { class: 'photo-details' }, [
                      h('h2', selected.value.title),
                      h(
                        'p',
                        { class: 'photo-muted' },
                        `${selected.value.width} × ${selected.value.height}`
                      ),
                      field('標題', draftTitle),
                      field('標籤（以逗號分隔）', draftTags),
                      field('相簿（以逗號分隔）', draftAlbums),
                      button(saving.value ? '儲存中…' : '儲存資料', save, {
                        disabled: saving.value,
                      }),
                      selected.value.source_url &&
                        h(
                          'a',
                          {
                            href: selected.value.source_url,
                            target: '_blank',
                            rel: 'noopener noreferrer',
                            class: 'photo-button',
                          },
                          '查看來源'
                        ),
                      button('刪除照片庫副本', askDelete, {
                        disabled: saving.value,
                        class: 'photo-button photo-danger',
                      }),
                      button('完全刪除（含來源原檔）', () => askDelete(true), {
                        disabled: saving.value,
                        class: 'photo-button photo-danger',
                      }),
                      h('p', { class: 'photo-muted' }, '方向鍵切換 · ESC 關閉 · 滾輪或雙指縮放'),
                      error.value && h('p', { class: 'photo-error', role: 'alert' }, error.value),
                      h('h3', '同標籤與相簿'),
                      h(
                        'div',
                        { class: 'photo-related' },
                        items.value
                          .filter(
                            (item) =>
                              item.id !== selected.value.id &&
                              (item.tags.some((tag) => selected.value.tags.includes(tag)) ||
                                item.albums.some((album) => selected.value.albums.includes(album)))
                          )
                          .slice(0, 6)
                          .map((item) =>
                            button(
                              h('img', {
                                src: item.thumbnail_small_url,
                                alt: item.title,
                                loading: 'lazy',
                              }),
                              () => open(item)
                            )
                          )
                      ),
                    ]),
                  ]),
                ]
              : []
          ),
          h(ConfirmDialog, {
            show: deleting.value,
            title: '刪除照片',
            message: deleteSource.value
              ? '確定永久刪除照片、縮圖，以及記錄在設定來源目錄中、內容相同的原檔？無法復原。未記錄的來源不會刪除。'
              : `確定刪除 ${selecting.value ? selection.value.length : 1} 張照片庫副本及縮圖？來源原檔會保留。`,
            type: 'danger',
            confirmText: deleteSource.value ? '永久刪除原檔及副本' : '刪除',
            onConfirm: remove,
            onCancel: cancelDelete,
            'onUpdate:show': (value) => (deleting.value = value),
          }),
        ])
    },
  }
}
