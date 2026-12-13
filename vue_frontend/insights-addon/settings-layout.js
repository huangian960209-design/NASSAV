import {
  renderSettingsChoiceCard,
  renderSettingsEmptyState,
  renderSettingsPageHeader,
  renderSettingsPathRow,
  renderSettingsRow,
  renderSettingsSection,
  renderSettingsStatCard,
} from './settings-ui.js'

const NAV_ICON_PATHS = {
  general: [
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ],
  'desktop-window': ['M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5z', 'M8 21h8M12 17v4'],
  'focus-training': ['M12 22a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
  bookmarklet: ['M6 4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v17l-6-3.5L6 21V4z'],
  extensions: [
    'M11 4a2 2 0 1 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1a2 2 0 1 0 0 4h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-1a2 2 0 1 0-4 0v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-3a1 1 0 0 0-1-1H4a2 2 0 1 1 0-4h1a1 1 0 0 0 1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 0 1-1V4z',
  ],
  extension: [
    'M11 4a2 2 0 1 1 4 0v1a1 1 0 0 0 1 1h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1a2 2 0 1 0 0 4h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-1a2 2 0 1 0-4 0v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-3a1 1 0 0 0-1-1H4a2 2 0 1 1 0-4h1a1 1 0 0 0 1-1V7a1 1 0 0 1 1-1h3a1 1 0 0 0 1-1V4z',
  ],
  cookies: [
    'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    'M9.5 12a1 1 0 1 0 0 .01M14.5 10.5a1 1 0 1 0 0 .01M13 15a1 1 0 1 0 0 .01',
  ],
  storage: [
    'M4 6c0 1.66 3.58 3 8 3s8-1.34 8-3-3.58-3-8-3-8 1.34-8 3z',
    'M4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6',
    'M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3',
  ],
  'remote-access': ['M8 4h8v6H8zM4 17h4v4H4zm12 0h4v4h-4zM12 10v4M6 17v-3h12v3'],
}

const DEFAULT_NAV_ICON = [
  'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
]

const NAV_GROUPS = [
  { label: '偏好設定', ids: new Set(['general', 'desktop-window', 'focus-training']) },
  { label: '工具與整合', ids: new Set(['bookmarklet', 'extensions', 'extension', 'cookies']) },
  { label: '系統管理', ids: new Set(['storage', 'remote-access']) },
]

function renderSvgPaths(h, paths, size = 18, className = '') {
  return h(
    'svg',
    {
      width: size,
      height: size,
      class: className,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.75',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    paths.map((d) => h('path', { d }))
  )
}

function renderSunIcon(h) {
  return h(
    'svg',
    {
      width: 15,
      height: 15,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.8',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    [
      h('circle', { cx: 12, cy: 12, r: 4 }),
      h('path', {
        d: 'M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41',
      }),
    ]
  )
}

function renderMoonIcon(h) {
  return renderSvgPaths(h, ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'], 15)
}

function renderSwitch(h, { checked, disabled = false, label, onClick }) {
  return h(
    'button',
    {
      type: 'button',
      role: 'switch',
      class: 'nyxia-switch',
      disabled,
      'aria-checked': String(Boolean(checked)),
      'aria-label': label,
      'data-liquid-glass': 'off',
      onClick,
    },
    [h('span', { class: 'nyxia-switch-thumb' })]
  )
}

export function createSettingsSidebarMenu({ h }) {
  return function setupSettingsSidebarMenu(props, { emit }) {
    return () => {
      const items = props.items || []
      const knownIds = new Set(NAV_GROUPS.flatMap((group) => [...group.ids]))
      const grouped = NAV_GROUPS.map((group, idx) => ({
        label: group.label,
        items: items.filter((item) =>
          idx === NAV_GROUPS.length - 1
            ? group.ids.has(item.id) || !knownIds.has(item.id)
            : group.ids.has(item.id)
        ),
      })).filter((group) => group.items.length > 0)

      return h(
        'nav',
        { class: 'nyxia-settings-nav', 'aria-label': '系統設定導覽' },
        grouped.map((group) =>
          h('div', { key: group.label, class: 'nyxia-settings-nav-group' }, [
            h('div', { class: 'nyxia-settings-nav-group-label' }, group.label),
            h(
              'div',
              { class: 'nyxia-settings-nav-group-items' },
              group.items.map((item) => {
                const isActive = props.activeId === item.id
                return h(
                  'button',
                  {
                    key: item.id,
                    type: 'button',
                    class: ['settings-nav-item', isActive ? 'active' : ''],
                    'aria-current': isActive ? 'page' : undefined,
                    'data-liquid-glass': 'off',
                    onClick: () => emit('select', item.id),
                  },
                  [
                    renderSvgPaths(
                      h,
                      NAV_ICON_PATHS[item.id] || DEFAULT_NAV_ICON,
                      18,
                      'nyxia-settings-nav-icon'
                    ),
                    h('span', { class: 'nyxia-settings-nav-label' }, item.name),
                  ]
                )
              })
            ),
          ])
        )
      )
    }
  }
}

export function createGeneralSettingsPanel({ h, CustomSelect }) {
  const actorLanguageOptions = [
    { value: 'ja', label: '日文' },
    { value: 'zh', label: '中文' },
  ]

  return function setupGeneralSettingsPanel(props, { emit }) {
    return () => {
      const settings = props.settings
      const fontOptions = (props.availableFonts || []).map((font) => ({
        value: font.value,
        label: `${font.label}${font.isDefault ? '（預設）' : ''}`,
      }))

      return h('div', { class: 'nyxia-general-settings nyxia-settings-stack' }, [
        renderSettingsPageHeader(h, {
          title: '通用設定',
          description: '外觀、顯示偏好與帳號管理',
        }),

        renderSettingsSection(h, { title: '外觀與字型' }, [
          renderSettingsRow(h, {
            title: '主題模式',
            description: '切換深色模式或淺色模式',
            control: h(
              'div',
              { class: 'nyxia-segmented-control', role: 'radiogroup', 'aria-label': '主題模式' },
              [
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'nyxia-segmented-btn',
                    'aria-pressed': String(settings.colorMode === 'light'),
                    onClick: () => {
                      settings.colorMode = 'light'
                    },
                  },
                  [renderSunIcon(h), h('span', {}, '淺色')]
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'nyxia-segmented-btn',
                    'aria-pressed': String(settings.colorMode === 'dark'),
                    onClick: () => {
                      settings.colorMode = 'dark'
                    },
                  },
                  [renderMoonIcon(h), h('span', {}, '深色')]
                ),
              ]
            ),
          }),
          renderSettingsRow(h, {
            title: '系統字型',
            description: '選擇應用的全域字型樣式',
            control: h(CustomSelect, {
              'model-value': props.previewFont,
              options: fontOptions,
              'onUpdate:modelValue': (val) => emit('update:previewFont', val),
            }),
          }),
          h('div', { class: 'nyxia-font-preview-wrap' }, [
            h('div', { class: 'nyxia-font-preview-label' }, '字型預覽'),
            h(
              'div',
              {
                class: 'nyxia-font-preview',
                style: {
                  fontFamily: `'${props.previewFont}', 'Mplus2', -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB', Roboto, 'Noto Sans CJK', sans-serif`,
                },
              },
              [
                h('p', { class: 'nyxia-font-preview-line' }, '中文 · 享受每一刻的美好'),
                h('p', { class: 'nyxia-font-preview-line' }, '日本語 · 美しい日々'),
                h('p', { class: 'nyxia-font-preview-line' }, 'English · 0123456789'),
              ]
            ),
          ]),
        ]),

        renderSettingsSection(h, { title: '內容顯示' }, [
          renderSettingsRow(h, {
            title: '顯示女優頭像',
            description: '在列表與詳情頁顯示女優頭像圖片',
            control: renderSwitch(h, {
              checked: settings.showActorAvatar,
              label: '顯示女優頭像',
              onClick: () => {
                settings.showActorAvatar = !settings.showActorAvatar
              },
            }),
          }),
          renderSettingsRow(h, {
            title: '女優名字',
            description: '選擇演員庫與詳情頁顯示日文名或中文名',
            control: h(CustomSelect, {
              'model-value': settings.actorNameLanguage,
              options: actorLanguageOptions,
              'onUpdate:modelValue': (val) => {
                settings.actorNameLanguage = val
              },
            }),
          }),
          renderSettingsRow(h, {
            title: '標題顯示欄位',
            description: '選擇在資源列表中顯示的標題類型',
            control: h(CustomSelect, {
              'model-value': settings.displayTitle,
              options: props.displayTitleOptions,
              'onUpdate:modelValue': (val) => {
                settings.displayTitle = val
              },
            }),
          }),
          renderSettingsRow(h, {
            title: '搜尋結果展示樣式',
            description: '控制推薦頁搜尋結果使用標準網格還是兩列瀑布流',
            control: h(CustomSelect, {
              'model-value': settings.searchResultDisplayStyle,
              options: props.searchResultDisplayOptions,
              'onUpdate:modelValue': (val) => {
                settings.searchResultDisplayStyle = val
              },
            }),
          }),
        ]),

        renderSettingsSection(h, { title: '播放偏好' }, [
          renderSettingsRow(h, {
            title: '精華長度',
            description: '隨機播放每段精華的播放長度',
            control: h(CustomSelect, {
              'model-value': settings.reelHighlightSeconds,
              options: props.reelHighlightOptions,
              'onUpdate:modelValue': (val) => {
                settings.reelHighlightSeconds = val
              },
            }),
          }),
        ]),

        h('div', { class: 'nyxia-settings-save-bar' }, [
          h(
            'button',
            {
              type: 'button',
              class: 'nyxia-settings-save-btn',
              onClick: () => emit('save'),
            },
            '儲存設定'
          ),
        ]),
      ])
    }
  }
}

export function createDesktopWindowPanel({
  h,
  ref,
  computed,
  onMounted,
  useDesktopWindowStore,
  storeToRefs,
  useToast,
  getLanAccess,
  setLanAccess,
  restartApp,
  canRestart,
  ConfirmDialog,
  QrCodeDialog,
}) {
  return function setupDesktopWindowPanel() {
    const windowStore = useDesktopWindowStore()
    const toast = useToast()
    const { borderless, fullscreen, busy } = storeToRefs(windowStore)
    const lanState = ref(null)
    const lanSaving = ref(false)
    const showRestartConfirm = ref(false)
    const showQrDialog = ref(false)
    const activeQrUrl = ref('')
    const lanEnabled = computed(() =>
      lanState.value ? (lanState.value.saved ?? lanState.value.active) : false
    )

    onMounted(async () => {
      lanState.value = await getLanAccess()
    })

    async function toggleLan() {
      if (!lanState.value || lanSaving.value) return
      lanSaving.value = true
      try {
        lanState.value = await setLanAccess(!lanEnabled.value)
      } catch {
        toast.error('無法儲存區域網路設定')
      } finally {
        lanSaving.value = false
      }
    }

    async function copyUrl(url) {
      try {
        await navigator.clipboard.writeText(url)
        toast.success('已複製連線網址')
      } catch {
        toast.error('無法複製網址')
      }
    }

    function openQr(url) {
      activeQrUrl.value = url
      showQrDialog.value = true
    }

    async function handleRestart() {
      showRestartConfirm.value = false
      toast.info('正在關閉服務並重新啟動…', 8000)
      try {
        await restartApp()
      } catch {
        toast.error('重新啟動失敗，請重試')
      }
    }

    return () => {
      const lan = lanState.value
      const lanStatusText = lan?.restartRequired
        ? '已記住這個選擇。重新啟動 Nyxia 後才會開始或停止區域網路接聽。'
        : lan?.active
          ? '目前已對區域網路開放。手機與這台電腦須在同一個私人網路。'
          : '目前只接受這台電腦自己的連線。'

      return h('div', { class: 'nyxia-settings-stack' }, [
        renderSettingsPageHeader(h, {
          title: '桌面視窗',
          description: '管理桌面程式外觀與區域網路連線，設定保存在本機，登入後立即生效。',
        }),

        renderSettingsSection(h, { title: '視窗外觀' }, [
          renderSettingsRow(h, {
            title: '無邊框',
            description: '隱藏系統標題列並合併導覽列，可拖曳頂部導覽列移動視窗。',
            control: renderSwitch(h, {
              checked: borderless.value,
              disabled: busy.value,
              label: '無邊框',
              onClick: () => windowStore.setBorderless(!borderless.value),
            }),
          }),
          renderSettingsRow(h, {
            title: '全螢幕',
            description: '以系統全螢幕顯示（含工作列）。按 Esc 可退出，退出後開關會同步更新。',
            control: renderSwitch(h, {
              checked: fullscreen.value,
              disabled: busy.value,
              label: '全螢幕',
              onClick: () => windowStore.setFullscreen(!fullscreen.value),
            }),
          }),
        ]),

        lan
          ? renderSettingsSection(h, { title: '區域網路存取' }, [
              renderSettingsRow(h, {
                title: '開放區域網路連線',
                description: '讓同一 Wi-Fi 的手機或平板開啟 Nyxia。API 仍只聽本機，影片需要登入。',
                control: renderSwitch(h, {
                  checked: lanEnabled.value,
                  disabled: lanSaving.value,
                  label: '開放區域網路連線',
                  onClick: toggleLan,
                }),
              }),
              h('div', { class: 'nyxia-lan-status-box' }, [
                h('p', { class: 'nyxia-lan-status-text' }, lanStatusText),
                lan.urls?.length
                  ? h(
                      'ul',
                      { class: 'nyxia-lan-list' },
                      lan.urls.map((url) =>
                        h('li', { key: url, class: 'nyxia-lan-item' }, [
                          h('span', { class: 'nyxia-lan-url' }, url),
                          h('div', { class: 'nyxia-lan-actions' }, [
                            h(
                              'button',
                              {
                                type: 'button',
                                class: 'nyxia-action-btn',
                                'aria-label': `顯示 ${url} 的 QR Code`,
                                onClick: () => openQr(url),
                              },
                              [
                                renderSvgPaths(
                                  h,
                                  [
                                    'M3 3h6v6H3V3zm12 0h6v6h-6V3zM3 15h6v6H3v-6zm12 0h2v2h-2v-2zm4 0h2v2h-2v-2zm-4 4h2v2h-2v-2zm4 0h2v2h-2v-2z',
                                  ],
                                  15
                                ),
                                h('span', {}, '掃碼'),
                              ]
                            ),
                            h(
                              'button',
                              {
                                type: 'button',
                                class: 'nyxia-action-btn',
                                onClick: () => copyUrl(url),
                              },
                              '複製'
                            ),
                          ]),
                        ])
                      )
                    )
                  : h(
                      'p',
                      { class: 'nyxia-lan-empty' },
                      '找不到私人 IPv4。請先連上區域網路，再重新開啟這個設定頁。'
                    ),
                h(
                  'p',
                  { class: 'nyxia-lan-note' },
                  '僅允許私人區域網路連線；Windows 防火牆若擋下連線，只對私人設定檔放行 TCP 9780，勿轉發至網際網路。'
                ),
                lan.restartRequired && canRestart()
                  ? h('div', { class: 'nyxia-lan-restart' }, [
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'nyxia-primary-btn',
                          onClick: () => {
                            showRestartConfirm.value = true
                          },
                        },
                        '重新啟動以套用'
                      ),
                    ])
                  : null,
              ]),
            ])
          : null,

        h(ConfirmDialog, {
          show: showRestartConfirm.value,
          'onUpdate:show': (val) => {
            showRestartConfirm.value = val
          },
          title: '重新啟動 Nyxia',
          message:
            '會關閉視窗與背景服務（包含 API、Workers 與 Redis），然後重新啟動整個程式。進行中的下載與播放會中斷。',
          'confirm-text': '重新啟動',
          'cancel-text': '取消',
          type: 'warning',
          onConfirm: handleRestart,
        }),
        h(QrCodeDialog, {
          show: showQrDialog.value,
          'onUpdate:show': (val) => {
            showQrDialog.value = val
          },
          url: activeQrUrl.value,
        }),
      ])
    }
  }
}

export function createFocusTrainingPanel({
  h,
  useFocusTrainingStore,
  storeToRefs,
  formatDuration,
  TrainingResult,
  TrainingSetup,
  TrainingHistory,
}) {
  return function setupFocusTrainingPanel() {
    const store = useFocusTrainingStore()
    const { activeSession, history, latestResult, settings, todaySummary } = storeToRefs(store)

    return () => {
      const summary = todaySummary.value
      const avgError =
        summary.averagePerceptionError === null ? '—' : formatDuration(summary.averagePerceptionError)

      return h('div', { class: 'nyxia-settings-stack' }, [
        renderSettingsPageHeader(h, {
          title: '時間訓練',
          description: '訓練並追蹤你的主觀時間感知能力。訓練開始後 Mini Window 會浮於頁面上方。',
        }),

        h('section', { class: 'nyxia-stat-grid' }, [
          renderSettingsStatCard(h, { label: '今日訓練', value: `${summary.sessionCount} 次` }),
          renderSettingsStatCard(h, {
            label: '累計時間',
            value: formatDuration(summary.totalDuration),
          }),
          renderSettingsStatCard(h, { label: '平均誤差', value: avgError }),
        ]),

        activeSession.value
          ? renderSettingsSection(h, { title: '訓練進行中' }, [
              h(
                'p',
                { class: 'nyxia-settings-card-desc' },
                '真實時間與進度已隱藏，切換分頁或視窗會記錄為一次中斷。'
              ),
              h('div', { class: 'nyxia-training-active-actions' }, [
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'nyxia-primary-btn',
                    onClick: () => store.endSessionEarly(),
                  },
                  '結束 Session'
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'nyxia-action-btn',
                    onClick: () => store.cancelSession(),
                  },
                  '取消 Session'
                ),
              ]),
            ])
          : latestResult.value
            ? h(TrainingResult, {
                embedded: '',
                session: latestResult.value,
                'delayed-feedback': settings.value.delayedFeedback,
                onDismiss: store.dismissResult,
              })
            : h(TrainingSetup, {
                embedded: '',
                settings: settings.value,
                onUpdate: (patch) => store.updateSettings(patch),
                onStart: () => store.startSession(settings.value.mode),
              }),

        h(TrainingHistory, {
          embedded: '',
          sessions: history.value,
        }),
      ])
    }
  }
}

export function createTrainingSetup({ h, computed, perceivedRateRange }) {
  const MODE_CARDS = [
    {
      value: 'hidden',
      title: '隱藏時間',
      subtitle: 'Hidden Time',
      description: '完全隱藏時間，直到訓練結束',
      icon: ['M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94', 'M1 1l22 22'],
    },
    {
      value: 'distorted',
      title: '扭曲時鐘',
      subtitle: 'Distorted Clock',
      description: '顯示扭曲的時間流逝速度',
      icon: ['M12 22a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
    },
    {
      value: 'estimation',
      title: '時間估測',
      subtitle: 'Time Estimation',
      description: '自行判斷目標時間是否到達',
      icon: ['M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4'],
    },
    {
      value: 'random',
      title: '隨機訓練',
      subtitle: 'Random Session',
      description: '系統隨機選擇訓練時長',
      icon: ['M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5'],
    },
  ]

  function clampMinutes(value, min, max) {
    const num = Number(value)
    return Number.isFinite(num) ? Math.min(max, Math.max(min, num)) : min
  }

  return function setupTrainingSetup(props, { emit }) {
    const durationMinutes = computed({
      get: () => props.settings.durationMinutes,
      set: (val) => emit('update', { durationMinutes: clampMinutes(val, 1, 180) }),
    })

    const rateRange = computed(() =>
      perceivedRateRange(props.settings.perceivedRate, props.settings.perceivedRateJitter)
    )

    return () => {
      const settings = props.settings
      return renderSettingsSection(h, { title: '建立訓練' }, [
        settings.mode !== 'random'
          ? h('div', { class: 'nyxia-training-block' }, [
              h('label', { for: 'training-duration', class: 'nyxia-training-label' }, '目標時間'),
              h('div', { class: 'nyxia-training-duration-row' }, [
                h('div', { class: 'nyxia-training-input-group' }, [
                  h('input', {
                    id: 'training-duration',
                    type: 'number',
                    min: 1,
                    max: 180,
                    value: durationMinutes.value,
                    class: 'nyxia-settings-input nyxia-settings-input--sm',
                    onInput: (event) => {
                      durationMinutes.value = Number(event.target.value)
                    },
                  }),
                  h('span', { class: 'nyxia-training-unit' }, '分鐘（1–180）'),
                ]),
                h(
                  'div',
                  { class: 'nyxia-training-presets' },
                  [10, 20, 30, 45, 60].map((minutes) =>
                    h(
                      'button',
                      {
                        key: minutes,
                        type: 'button',
                        class: [
                          'nyxia-preset-btn',
                          Number(settings.durationMinutes) === minutes ? 'is-active' : '',
                        ],
                        onClick: () => emit('update', { durationMinutes: minutes }),
                      },
                      `${minutes} min`
                    )
                  )
                ),
              ]),
            ])
          : h('div', { class: 'nyxia-training-block nyxia-training-random-grid' }, [
              h('label', { class: 'nyxia-training-field' }, [
                h('span', { class: 'nyxia-training-label' }, '最短時間（分鐘）'),
                h('input', {
                  type: 'number',
                  min: 1,
                  max: 180,
                  value: settings.randomMinimumMinutes,
                  class: 'nyxia-settings-input',
                  onChange: (event) =>
                    emit('update', {
                      randomMinimumMinutes: clampMinutes(
                        Number(event.target.value),
                        1,
                        settings.randomMaximumMinutes
                      ),
                    }),
                }),
              ]),
              h('label', { class: 'nyxia-training-field' }, [
                h('span', { class: 'nyxia-training-label' }, '最長時間（分鐘）'),
                h('input', {
                  type: 'number',
                  min: 1,
                  max: 180,
                  value: settings.randomMaximumMinutes,
                  class: 'nyxia-settings-input',
                  onChange: (event) =>
                    emit('update', {
                      randomMaximumMinutes: clampMinutes(
                        Number(event.target.value),
                        settings.randomMinimumMinutes,
                        180
                      ),
                    }),
                }),
              ]),
            ]),

        h('div', { class: 'nyxia-training-block' }, [
          h('div', { class: 'nyxia-training-label' }, '訓練模式'),
          h(
            'div',
            { class: 'nyxia-choice-grid' },
            MODE_CARDS.map((card) =>
              renderSettingsChoiceCard(h, {
                key: card.value,
                icon: renderSvgPaths(h, card.icon, 16),
                title: card.title,
                subtitle: card.subtitle,
                description: card.description,
                selected: settings.mode === card.value,
                onClick: () => emit('update', { mode: card.value }),
              })
            )
          ),
        ]),

        settings.mode === 'distorted'
          ? h('div', { class: 'nyxia-training-subpanel' }, [
              h(
                'p',
                { class: 'nyxia-training-label' },
                settings.randomPerceivedRate
                  ? `感知流速：隨機（${rateRange.value.min.toFixed(2)}×–${rateRange.value.max.toFixed(2)}×）`
                  : `感知流速：${settings.perceivedRate.toFixed(2)}×`
              ),
              h('input', {
                type: 'range',
                min: 0.25,
                max: 1,
                step: 0.05,
                value: settings.perceivedRate,
                class: 'nyxia-range-input',
                onInput: (event) => emit('update', { perceivedRate: Number(event.target.value) }),
              }),
              h('label', { class: 'nyxia-checkbox-row' }, [
                h('input', {
                  type: 'checkbox',
                  checked: settings.randomPerceivedRate,
                  onChange: (event) =>
                    emit('update', { randomPerceivedRate: event.target.checked }),
                }),
                h('span', {}, '隨機倍數（開始時在範圍內抽樣，不顯示精確倍率）'),
              ]),
              settings.randomPerceivedRate
                ? h('label', { class: 'nyxia-training-field' }, [
                    h(
                      'span',
                      { class: 'nyxia-training-subnote' },
                      `隨機幅度 ±${settings.perceivedRateJitter.toFixed(2)}`
                    ),
                    h('input', {
                      type: 'range',
                      min: 0.05,
                      max: 0.35,
                      step: 0.05,
                      value: settings.perceivedRateJitter,
                      class: 'nyxia-range-input',
                      onInput: (event) =>
                        emit('update', { perceivedRateJitter: Number(event.target.value) }),
                    }),
                  ])
                : null,
              h(
                'p',
                { class: 'nyxia-training-subnote' },
                '畫面顯示的是感知時間，不可用於行程、鬧鐘或截止時間。'
              ),
            ])
          : null,

        h('div', { class: 'nyxia-training-footer' }, [
          h('div', { class: 'nyxia-training-options' }, [
            h('label', { class: 'nyxia-checkbox-row' }, [
              h('input', {
                type: 'checkbox',
                checked: settings.delayedFeedback,
                onChange: (event) => emit('update', { delayedFeedback: event.target.checked }),
              }),
              h('span', {}, '延遲回饋'),
            ]),
            h('label', { class: 'nyxia-checkbox-row' }, [
              h('input', {
                type: 'checkbox',
                checked: settings.deepFocus,
                onChange: (event) => emit('update', { deepFocus: event.target.checked }),
              }),
              h('span', {}, '深度專注'),
            ]),
          ]),
          h(
            'button',
            {
              type: 'button',
              class: 'nyxia-primary-btn nyxia-training-start-btn',
              onClick: () => emit('start'),
            },
            '開始訓練'
          ),
        ]),
      ])
    }
  }
}

export function createTrainingHistory({ h, formatDuration, formatSignedDuration }) {
  const MODE_LABELS = {
    hidden: '隱藏時間',
    distorted: '扭曲時鐘',
    estimation: '時間估測',
    random: '隨機訓練',
  }

  return function setupTrainingHistory(props) {
    function formatDiff(session) {
      if (session.actualDuration === undefined || session.subjectiveEstimate === undefined) {
        return '—'
      }
      return formatSignedDuration(session.actualDuration - session.subjectiveEstimate)
    }

    return () => {
      const sessions = props.sessions || []
      return renderSettingsSection(
        h,
        {
          title: '近期紀錄',
          action: h('span', { class: 'nyxia-count-pill' }, `${sessions.length} Sessions`),
        },
        [
          sessions.length
            ? h(
                'div',
                { class: 'nyxia-history-list' },
                sessions.slice(0, 20).map((session) =>
                  h('article', { key: session.id, class: 'nyxia-history-row' }, [
                    h('div', { class: 'nyxia-history-main' }, [
                      h('div', { class: 'nyxia-history-mode' }, MODE_LABELS[session.mode] || session.mode),
                      h(
                        'div',
                        { class: 'nyxia-history-time' },
                        new Date(session.startTime).toLocaleString('zh-TW')
                      ),
                    ]),
                    h('div', { class: 'nyxia-history-metric' }, [
                      h('span', { class: 'nyxia-history-metric-label' }, '實際'),
                      h(
                        'span',
                        { class: 'nyxia-history-metric-val' },
                        formatDuration(session.actualDuration ?? 0)
                      ),
                    ]),
                    h('div', { class: 'nyxia-history-metric' }, [
                      h('span', { class: 'nyxia-history-metric-label' }, '誤差'),
                      h('span', { class: 'nyxia-history-metric-val' }, formatDiff(session)),
                    ]),
                    h('div', { class: 'nyxia-history-metric' }, [
                      h('span', { class: 'nyxia-history-metric-label' }, '比例 / 中斷'),
                      h(
                        'span',
                        { class: 'nyxia-history-metric-val' },
                        `${session.perceptionRatio === undefined ? '—' : `${session.perceptionRatio.toFixed(2)}×`} / ${session.interruptions}`
                      ),
                    ]),
                  ])
                )
              )
            : renderSettingsEmptyState(h, { text: '尚未完成任何訓練' }),
        ]
      )
    }
  }
}

export function createBookmarkletPanel({ h, ref, computed, buildBookmarkletHref, brandIcon }) {
  return function setupBookmarkletPanel(props) {
    const customOrigin = ref('')
    const copyFeedback = ref('')

    const resolvedOrigin = computed(() => {
      const trimmed = customOrigin.value.trim().replace(/\/$/, '')
      if (trimmed) return trimmed
      const fallback = String(props.appOrigin || '').replace(/\/$/, '')
      return fallback || (typeof window !== 'undefined' ? window.location.origin : '')
    })

    const bookmarkletHref = computed(() =>
      resolvedOrigin.value ? buildBookmarkletHref(resolvedOrigin.value) : ''
    )

    async function copyBookmarklet() {
      if (!bookmarkletHref.value) return
      copyFeedback.value = ''
      try {
        await navigator.clipboard.writeText(bookmarkletHref.value)
        copyFeedback.value = '已複製書籤連結，請貼到瀏覽器書籤的「網址」欄位'
      } catch {
        copyFeedback.value = '無法寫入剪貼簿，請改為拖曳上方按鈕到書籤列'
      }
    }

    return () =>
      h('div', { class: 'nyxia-settings-stack' }, [
        renderSettingsPageHeader(h, {
          title: '書籤小工具',
          description: '透過瀏覽器書籤快速將外部影片或女優資料匯入 Nyxia。',
        }),

        renderSettingsSection(
          h,
          {
            title: '連線設定',
            description: '預設使用目前瀏覽的 Nyxia 網址；若透過反向代理或自訂網域開啟，請填入實際入口。',
          },
          [
            h('label', { for: 'bookmarklet-origin', class: 'nyxia-training-label' }, 'Nyxia 網址（選填）'),
            h('input', {
              id: 'bookmarklet-origin',
              type: 'url',
              value: customOrigin.value,
              placeholder: props.appOrigin || 'http://127.0.0.1:9780',
              class: 'nyxia-settings-input',
              onInput: (event) => {
                customOrigin.value = event.target.value
              },
            }),
            h('p', { class: 'nyxia-bookmarklet-target' }, [
              '目前書籤指向：',
              h('code', {}, `${resolvedOrigin.value || '—'}/add`),
            ]),
          ]
        ),

        renderSettingsSection(h, { title: '安裝書籤' }, [
          h('div', { class: 'nyxia-bookmark-bar-demo' }, [
            h('div', { class: 'nyxia-bookmark-bar-chrome' }, [
              h('span', { class: 'nyxia-bookmark-bar-label' }, '書籤列'),
              bookmarkletHref.value
                ? h(
                    'a',
                    {
                      href: bookmarkletHref.value,
                      draggable: 'true',
                      class: 'nyxia-bookmarklet-drag-pill',
                      onClick: (event) => event.preventDefault(),
                    },
                    [
                      brandIcon
                        ? h('img', {
                            src: brandIcon,
                            alt: '',
                            width: 18,
                            height: 18,
                            class: 'nyxia-bookmarklet-brand-img',
                          })
                        : null,
                      h('span', {}, '加入 Nyxia'),
                    ]
                  )
                : null,
              h('span', { class: 'nyxia-bookmark-bar-hint' }, '← 將按鈕拖曳至瀏覽器書籤列'),
            ]),
          ]),
          h('ol', { class: 'nyxia-bookmarklet-steps' }, [
            h('li', {}, '將上方「加入 Nyxia」按鈕拖曳至瀏覽器書籤列（或點擊下方按鈕複製連結）。'),
            h('li', {}, '開啟支援的外部影片站或 JavRate 女優詳情頁。'),
            h('li', {}, '點擊 Nyxia 書籤，自動開啟對應頁面並帶入資料。'),
          ]),
          h('div', { class: 'nyxia-bookmarklet-actions' }, [
            h(
              'button',
              {
                type: 'button',
                class: 'nyxia-action-btn',
                disabled: !bookmarkletHref.value,
                onClick: copyBookmarklet,
              },
              [
                renderSvgPaths(
                  h,
                  [
                    'M8 16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2m-6 12h8a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2z',
                  ],
                  16
                ),
                h('span', {}, '複製書籤連結'),
              ]
            ),
            copyFeedback.value ? h('span', { class: 'nyxia-bookmarklet-feedback' }, copyFeedback.value) : null,
          ]),
        ]),
      ])
  }
}

export function createStorageDataPanel({
  h,
  ref,
  computed,
  watch,
  onMounted,
  storageApi,
  useToast,
  useRoute,
  RouterLink,
  CustomSelect,
  ResourcePagination,
}) {
  return function setupStorageDataPanel() {
    const toast = useToast()
    const route = useRoute()
    const statsLoading = ref(true)
    const overview = ref(null)
    const videos = ref({ items: [], total: 0, page: 1, page_size: 50, pages: 1 })
    const page = ref(1)
    const pageSize = ref(50)
    const sortBy = ref('size_desc')

    const pathsLoading = ref(true)
    const videoDirDraft = ref('')
    const xvideoDirDraft = ref('')
    const savedPaths = ref(null)
    const savingVideoDir = ref(false)
    const savingXvideoDir = ref(false)
    const videoRestartNotice = ref(false)
    const xvideoSavedNotice = ref(false)
    const editingField = ref('')

    const sortOptions = [
      { value: 'size_desc', label: '依容量（大→小）' },
      { value: 'name_asc', label: '依番號（A→Z）' },
    ]

    async function loadPaths() {
      pathsLoading.value = true
      try {
        const res = await storageApi.getPaths()
        savedPaths.value = res.data ?? null
        if (savedPaths.value?.video_dir) videoDirDraft.value = savedPaths.value.video_dir
        if (savedPaths.value?.xvideo_dir) xvideoDirDraft.value = savedPaths.value.xvideo_dir
      } catch (err) {
        toast.error(err.message || '載入影片目錄設定失敗')
      } finally {
        pathsLoading.value = false
      }
    }

    async function loadStats() {
      statsLoading.value = true
      try {
        const res = await storageApi.getStats({
          page: page.value,
          page_size: pageSize.value,
          sort: sortBy.value,
        })
        overview.value = res.data?.overview ?? null
        videos.value = res.data?.videos ?? videos.value
        page.value = videos.value.page ?? page.value
      } catch (err) {
        toast.error(err.message || '載入儲存資料失敗')
      } finally {
        statsLoading.value = false
      }
    }

    async function saveVideoDir() {
      const next = videoDirDraft.value.trim()
      if (!next) {
        toast.error('請輸入影片下載目錄的絕對路徑')
        return
      }
      savingVideoDir.value = true
      videoRestartNotice.value = false
      try {
        const res = await storageApi.updatePaths({ video_dir: next })
        videoDirDraft.value = res.data?.video_dir ?? next
        videoRestartNotice.value = Boolean(res.data?.requires_restart)
        editingField.value = ''
        toast.success(res.message || '影片目錄已更新')
        await Promise.all([loadPaths(), loadStats()])
      } catch (err) {
        toast.error(err.message || '更新影片目錄失敗')
      } finally {
        savingVideoDir.value = false
      }
    }

    async function saveXvideoDir() {
      const next = xvideoDirDraft.value.trim()
      if (!next) {
        toast.error('請輸入 X 影片掃描目錄的絕對路徑')
        return
      }
      savingXvideoDir.value = true
      xvideoSavedNotice.value = false
      try {
        const res = await storageApi.updatePaths({ xvideo_dir: next })
        xvideoDirDraft.value = res.data?.xvideo_dir ?? next
        xvideoSavedNotice.value = true
        editingField.value = ''
        toast.success(res.message || 'X 影片掃描目錄已更新')
        await Promise.all([loadPaths(), loadStats()])
      } catch (err) {
        toast.error(err.message || '更新 X 影片掃描目錄失敗')
      } finally {
        savingXvideoDir.value = false
      }
    }

    async function copyPath(pathText) {
      if (!pathText) return
      try {
        await navigator.clipboard.writeText(pathText)
        toast.success('已複製路徑')
      } catch {
        toast.error('無法複製路徑')
      }
    }

    const capacitySummary = computed(() => {
      const ov = overview.value
      if (!ov) return null
      const videoGb = Number(ov.video_total_gb || 0)
      const xvideoGb = Number(ov.xvideo_total_gb || 0)
      const otherGb = Number(ov.other_total_gb ?? ov.total_gb ?? 0)
      const totalGb = videoGb + xvideoGb + otherGb
      const safeTotal = totalGb > 0 ? totalGb : 1
      return {
        totalGb: totalGb.toFixed(2),
        items: [
          {
            key: 'video',
            label: '影片',
            gb: videoGb.toFixed(2),
            count: ov.video_file_count ?? 0,
            pct: Math.round((videoGb / safeTotal) * 1000) / 10,
          },
          {
            key: 'xvideo',
            label: 'X 影片',
            gb: xvideoGb.toFixed(2),
            count: ov.xvideo_file_count ?? 0,
            pct: Math.round((xvideoGb / safeTotal) * 1000) / 10,
          },
          {
            key: 'other',
            label: '封面與其他資源',
            gb: otherGb.toFixed(2),
            count: null,
            pct: Math.round((otherGb / safeTotal) * 1000) / 10,
          },
        ],
      }
    })

    watch(sortBy, () => {
      page.value = 1
      void loadStats()
    })

    onMounted(() => {
      void loadPaths()
      void loadStats()
    })

    // Keep exact 4 top-level children so patchStoragePanel splices StorageLocations at index 3.
    return () => {
      const cap = capacitySummary.value
      const ov = overview.value

      return h('div', { class: 'nyxia-storage-panel nyxia-settings-stack' }, [
        renderSettingsPageHeader(h, {
          title: '儲存資料',
          description: '管理媒體容量與本機儲存位置',
        }),

        renderSettingsSection(
          h,
          {
            title: '媒體與資源總容量',
            action: cap ? h('span', { class: 'nyxia-capacity-total' }, `${cap.totalGb} GB`) : null,
          },
          [
            statsLoading.value && !ov
              ? h('p', { class: 'nyxia-settings-card-desc' }, '正在計算媒體與資源容量…')
              : cap
                ? [
                    h(
                      'div',
                      { class: 'nyxia-capacity-bar', role: 'img', 'aria-label': '媒體分類容量比例' },
                      cap.items.map((item) =>
                        h('div', {
                          key: item.key,
                          class: `nyxia-capacity-seg nyxia-capacity-seg--${item.key}`,
                          style: { width: `${Math.max(item.pct, Number(item.gb) > 0 ? 2 : 0)}%` },
                          title: `${item.label}：${item.gb} GB`,
                        })
                      )
                    ),
                    h(
                      'div',
                      { class: 'nyxia-capacity-breakdown' },
                      cap.items.map((item) =>
                        h('div', { key: item.key, class: 'nyxia-capacity-row' }, [
                          h('div', { class: 'nyxia-capacity-row-left' }, [
                            h('span', {
                              class: `nyxia-capacity-dot nyxia-capacity-seg--${item.key}`,
                            }),
                            h('span', { class: 'nyxia-capacity-row-name' }, item.label),
                          ]),
                          h(
                            'div',
                            { class: 'nyxia-capacity-row-val' },
                            item.count !== null
                              ? `${item.count} 個檔案，${item.gb} GB`
                              : `${item.gb} GB`
                          ),
                        ])
                      )
                    ),
                  ]
                : renderSettingsEmptyState(h, { text: '暫無容量統計資料' }),
          ]
        ),

        renderSettingsSection(h, { title: '媒體儲存位置' }, [
          pathsLoading.value
            ? h('p', { class: 'nyxia-settings-card-desc' }, '載入目錄設定…')
            : [
                renderSettingsPathRow(h, {
                  id: 'storage-video-dir',
                  label: '影片下載目錄',
                  path: savedPaths.value?.video_dir || ov?.video_dir || '',
                  placeholder: 'E:/NASSAV/video',
                  editing: editingField.value === 'video',
                  saving: savingVideoDir.value,
                  draft: videoDirDraft.value,
                  hint: videoRestartNotice.value
                    ? '設定已寫入 .env，請重新啟動 API 與下載 worker 後生效。'
                    : '新下載的 .mp4 會存入此目錄；變更後須重啟服務。',
                  onToggleEdit: () => {
                    editingField.value = editingField.value === 'video' ? '' : 'video'
                  },
                  onInput: (val) => {
                    videoDirDraft.value = val
                  },
                  onSave: saveVideoDir,
                  onCopy: copyPath,
                }),
                renderSettingsPathRow(h, {
                  id: 'storage-xvideo-dir',
                  label: 'X 影片掃描目錄',
                  path: savedPaths.value?.xvideo_dir || '',
                  placeholder: 'E:/NASSAV/xvideo',
                  editing: editingField.value === 'xvideo',
                  saving: savingXvideoDir.value,
                  draft: xvideoDirDraft.value,
                  hint: xvideoSavedNotice.value
                    ? '掃描目錄已更新，下次掃描將改看此位置。'
                    : '儲存後立即生效；已入庫紀錄會保留。',
                  onToggleEdit: () => {
                    editingField.value = editingField.value === 'xvideo' ? '' : 'xvideo'
                  },
                  onInput: (val) => {
                    xvideoDirDraft.value = val
                  },
                  onSave: saveXvideoDir,
                  onCopy: copyPath,
                }),
              ],
        ]),

        renderSettingsSection(
          h,
          {
            title: '目錄用量與影片檔案',
            action: h(CustomSelect, {
              'model-value': sortBy.value,
              options: sortOptions,
              placeholder: '排序方式',
              size: 'sm',
              'onUpdate:modelValue': (val) => {
                sortBy.value = val
              },
            }),
          },
          [
            ov?.categories?.length
              ? h('div', { class: 'nyxia-storage-table-wrap' }, [
                  h('table', { class: 'nyxia-storage-table' }, [
                    h('thead', {}, [
                      h('tr', {}, [
                        h('th', {}, '類型'),
                        h('th', {}, '路徑'),
                        h('th', {}, '檔案數'),
                        h('th', {}, '占用'),
                      ]),
                    ]),
                    h(
                      'tbody',
                      {},
                      ov.categories.map((cat) =>
                        h('tr', { key: cat.id }, [
                          h('td', { class: 'nyxia-storage-cell-strong' }, cat.label),
                          h('td', { class: 'nyxia-storage-cell-mono' }, cat.path),
                          h('td', {}, String(cat.file_count)),
                          h('td', { class: 'nyxia-storage-cell-num' }, `${cat.size_gb} GB`),
                        ])
                      )
                    ),
                  ]),
                ])
              : null,

            videos.value.items?.length
              ? [
                  h('div', { class: 'nyxia-storage-table-wrap nyxia-storage-table-wrap--files' }, [
                    h('table', { class: 'nyxia-storage-table' }, [
                      h('thead', {}, [
                        h('tr', {}, [
                          h('th', {}, '番號'),
                          h('th', {}, '路徑'),
                          h('th', {}, '大小'),
                        ]),
                      ]),
                      h(
                        'tbody',
                        {},
                        videos.value.items.map((item) =>
                          h('tr', { key: item.avid }, [
                            h('td', {}, [
                              h(
                                RouterLink,
                                {
                                  to: {
                                    path: `/resource/${item.avid}`,
                                    query: { from: route.fullPath },
                                  },
                                  class: 'nyxia-storage-link',
                                  title: `開啟 ${item.avid}`,
                                },
                                { default: () => item.avid }
                              ),
                            ]),
                            h('td', { class: 'nyxia-storage-cell-mono' }, item.path),
                            h('td', { class: 'nyxia-storage-cell-num' }, `${item.size_gb} GB`),
                          ])
                        )
                      ),
                    ]),
                  ]),
                  videos.value.pages > 1
                    ? h(ResourcePagination, {
                        page: videos.value.page,
                        pages: videos.value.pages,
                        'page-size': videos.value.page_size,
                        total: videos.value.total,
                        onChangePage: (nextPage) => {
                          page.value = nextPage
                          void loadStats()
                        },
                        onChangePageSize: (nextSize) => {
                          pageSize.value = Math.max(1, Number(nextSize) || pageSize.value)
                          page.value = 1
                          void loadStats()
                        },
                      })
                    : null,
                ]
              : renderSettingsEmptyState(h, { text: '目前沒有 .mp4 影片檔' }),
          ]
        ),
      ])
    }
  }
}
