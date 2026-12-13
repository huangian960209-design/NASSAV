import {
  createFeedState,
  createRandomFeed,
  fetchFeedPage,
  mergeResources,
  PAGE_SIZE,
  tabs,
} from './state.js'
import './style.css'
import { coverPresentation, preloadImages } from './media.js'

// Vue, Pinia stores and action components come from the running application.
// A second Vue/Pinia instance would disconnect the sidebar and player state.
export function createHomeFeed(host) {
  const {
    h,
    ref,
    reactive,
    computed,
    onMounted,
    onBeforeUnmount,
    nextTick,
    RouterLink,
    useRoute,
    resourceApi,
    actorApi,
    xVideoApi,
    useResourceStore,
    useQueue,
    useTasks,
    usePlaybackProgress,
    useToast,
    useSettings,
    displayTitle,
    formatDuration,
    ResourceCard,
    DownloadQueueMini,
    CollectionMenu,
    RatingInput,
  } = host
  const states = reactive(
    Object.fromEntries(
      tabs.map((tab) => [
        tab.id,
        {
          ...createFeedState(),
          pending: [],
          sourceDone: false,
        },
      ])
    )
  )
  const normalizeX = (item) => ({
    ...item,
    avid: `x:${item.id}`,
    feedType: 'x',
    has_video: item.file_exists,
  })
  function makeRandomFeed() {
    const av = createRandomFeed(resourceApi)
    const x = createRandomFeed({
      getList: async (params) => {
        const response = await xVideoApi.list(params)
        return { ...response, data: (response.data || []).map(normalizeX) }
      },
    })
    let avMore = true,
      xMore = true,
      avTotal = 0,
      xTotal = 0
    let heldAv = null,
      heldX = null
    return async () => {
      const results = await Promise.all([
        heldAv ? heldAv : avMore ? av().then((result) => (heldAv = result)) : null,
        heldX ? heldX : xMore ? x().then((result) => (heldX = result)) : null,
      ])
      heldAv = null
      heldX = null
      if (results[0]) {
        avMore = results[0].more
        avTotal = results[0].total
      }
      if (results[1]) {
        xMore = results[1].more
        xTotal = results[1].total
      }
      const a = results[0]?.items || [],
        b = results[1]?.items || [],
        mixed = []
      const sources = Math.random() < 0.5 ? [a, b] : [b, a]
      for (let i = 0; i < Math.max(a.length, b.length); i++)
        for (const source of sources) if (source[i]) mixed.push(source[i])
      return { items: mixed, more: avMore || xMore, total: avTotal + xTotal }
    }
  }
  async function homePage(id, page) {
    const [av, response] = await Promise.all([
      fetchFeedPage(resourceApi, id, page),
      xVideoApi.list({ page, page_size: PAGE_SIZE }),
    ])
    const xTotal = Number(response.pagination?.total) || 0
    let items = page <= Math.ceil(xTotal / PAGE_SIZE) ? (response.data || []).map(normalizeX) : []
    if (id === 'favorite') items = items.filter((item) => item.is_favorite || item.rating >= 3)
    if (id === 'continue')
      items = items.filter(
        (item) =>
          item.last_watched_at &&
          item.playback_position_seconds > 0 &&
          !item.watched &&
          (!item.duration || item.playback_position_seconds < item.duration)
      )
    return {
      items: [...av.items, ...items],
      more: av.more || page * PAGE_SIZE < xTotal,
      total: av.total == null ? undefined : av.total + xTotal,
    }
  }
  let randomFeed = makeRandomFeed()
  const active = ref('random')
  const total = ref(null)
  const actorCache = new Map()
  const castCache = new Map()
  async function resolveActor(value) {
    if (value && typeof value === 'object' && value.id) return value
    const name = typeof value === 'string' ? value : value?.name
    if (!name) return null
    if (!actorCache.has(name))
      actorCache.set(
        name,
        (async () => {
          const response = await actorApi.getList({ search: name, page_size: 100 })
          return (
            (response.data || []).find(
              (actor) => actor.name === name || actor.display_name === name
            ) || { name }
          )
        })().catch(() => {
          actorCache.delete(name)
          return { name }
        })
      )
    return actorCache.get(name)
  }
  async function loadCast(item) {
    if (!castCache.has(item.avid))
      castCache.set(
        item.avid,
        (async () => {
          const data = Array.isArray(item.actors)
            ? item
            : (await resourceApi.getMetadata(item.avid)).data
          return (await Promise.all((data?.actors || []).map(resolveActor))).filter(Boolean)
        })().catch(() => {
          castCache.delete(item.avid)
          return []
        })
      )
    return castCache.get(item.avid)
  }
  const heights = new Map()
  let generation = 0
  const patchResource = (avid, values) => {
    for (const state of Object.values(states)) {
      for (const item of [...state.items, ...state.pending])
        if (item.avid === avid) Object.assign(item, values)
    }
  }
  function removeResource(avid) {
    for (const state of Object.values(states)) {
      state.items = state.items.filter((item) => item.avid !== avid)
      state.pending = state.pending.filter((item) => item.avid !== avid)
    }
    if (total.value != null) total.value = Math.max(0, total.value - 1)
  }
  window.addEventListener('nassav:insights:api', (event) => {
    const config = event.detail?.config
    if (config?.url === '/auth/logout') {
      generation++
      randomFeed = makeRandomFeed()
      for (const state of Object.values(states))
        Object.assign(state, createFeedState(), { pending: [], sourceDone: false })
      active.value = 'random'
      total.value = null
      heights.clear()
      actorCache.clear()
      castCache.clear()
      return
    }
    const match = config?.url?.match(/^\/resource\/([^/]+)\/status$/)
    if (!match || config.method !== 'patch') return
    try {
      const values = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
      patchResource(decodeURIComponent(match[1]), values || {})
    } catch {
      /* A malformed notification cannot interrupt a successful host action. */
    }
  })

  const icon = (path) =>
    h(
      'svg',
      {
        class: 'w-5 h-5',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.7,
        'aria-hidden': 'true',
      },
      [h('path', { d: path, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })]
    )
  const link = (to, label, className = '') =>
    h(
      RouterLink,
      {
        to,
        class: `home-feed-link ${className}`,
        'aria-label': className === 'home-feed-media-quick' ? '開啟影片詳情' : undefined,
      },
      { default: () => label }
    )

  let activeInlineVideo = null
  const InlinePlayer = {
    name: 'HomeInlinePlayer',
    props: { resource: Object },
    setup(props) {
      const video = ref(null)
      const error = ref(false)
      const isX = props.resource.feedType === 'x'
      if (!isX)
        usePlaybackProgress(
          computed(() => props.resource.avid),
          video,
          {
            onProgressSaved: (values) => {
              if (values) patchResource(props.resource.avid, values)
            },
          }
        )
      let counted = false,
        lastSave = 0,
        observer
      async function saveX(increment = false) {
        if (!isX || !video.value) return
        const position = Math.floor(video.value.currentTime || 0)
        const payload = {
          playback_position_seconds: position,
          client_updated_at: Date.now(),
          ...(increment ? { increment_watch_count: true } : {}),
        }
        try {
          await xVideoApi.progress(props.resource.id, payload)
          patchResource(props.resource.avid, { playback_position_seconds: position })
        } catch {
          /* Keep playback available during transient network failures. */
        }
      }
      onMounted(() => {
        observer = new IntersectionObserver((entries) => {
          if (!entries[0].isIntersecting) video.value?.pause()
        })
        if (video.value) observer.observe(video.value)
      })
      onBeforeUnmount(() => {
        observer?.disconnect()
        void saveX()
        if (activeInlineVideo === video.value) activeInlineVideo = null
        if (video.value) {
          video.value.pause()
          video.value.removeAttribute('src')
          video.value.load()
        }
      })
      return () =>
        h('div', { class: 'home-feed-inline-player' }, [
          h('video', {
            ref: video,
            controls: true,
            playsinline: true,
            autoplay: true,
            preload: 'metadata',
            'data-nassav-insights-target': props.resource.avid,
            src: isX
              ? xVideoApi.streamUrl(props.resource.id)
              : `/nassav/api/downloads/${encodeURIComponent(props.resource.avid)}/stream`,
            onLoadedmetadata: (event) => {
              const element = event.target
              const position = Number(props.resource.playback_position_seconds) || 0
              if (position > 0 && position < element.duration - 2) element.currentTime = position
            },
            onPlay: (event) => {
              if (activeInlineVideo && activeInlineVideo !== event.target) activeInlineVideo.pause()
              activeInlineVideo = event.target
              if (!counted) {
                counted = true
                void saveX(true)
              }
            },
            onTimeupdate: () => {
              if (Date.now() - lastSave > 8000) {
                lastSave = Date.now()
                void saveX()
              }
            },
            onPause: () => {
              void saveX()
            },
            onSeeked: () => {
              void saveX()
            },
            onEnded: () => {
              void saveX()
            },
            onError: () => {
              error.value = true
            },
          }),
          error.value
            ? h(
                'p',
                { class: 'home-feed-muted', role: 'status' },
                '影片無法播放，請至詳情頁確認檔案狀態'
              )
            : null,
        ])
    },
  }
  function inlinePlayButton(item, to, playing) {
    return item.has_video || item.file_exists
      ? h(
          'button',
          {
            type: 'button',
            onClick: () => {
              playing.value = true
            },
            'aria-label': '在貼文內播放',
          },
          [icon('m9 5 11 7-11 7z'), '播放']
        )
      : link(to, [icon('m9 5 11 7-11 7z'), '播放'])
  }
  const XVideoFeedPost = {
    name: 'XVideoFeedPost',
    props: { resource: Object },
    setup(props) {
      const saving = ref(false),
        ratingOpen = ref(false)
      const inlinePlaying = ref(false)
      const creatorsExpanded = ref(false)
      const failedCreatorAvatars = ref(new Set())
      const creatorSettings = useSettings()
      const toast = useToast()
      async function save(values) {
        if (saving.value) return
        saving.value = true
        try {
          await xVideoApi.update(props.resource.id, values)
          patchResource(props.resource.avid, values)
        } catch (error) {
          toast.error(error.message || '無法更新 X 影片')
        } finally {
          saving.value = false
        }
      }
      return () => {
        const item = props.resource
        const to = { name: 'XVideoDetail', params: { videoId: String(item.id) } }
        const creators = item.creators || []
        return h('article', { class: 'home-feed-post' }, [
          h('header', { class: 'home-feed-post-header' }, [
            h('div', { class: 'home-feed-identity' }, [
              h(
                'div',
                {
                  class: ['home-feed-cast-group', { 'is-multiple': creators.length > 1 }],
                },
                creators.length
                  ? [
                      h(
                        'div',
                        { class: 'home-feed-stacked-avatars' },
                        creators.slice(0, 3).map((creator) => {
                          const name = creator.name || '創作者'
                          const image =
                            creator.id &&
                            creator.has_avatar &&
                            creatorSettings.showActorAvatar &&
                            !failedCreatorAvatars.value.has(creator.id)
                              ? h('img', {
                                  class: 'home-feed-actor-photo',
                                  src: xVideoApi.avatarUrl(creator.id),
                                  alt: name,
                                  width: 52,
                                  height: 52,
                                  loading: 'lazy',
                                  onError: () => {
                                    failedCreatorAvatars.value = new Set([
                                      ...failedCreatorAvatars.value,
                                      creator.id,
                                    ])
                                  },
                                })
                              : h(
                                  'span',
                                  {
                                    class: 'home-feed-actor-photo home-feed-actor-fallback',
                                    'aria-hidden': 'true',
                                  },
                                  Array.from(name)[0] || 'X'
                                )
                          return creator.id
                            ? link(
                                {
                                  name: 'XCreatorVideos',
                                  params: { creatorId: String(creator.id) },
                                },
                                [image],
                                'home-feed-stacked-avatar'
                              )
                            : h('span', { class: 'home-feed-stacked-avatar', title: name }, [image])
                        })
                      ),
                      h('div', { class: 'home-feed-cast-copy' }, [
                        h('div', { class: 'home-feed-cast-names' }, [
                          ...creators
                            .slice(0, creatorsExpanded.value ? undefined : 3)
                            .map((creator, index) => {
                              const name = creator.name || '創作者'
                              return h('span', { key: creator.id || name }, [
                                index ? '、' : '',
                                creator.id
                                  ? link(
                                      {
                                        name: 'XCreatorVideos',
                                        params: { creatorId: String(creator.id) },
                                      },
                                      name,
                                      'home-feed-cast-name'
                                    )
                                  : name,
                              ])
                            }),
                          creators.length > 3
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  class: 'home-feed-cast-expand',
                                  'aria-expanded': creatorsExpanded.value,
                                  onClick: () => {
                                    creatorsExpanded.value = !creatorsExpanded.value
                                  },
                                },
                                creatorsExpanded.value ? '收合' : `+${creators.length - 3}`
                              )
                            : null,
                        ]),
                        h('p', { class: 'home-feed-actor-meta' }, 'X 影片'),
                      ]),
                    ]
                  : [
                      h('div', { class: 'home-feed-stacked-avatars' }, [
                        h(
                          'span',
                          {
                            class: 'home-feed-stacked-avatar',
                            'aria-hidden': 'true',
                          },
                          [
                            h(
                              'span',
                              { class: 'home-feed-actor-photo home-feed-actor-fallback' },
                              'X'
                            ),
                          ]
                        ),
                      ]),
                      h('div', { class: 'home-feed-cast-copy' }, [
                        h('div', { class: 'home-feed-cast-names' }, 'X 影片'),
                        h('p', { class: 'home-feed-actor-meta' }, '未提供創作者'),
                      ]),
                    ]
              ),
            ]),
            h(
              RouterLink,
              { to, class: 'home-feed-link home-feed-more', 'aria-label': '更多操作' },
              { default: () => [icon('M4 12h.01M12 12h.01M20 12h.01')] }
            ),
          ]),
          h('h2', { class: 'home-feed-title' }, [
            link(to, item.title || item.relative_path || 'X 影片'),
          ]),
          h(
            'div',
            { class: 'home-feed-tags' },
            (item.tags || []).slice(0, 4).map((tag) => h('span', {}, `#${tag.name || tag}`))
          ),
          h('div', { class: 'home-feed-cover home-feed-x-media' }, [
            inlinePlaying.value
              ? h(InlinePlayer, { resource: item })
              : h(
                  'div',
                  {
                    onClickCapture: (event) => {
                      if (item.has_video || item.file_exists) {
                        event.preventDefault()
                        event.stopPropagation()
                        inlinePlaying.value = true
                      }
                    },
                  },
                  [
                    link(
                      to,
                      item.has_cover
                        ? [
                            h('img', {
                              src: xVideoApi.coverUrl(item.id),
                              alt: item.title || 'X 影片封面',
                              loading: 'lazy',
                            }),
                          ]
                        : '無封面',
                      'home-feed-x-cover'
                    ),
                  ]
                ),
          ]),
          h('footer', { class: 'home-feed-actions home-feed-x-actions' }, [
            inlinePlayButton(item, to, inlinePlaying),
            h(
              'button',
              {
                type: 'button',
                disabled: saving.value,
                'aria-pressed': !!item.is_favorite,
                onClick: () => save({ is_favorite: !item.is_favorite }),
              },
              [
                icon(
                  'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8'
                ),
                item.is_favorite ? '已喜愛' : '喜愛',
              ]
            ),
            h(
              'button',
              {
                type: 'button',
                'aria-expanded': ratingOpen.value,
                onClick: () => {
                  ratingOpen.value = !ratingOpen.value
                },
              },
              [
                icon('m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z'),
                `評分${item.rating ? ` ${item.rating}/4` : ''}`,
              ]
            ),
            h(CollectionMenu, { avid: item.avid, compact: false }),
          ]),
          ratingOpen.value
            ? h('div', { class: 'home-feed-rating' }, [
                h(RatingInput, {
                  modelValue: item.rating || 0,
                  disabled: saving.value,
                  'onUpdate:modelValue': (value) => save({ rating: value }),
                }),
              ])
            : null,
        ])
      }
    },
  }
  const VideoFeedPost = {
    name: 'VideoFeedPost',
    props: { resource: Object },
    setup(props) {
      const root = ref(null)
      const visible = ref(false)
      const height = ref(heights.get(props.resource.avid) || 580)
      const saving = ref(false)
      const inlinePlaying = ref(false)
      const cast = ref([])
      const castExpanded = ref(false)
      const castLoaded = ref(false)
      const failedAvatars = ref(new Set())
      let castRequested = false
      const showRating = ref(false)
      const showMore = ref(false)
      function invoke(selector) {
        root.value?.querySelector(selector)?.click()
        showMore.value = false
      }
      const store = useResourceStore()
      const toast = useToast()
      const settings = useSettings()
      const route = useRoute()
      let observer, resize
      onMounted(() => {
        observer = new IntersectionObserver(
          (entries) => {
            visible.value = entries[0].isIntersecting
            if (visible.value && !castRequested) {
              castRequested = true
              void loadCast(props.resource).then((actors) => {
                cast.value = actors
                castLoaded.value = true
              })
            }
          },
          { rootMargin: '900px' }
        )
        observer.observe(root.value)
        resize = new ResizeObserver((entries) => {
          if (visible.value) {
            height.value =
              entries[0].borderBoxSize?.[0]?.blockSize || root.value.getBoundingClientRect().height
            heights.set(props.resource.avid, height.value)
          }
        })
        resize.observe(root.value)
      })
      onBeforeUnmount(() => {
        observer?.disconnect()
        resize?.disconnect()
      })
      async function save(values) {
        if (saving.value) return
        saving.value = true
        try {
          await resourceApi.updateStatus(props.resource.avid, values)
          patchResource(props.resource.avid, values)
        } catch (error) {
          toast.error(error.message || '無法更新作品')
        } finally {
          saving.value = false
        }
      }
      async function download(avid) {
        try {
          await store.submitDownload(avid)
          toast.success('已加入下載佇列')
        } catch (error) {
          toast.error(error.message || '無法提交下載')
        }
      }
      async function refresh(avid, params) {
        try {
          await store.refreshResource(avid, params)
          toast.success('已提交重新整理')
        } catch (error) {
          toast.error(error.message || '無法重新整理')
        }
      }
      return () => {
        const item = props.resource
        const position = Number(item.playback_position_seconds) || 0
        const duration = Number(item.duration) || 0
        const to = { path: `/resource/${item.avid}`, query: { from: route.fullPath } }
        return h(
          'article',
          {
            ref: root,
            class: 'home-feed-post',
            'aria-label': item.avid,
            style: visible.value ? {} : { height: `${height.value}px` },
          },
          visible.value
            ? [
                h('header', { class: 'home-feed-post-header' }, [
                  h('div', { class: 'home-feed-identity' }, [
                    h(
                      'div',
                      { class: ['home-feed-cast-group', { 'is-multiple': cast.value.length > 1 }] },
                      [
                        h(
                          'div',
                          { class: 'home-feed-avatar-stack', 'aria-label': '出演女優' },
                          cast.value.slice(0, 3).map((actor) => {
                            const name = actor.display_name || actor.name
                            const image =
                              actor.id &&
                              settings.showActorAvatar &&
                              !failedAvatars.value.has(actor.id)
                                ? h('img', {
                                    class: 'home-feed-actor-photo',
                                    src: actorApi.getAvatarUrl(actor.id),
                                    alt: name,
                                    loading: 'lazy',
                                    width: 52,
                                    height: 52,
                                    onError: () => {
                                      failedAvatars.value = new Set([
                                        ...failedAvatars.value,
                                        actor.id,
                                      ])
                                    },
                                  })
                                : h(
                                    'span',
                                    {
                                      class: 'home-feed-actor-photo home-feed-actor-fallback',
                                      'aria-hidden': 'true',
                                    },
                                    (name || '?').slice(0, 1)
                                  )
                            return actor.id
                              ? link(
                                  `/actors/${encodeURIComponent(actor.id)}`,
                                  [image],
                                  'home-feed-stacked-avatar'
                                )
                              : h('span', { class: 'home-feed-stacked-avatar', title: name }, [
                                  image,
                                ])
                          })
                        ),
                        h('div', { class: 'home-feed-cast-copy' }, [
                          h(
                            'div',
                            { class: 'home-feed-cast-names' },
                            cast.value.length
                              ? [
                                  ...cast.value
                                    .slice(0, castExpanded.value ? undefined : 3)
                                    .map((actor, index) => {
                                      const name = actor.display_name || actor.name
                                      return h('span', { key: actor.id || name }, [
                                        index ? '、' : '',
                                        actor.id
                                          ? link(
                                              `/actors/${encodeURIComponent(actor.id)}`,
                                              name,
                                              'home-feed-cast-name'
                                            )
                                          : name,
                                      ])
                                    }),
                                  cast.value.length > 3
                                    ? h(
                                        'button',
                                        {
                                          type: 'button',
                                          class: 'home-feed-cast-expand',
                                          'aria-expanded': castExpanded.value,
                                          onClick: () => {
                                            castExpanded.value = !castExpanded.value
                                          },
                                        },
                                        castExpanded.value ? '收合' : `+${cast.value.length - 3}`
                                      )
                                    : null,
                                ]
                              : [
                                  h(
                                    'span',
                                    { class: 'home-feed-muted' },
                                    castLoaded.value ? '未提供女優資料' : '女優資料載入中'
                                  ),
                                ]
                          ),
                          h('p', { class: 'home-feed-actor-meta' }, [
                            link(to, item.avid),
                            item.release_date ? ` · ${item.release_date}` : '',
                          ]),
                        ]),
                      ]
                    ),
                  ]),
                  h('div', { class: 'home-feed-more-wrap' }, [
                    h(
                      'button',
                      {
                        type: 'button',
                        class: 'home-feed-more',
                        'aria-label': '更多操作',
                        'aria-expanded': showMore.value,
                        onClick: () => {
                          showMore.value = !showMore.value
                        },
                        onKeydown: (event) => {
                          if (event.key === 'Escape') showMore.value = false
                        },
                      },
                      [icon('M4 12h.01M12 12h.01M20 12h.01')]
                    ),
                    showMore.value
                      ? h('div', { class: 'home-feed-menu', role: 'menu' }, [
                          h(
                            'button',
                            {
                              type: 'button',
                              role: 'menuitem',
                              onClick: () => invoke('.refresh-btn'),
                            },
                            '重新整理'
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              role: 'menuitem',
                              onClick: () => invoke('.delete-btn'),
                            },
                            '刪除'
                          ),
                        ])
                      : null,
                  ]),
                ]),
                h('h2', { class: 'home-feed-title' }, [
                  link(to, displayTitle(item, settings.displayTitle)),
                ]),
                h(
                  'div',
                  { class: 'home-feed-tags' },
                  (item.genres || [])
                    .slice(0, 4)
                    .map((genre) =>
                      h(
                        'span',
                        { key: typeof genre === 'string' ? genre : genre.name },
                        `#${typeof genre === 'string' ? genre : genre.name}`
                      )
                    )
                ),
                h(
                  'div',
                  {
                    class: 'home-feed-cover',
                    onClickCapture: (event) => {
                      if (
                        !inlinePlaying.value &&
                        (item.has_video || item.file_exists) &&
                        event.target.closest('.aspect-video, .home-feed-media-quick')
                      ) {
                        event.preventDefault()
                        event.stopPropagation()
                        inlinePlaying.value = true
                      }
                    },
                    style: {
                      '--feed-media-backdrop': `url(${JSON.stringify(resourceApi.getCoverUrl(item.avid, 'small'))})`,
                    },
                    onLoadCapture: (event) => {
                      const image = event.target
                      if (
                        image.tagName === 'IMG' &&
                        image.naturalWidth > 10 &&
                        image.naturalHeight > 10
                      ) {
                        event.currentTarget.dataset.fit = coverPresentation(
                          image.naturalWidth,
                          image.naturalHeight,
                          item.cover_preserve_content === true
                        )
                      }
                    },
                  },
                  [
                    inlinePlaying.value ? h(InlinePlayer, { resource: item }) : null,
                    h(ResourceCard, {
                      style: inlinePlaying.value ? { display: 'none' } : undefined,
                      resource: {
                        ...item,
                        thumbnail_url: resourceApi.getCoverUrl(item.avid, 'large'),
                      },
                      coverSize: 'large',
                      showActions: true,
                      class: 'home-feed-resource',
                      onDownload: download,
                      onRefresh: refresh,
                      onDelete: removeResource,
                      onDeleteFile: (avid) =>
                        patchResource(avid, { has_video: false, file_exists: false }),
                    }),
                    h('div', { class: 'home-feed-media-meta' }, [
                      h(
                        'span',
                        {},
                        [
                          duration ? formatDuration(duration) : '',
                          item.resolution ? ` · ${item.resolution}` : '',
                        ].join('')
                      ),
                      h('span', {}, item.has_video ? '已下載' : '尚未下載'),
                    ]),
                    link(to, [icon('M8 5v14l11-7z')], 'home-feed-media-quick'),
                  ]
                ),
                position > 0
                  ? h('div', { class: 'home-feed-progress' }, [
                      h(
                        'p',
                        { class: 'home-feed-muted' },
                        `看到 ${formatDuration(position)}${duration ? ` / ${formatDuration(duration)}` : ''}`
                      ),
                      duration > 0
                        ? h('progress', {
                            max: duration,
                            value: Math.min(position, duration),
                            'aria-label': '播放進度',
                          })
                        : null,
                    ])
                  : null,
                h('footer', { class: 'home-feed-actions' }, [
                  inlinePlayButton(item, to, inlinePlaying),
                  h(
                    'button',
                    {
                      type: 'button',
                      disabled: saving.value,
                      'aria-pressed': !!item.is_favorite,
                      onClick: () => save({ is_favorite: !item.is_favorite }),
                    },
                    [
                      icon(
                        'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8'
                      ),
                      item.is_favorite ? '已喜愛' : '喜愛',
                    ]
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      'aria-expanded': showRating.value,
                      onClick: () => {
                        showRating.value = !showRating.value
                      },
                    },
                    [
                      icon('m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z'),
                      `評分${item.rating ? ` ${item.rating}/4` : ''}`,
                    ]
                  ),
                  h(
                    'button',
                    { type: 'button', onClick: () => invoke('[aria-label="加入播放佇列"]') },
                    [icon('M4 6h12M4 12h12M4 18h6M18 15v6M15 18h6'), '佇列']
                  ),
                  h(CollectionMenu, { avid: item.avid, compact: false }),
                  h(
                    'button',
                    {
                      type: 'button',
                      disabled: item.has_video || !!store.getDownloadState(item.avid),
                      onClick: () => download(item.avid),
                    },
                    [
                      icon('M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4'),
                      item.has_video
                        ? '已下載'
                        : store.getDownloadState(item.avid)
                          ? '下載中'
                          : '下載',
                    ]
                  ),
                ]),
                showRating.value
                  ? h('div', { class: 'home-feed-rating' }, [
                      h(RatingInput, {
                        modelValue: item.rating || 0,
                        disabled: saving.value,
                        'onUpdate:modelValue': (value) => save({ rating: value }),
                      }),
                    ])
                  : null,
              ]
            : []
        )
      }
    },
  }

  return {
    name: 'HomeFeed',
    setup() {
      const root = ref(null),
        sentinel = ref(null)
      const queue = useQueue()
      const tasks = useTasks()
      const current = computed(() => states[active.value])
      let scrollTarget,
        observer,
        stopped = false
      let scrollFrame = 0
      let backTop
      function updateScrollChrome() {
        const y = scrollValue()
        root.value?.classList.toggle('is-scrolled', y > 120)
        if (backTop)
          backTop.hidden =
            y < (scrollTarget === window ? innerHeight : scrollTarget.clientHeight) * 2
      }
      const scrollValue = () =>
        scrollTarget === window ? window.scrollY : scrollTarget?.scrollTop || 0
      const scrollTo = (top, behavior = 'instant') => scrollTarget?.scrollTo({ top, behavior })
      const nearEnd = () =>
        sentinel.value?.getBoundingClientRect().top <
        (scrollTarget === window
          ? window.innerHeight
          : scrollTarget?.getBoundingClientRect().bottom || 0) +
          500
      function remember() {
        states[active.value].scroll = scrollValue()
      }
      async function load() {
        const id = active.value,
          state = states[id]
        const requestGeneration = generation
        if (state.loading || state.done || stopped) return
        state.loading = true
        state.error = ''
        try {
          // Buffer the union of favorites and ratings; expose only ten new posts per batch.
          while (state.pending.length < PAGE_SIZE && !state.sourceDone && !stopped) {
            const result = await (id === 'random' ? randomFeed() : homePage(id, state.page))
            if (generation !== requestGeneration || states[id] !== state) return
            state.page++
            state.pending = mergeResources(state.pending, result.items).filter(
              (item) => !state.items.some((existing) => existing.avid === item.avid)
            )
            state.sourceDone = !result.more
            if ((id === 'added' || id === 'random') && result.total != null)
              total.value = result.total
          }
          state.items = mergeResources(state.items, state.pending.splice(0, PAGE_SIZE))
          state.done = state.sourceDone && !state.pending.length
          state.loaded = true
        } catch (error) {
          if (generation === requestGeneration)
            state.error = error.message || '無法載入作品，請重試'
        } finally {
          if (generation === requestGeneration) state.loading = false
          await nextTick()
          if (
            states[id] === state &&
            generation === requestGeneration &&
            !stopped &&
            active.value === id &&
            !state.error &&
            !state.done &&
            nearEnd()
          )
            void load()
        }
      }
      const refreshPhase = ref('idle')
      const refreshToast = useToast()
      const refreshSettings = useSettings()
      let refreshVersion = 0,
        refreshAnimation = null
      const framesReady = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      async function animateList(element, frames, duration) {
        if (!element?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        refreshAnimation = element.animate(frames, {
          duration,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'forwards',
        })
        try {
          await refreshAnimation.finished
        } catch {
          /* Tab changes cancel presentation. */
        }
      }
      async function refreshRandom() {
        if (refreshPhase.value !== 'idle') return
        const version = ++refreshVersion,
          session = generation
        const valid = () =>
          !stopped &&
          version === refreshVersion &&
          generation === session &&
          active.value === 'random'
        const nextFeed = makeRandomFeed()
        const fresh = { ...createFeedState(), pending: [], sourceDone: false }
        const element = root.value?.querySelector('#home-feed-list')
        refreshPhase.value = 'preloading'
        try {
          while (fresh.pending.length < PAGE_SIZE && !fresh.sourceDone) {
            const result = await nextFeed()
            if (!valid()) return
            fresh.pending = mergeResources(fresh.pending, result.items)
            fresh.sourceDone = !result.more
          }
          fresh.items = fresh.pending.splice(0, PAGE_SIZE)
          fresh.done = fresh.sourceDone && !fresh.pending.length
          fresh.loaded = true
          const visible = fresh.items.slice(0, 2)
          await Promise.all(
            visible.map(async (item) => {
              const urls =
                item.feedType === 'x'
                  ? item.has_cover
                    ? [xVideoApi.coverUrl(item.id)]
                    : []
                  : [
                      resourceApi.getCoverUrl(item.avid, 'large'),
                      resourceApi.getCoverUrl(item.avid, 'small'),
                    ]
              const cast =
                item.feedType === 'x'
                  ? []
                  : await Promise.race([
                      loadCast(item),
                      new Promise((resolve) => setTimeout(() => resolve([]), 3500)),
                    ])
              if (refreshSettings.showActorAvatar)
                urls.push(
                  ...cast
                    .filter((actor) => actor.id)
                    .map((actor) => actorApi.getAvatarUrl(actor.id))
                )
              await preloadImages(urls)
            })
          )
          if (!valid()) return
          refreshPhase.value = 'transitioning-out'
          await animateList(element, [{ opacity: 1 }, { opacity: 0 }], 150)
          if (!valid()) return
          refreshPhase.value = 'swapping'
          randomFeed = nextFeed
          states.random = fresh
          await nextTick()
          scrollTo(0)
          await framesReady()
          if (!valid()) return
          refreshAnimation?.cancel()
          refreshPhase.value = 'transitioning-in'
          await animateList(
            element,
            [
              { opacity: 0, transform: 'translateY(6px)' },
              { opacity: 1, transform: 'translateY(0)' },
            ],
            240
          )
        } catch (error) {
          if (valid()) refreshToast.error(error.message || '刷新失敗，已保留原清單')
        } finally {
          if (version === refreshVersion) {
            refreshAnimation?.cancel()
            refreshAnimation = null
            refreshPhase.value = 'idle'
          }
        }
      }
      async function select(id) {
        if (id === active.value) return
        refreshVersion++
        refreshAnimation?.cancel()
        refreshPhase.value = 'idle'
        remember()
        active.value = id
        await nextTick()
        scrollTo(states[id].scroll)
        if (!states[id].loaded) void load()
      }
      onMounted(async () => {
        scrollTarget = root.value.parentElement
        while (scrollTarget && !/(auto|scroll)/.test(getComputedStyle(scrollTarget).overflowY))
          scrollTarget = scrollTarget.parentElement
        scrollTarget ||= window
        backTop = root.value.querySelector('.home-feed-back-top')
        scrollTarget.addEventListener('scroll', updateScrollChrome, { passive: true })
        updateScrollChrome()
        observer = new IntersectionObserver(
          async (entries) => {
            await nextTick()
            if (entries.some((entry) => entry.isIntersecting) && !current.value.error && nearEnd())
              void load()
          },
          { root: scrollTarget === window ? null : scrollTarget, rootMargin: '500px' }
        )
        observer.observe(sentinel.value)
        await nextTick()
        scrollFrame = requestAnimationFrame(() => scrollTo(current.value.scroll))
        if (!current.value.loaded) void load()
        if (total.value == null && active.value !== 'added' && active.value !== 'random') {
          resourceApi
            .getList({ page: 1, page_size: 1 })
            .then((response) => {
              total.value = response.pagination?.total ?? null
            })
            .catch(() => {})
        }
      })
      onBeforeUnmount(() => {
        refreshVersion++
        refreshAnimation?.cancel()
        remember()
        scrollTarget?.removeEventListener('scroll', updateScrollChrome)
        stopped = true
        observer?.disconnect()
        cancelAnimationFrame(scrollFrame)
      })
      // Each mount owns its cancellation flag; cached data remains shared across visits.
      stopped = false
      return () =>
        h('div', { ref: root, class: 'home-feed-layout' }, [
          h('section', { class: 'home-feed-main', 'aria-label': '首頁影片資訊流' }, [
            h('header', { class: 'home-feed-top' }, [
              h(
                'div',
                { class: 'home-feed-tabs', role: 'tablist', 'aria-label': '影片篩選' },
                tabs.map((tab) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'tab',
                      id: `feed-tab-${tab.id}`,
                      'aria-controls': 'home-feed-list',
                      'aria-selected': active.value === tab.id,
                      onClick: () => select(tab.id),
                      onDblclick: tab.id === 'random' ? refreshRandom : undefined,
                      title: tab.id === 'random' ? '雙擊重新隨機推薦' : undefined,
                      onKeydown: (event) => {
                        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                        event.preventDefault()
                        const index = tabs.findIndex((item) => item.id === active.value)
                        const next =
                          event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? tabs.length - 1
                              : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) %
                                tabs.length
                        void select(tabs[next].id)
                        document.getElementById(`feed-tab-${tabs[next].id}`)?.focus()
                      },
                      tabIndex: active.value === tab.id ? 0 : -1,
                    },
                    tab.label
                  )
                )
              ),
            ]),
            h(
              'div',
              {
                id: 'home-feed-list',
                role: 'tabpanel',
                'aria-labelledby': `feed-tab-${active.value}`,
                'aria-busy': current.value.loading || refreshPhase.value !== 'idle',
                class: 'home-feed-list',
                'data-refresh-phase': refreshPhase.value,
                key: active.value,
              },
              current.value.items.map((item) =>
                h(item.feedType === 'x' ? XVideoFeedPost : VideoFeedPost, {
                  key: item.avid,
                  resource: item,
                })
              )
            ),
            h('div', { ref: sentinel, class: 'home-feed-end', role: 'status' }, [
              current.value.error
                ? h('div', {}, [
                    h('p', {}, current.value.error),
                    h('button', { type: 'button', onClick: load }, '重新載入'),
                  ])
                : current.value.loading
                  ? '正在載入作品…'
                  : current.value.done
                    ? current.value.items.length
                      ? '已看完目前的作品'
                      : active.value === 'continue'
                        ? '還沒有未完成的觀看紀錄'
                        : active.value === 'favorite'
                          ? '喜愛或評為三星以上的作品會顯示在這裡'
                          : '資源庫還沒有作品'
                    : h('button', { type: 'button', onClick: load }, '載入更多'),
            ]),
          ]),
          h(
            'button',
            {
              type: 'button',
              class: 'home-feed-back-top',
              hidden: true,
              'aria-label': '回到頂端',
              onClick: () =>
                scrollTo(
                  0,
                  matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
                ),
            },
            [icon('M12 19V5m-6 6 6-6 6 6')]
          ),
          h('aside', { class: 'home-feed-right', 'aria-label': '影音庫資訊' }, [
            h('div', { class: 'home-feed-panel' }, [
              link('/resources', [
                icon('M21 21l-5-5M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16'),
                '搜尋資源庫',
              ]),
            ]),
            h('section', { class: 'home-feed-panel home-feed-greeting' }, [
              h('p', { class: 'home-feed-brand' }, 'N Y X I A'),
              h(
                'h2',
                {},
                new Date().getHours() < 11 ? '早安' : new Date().getHours() < 18 ? '午安' : '晚安'
              ),
              h('p', { class: 'home-feed-muted' }, '您的影音庫目前收藏'),
              h('p', {}, [
                h('strong', {}, total.value == null ? '—' : Number(total.value).toLocaleString()),
                ' 部作品',
              ]),
              link('/add', [icon('M12 5v14M5 12h14'), '新增資源'], 'home-feed-add'),
            ]),
            h('section', { class: 'home-feed-panel home-feed-tasks' }, [
              h('h2', {}, '任務中心'),
              h('div', { hidden: true }, [h(DownloadQueueMini)]),
              link(
                '/downloads',
                [
                  icon('M12 3v12m-4-4 4 4 4-4M5 17v4h14v-4'),
                  h('span', { class: 'home-feed-task-text' }, [
                    h('strong', {}, '下載佇列'),
                    h(
                      'span',
                      { class: 'home-feed-muted' },
                      tasks.activeCount + tasks.pendingCount
                        ? '下載及等待中的任務'
                        : '沒有進行中的任務'
                    ),
                  ]),
                  h(
                    'span',
                    { class: 'home-feed-task-count' },
                    String(tasks.activeCount + tasks.pendingCount)
                  ),
                  icon('m9 5 7 7-7 7'),
                ],
                'home-feed-task-row'
              ),
              h(
                'button',
                { type: 'button', class: 'home-feed-task-row', onClick: () => queue.openTheater() },
                [
                  icon('M4 5h16v14H4zM10 9l5 3-5 3z'),
                  h('span', { class: 'home-feed-task-text' }, [
                    h('strong', {}, '播放佇列'),
                    h(
                      'span',
                      { class: 'home-feed-muted' },
                      queue.count ? '等待播放' : '尚未加入影片'
                    ),
                  ]),
                  h('span', { class: 'home-feed-task-count' }, String(queue.count)),
                  icon('m9 5 7 7-7 7'),
                ]
              ),
            ]),
          ]),
        ])
    },
  }
}
