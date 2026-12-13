import '../src/styles/auth-profiles.css'

export const AVATAR_PRESETS = [
  { id: 'coral', label: '珊瑚橘' },
  { id: 'blue', label: '晴空藍' },
  { id: 'amber', label: '琥珀金' },
  { id: 'emerald', label: '翡翠綠' },
  { id: 'violet', label: '紫羅蘭' },
  { id: 'rose', label: '玫瑰紅' },
  { id: 'teal', label: '青碧藍' },
  { id: 'indigo', label: '靛青藍' },
]

function renderSmileSvg(h, size = 64) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 64 64',
      fill: 'none',
      'aria-hidden': 'true',
    },
    [
      h('circle', { cx: 22, cy: 25, r: 3.4, fill: '#ffffff' }),
      h('circle', { cx: 42, cy: 25, r: 3.4, fill: '#ffffff' }),
      h('path', {
        d: 'M20 39c3.5 5 8.5 7 14 7s10.5-2 14-7',
        stroke: '#ffffff',
        'stroke-width': 4,
        'stroke-linecap': 'round',
      }),
    ]
  )
}

function renderEditSvg(h) {
  return h(
    'svg',
    {
      width: 20,
      height: 20,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    [
      h('path', { d: 'M12 20h9' }),
      h('path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' }),
    ]
  )
}

function renderPlusSvg(h) {
  return h(
    'svg',
    {
      width: 44,
      height: 44,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'aria-hidden': 'true',
    },
    [h('path', { d: 'M12 5v14M5 12h14' })]
  )
}

export function createAuthSetupView({
  h,
  ref,
  useSessionStore,
  authApi,
  logoUrl = '/brand-mark.png',
  isSetupRequired,
  markSetupComplete,
  getProfilesState,
  setProfilesState,
}) {
  return function setupWithNetflixProfiles() {
    const session = useSessionStore()

    const initialProfiles = Array.isArray(getProfilesState?.()) ? getProfilesState() : []
    const profiles = ref(initialProfiles)
    const setupRequired = ref(Boolean(isSetupRequired?.()) || initialProfiles.length === 0)

    // Modes: 'picker' | 'manage' | 'manual'
    const mode = ref('picker')
    const managedSessionUsername = ref(null)

    // Modal states: null | 'login' | 'unlock' | 'add' | 'edit'
    const modal = ref(null)
    const activeProfile = ref(null)
    const confirmDelete = ref(false)

    // Form fields
    const username = ref('')
    const password = ref('')
    const confirmPassword = ref('')
    const avatarColor = ref('coral')
    const submitting = ref(false)
    const errorMessage = ref('')

    function syncProfiles(nextList) {
      const list = Array.isArray(nextList) ? nextList : []
      profiles.value = list
      setProfilesState?.(list)
    }

    function clearForm(defaultColor = 'coral') {
      username.value = ''
      password.value = ''
      confirmPassword.value = ''
      avatarColor.value = defaultColor
      errorMessage.value = ''
      confirmDelete.value = false
    }

    function nextAvailableColor() {
      const used = new Set(profiles.value.map((p) => p.avatar_color))
      return AVATAR_PRESETS.find((c) => !used.has(c.id))?.id || 'coral'
    }

    function openLoginModal(profile) {
      activeProfile.value = profile
      clearForm(profile.avatar_color || 'coral')
      username.value = profile.username
      modal.value = 'login'
    }

    function openUnlockModal() {
      const first = profiles.value[0] || null
      activeProfile.value = first
      clearForm(first?.avatar_color || 'coral')
      username.value = first?.username || ''
      modal.value = 'unlock'
    }

    function openAddModal() {
      activeProfile.value = null
      clearForm(nextAvailableColor())
      modal.value = 'add'
    }

    function openEditModal(profile) {
      activeProfile.value = profile
      clearForm(profile.avatar_color || 'coral')
      username.value = profile.username
      modal.value = 'edit'
    }

    function closeModal() {
      modal.value = null
      activeProfile.value = null
      clearForm()
    }

    async function handleFirstSetup(event) {
      event.preventDefault()
      if (submitting.value) return
      const trimmed = username.value.trim()
      if (!trimmed) {
        errorMessage.value = '請輸入使用者名稱'
        return
      }
      if (password.value.length < 8 || !password.value.trim()) {
        errorMessage.value = '密碼至少需要 8 個字元'
        return
      }
      if (password.value !== confirmPassword.value) {
        errorMessage.value = '兩次輸入的密碼不一致'
        return
      }
      submitting.value = true
      errorMessage.value = ''
      try {
        const res = await authApi.setup(trimmed, password.value, avatarColor.value)
        password.value = ''
        confirmPassword.value = ''
        syncProfiles(res.data?.profiles)
        markSetupComplete?.()
        setupRequired.value = false
        session.username = res.data?.username ?? trimmed
        session.status = 'authenticated'
      } catch (err) {
        if (err?.httpStatus === 409 || err?.code === 409) {
          markSetupComplete?.()
          setupRequired.value = false
          try {
            const latest = await authApi.getSession()
            syncProfiles(latest.data?.profiles)
          } catch {
            /* ignore */
          }
          errorMessage.value = '管理員帳號已存在，請選擇使用者登入'
          return
        }
        errorMessage.value = err?.message || '建立失敗，請檢查輸入後重試'
      } finally {
        submitting.value = false
      }
    }

    async function handleProfileLogin(event) {
      event.preventDefault()
      if (submitting.value) return
      const targetUser = (activeProfile.value?.username || username.value).trim()
      if (!targetUser || !password.value) {
        errorMessage.value = '請輸入使用者名稱與密碼'
        return
      }
      submitting.value = true
      errorMessage.value = ''
      try {
        const res = await authApi.login(targetUser, password.value)
        password.value = ''
        syncProfiles(res.data?.profiles)
        session.username = res.data?.username ?? targetUser
        session.status = 'authenticated'
      } catch (err) {
        errorMessage.value = err?.message || '登入失敗，請檢查密碼'
      } finally {
        submitting.value = false
      }
    }

    async function handleUnlockManage(event) {
      event.preventDefault()
      if (submitting.value) return
      const targetUser = (activeProfile.value?.username || username.value).trim()
      if (!targetUser || !password.value) {
        errorMessage.value = '請輸入密碼以驗證管理權限'
        return
      }
      submitting.value = true
      errorMessage.value = ''
      try {
        const loginRes = await authApi.login(targetUser, password.value)
        password.value = ''
        managedSessionUsername.value = loginRes.data?.username ?? targetUser
        const listRes = await authApi.getProfiles()
        syncProfiles(listRes.data?.profiles)
        closeModal()
        mode.value = 'manage'
      } catch (err) {
        errorMessage.value = err?.message || '密碼驗證失敗'
      } finally {
        submitting.value = false
      }
    }

    async function handleCreateUser(event) {
      event.preventDefault()
      if (submitting.value) return
      const trimmed = username.value.trim()
      if (!trimmed) {
        errorMessage.value = '請輸入使用者名稱'
        return
      }
      if (password.value.length < 8 || !password.value.trim()) {
        errorMessage.value = '密碼至少需要 8 個字元'
        return
      }
      if (password.value !== confirmPassword.value) {
        errorMessage.value = '兩次輸入的密碼不一致'
        return
      }
      submitting.value = true
      errorMessage.value = ''
      try {
        const res = await authApi.createProfile({
          username: trimmed,
          password: password.value,
          avatar_color: avatarColor.value,
        })
        syncProfiles(res.data?.profiles)
        closeModal()
      } catch (err) {
        errorMessage.value = err?.message || '新增使用者失敗'
      } finally {
        submitting.value = false
      }
    }

    async function handleUpdateUser(event) {
      event.preventDefault()
      if (submitting.value || !activeProfile.value) return
      const trimmed = username.value.trim()
      if (!trimmed) {
        errorMessage.value = '請輸入使用者名稱'
        return
      }
      if (password.value) {
        if (password.value.length < 8 || !password.value.trim()) {
          errorMessage.value = '新密碼至少需要 8 個字元'
          return
        }
        if (password.value !== confirmPassword.value) {
          errorMessage.value = '兩次輸入的密碼不一致'
          return
        }
      }
      submitting.value = true
      errorMessage.value = ''
      try {
        const payload = {
          username: trimmed,
          avatar_color: avatarColor.value,
        }
        if (password.value) payload.password = password.value
        const res = await authApi.updateProfile(activeProfile.value.id, payload)
        syncProfiles(res.data?.profiles)
        if (res.data?.current_username) {
          managedSessionUsername.value = res.data.current_username
        }
        closeModal()
      } catch (err) {
        errorMessage.value = err?.message || '儲存變更失敗'
      } finally {
        submitting.value = false
      }
    }

    async function handleDeleteUser() {
      if (submitting.value || !activeProfile.value) return
      if (!confirmDelete.value) {
        confirmDelete.value = true
        return
      }
      submitting.value = true
      errorMessage.value = ''
      try {
        const res = await authApi.deleteProfile(activeProfile.value.id)
        syncProfiles(res.data?.profiles)
        closeModal()
      } catch (err) {
        errorMessage.value = err?.message || '刪除使用者失敗'
        confirmDelete.value = false
      } finally {
        submitting.value = false
      }
    }

    function finishManageAndEnter() {
      if (managedSessionUsername.value) {
        session.username = managedSessionUsername.value
        session.status = 'authenticated'
      } else {
        mode.value = 'picker'
      }
    }

    async function exitManageAndLogout() {
      try {
        await authApi.logout()
      } catch {
        /* ignore */
      }
      managedSessionUsername.value = null
      mode.value = 'picker'
    }

    function renderBrandHeader() {
      return h('header', { class: 'nyxia-auth-header' }, [
        h('div', { class: 'nyxia-auth-brand' }, [
          h('img', {
            src: logoUrl,
            alt: '',
            class: 'nyxia-auth-brand-logo',
            width: 38,
            height: 38,
          }),
          h('span', { class: 'nyxia-auth-brand-name' }, 'Nyxia'),
        ]),
      ])
    }

    function renderColorSwatches() {
      return h(
        'div',
        { class: 'nyxia-color-row', role: 'radiogroup', 'aria-label': '選擇頭像顏色' },
        AVATAR_PRESETS.map((preset) =>
          h('button', {
            key: preset.id,
            type: 'button',
            title: preset.label,
            'aria-label': preset.label,
            'aria-checked': String(avatarColor.value === preset.id),
            'data-liquid-glass': 'off',
            class: [
              'nyxia-color-swatch',
              `nyxia-avatar-${preset.id}`,
              avatarColor.value === preset.id ? 'nyxia-color-swatch--active' : '',
            ],
            onClick: () => {
              avatarColor.value = preset.id
            },
          })
        )
      )
    }

    function renderFirstSetupCard() {
      return h('div', { class: 'nyxia-auth-center' }, [
        h(
          'form',
          { class: 'nyxia-auth-card', onSubmit: handleFirstSetup },
          [
            h('div', { class: 'nyxia-auth-card-head' }, [
              h('div', { class: `nyxia-profile-tile--sm nyxia-avatar-${avatarColor.value}` }, [
                renderSmileSvg(h, 40),
              ]),
              h('div', {}, [
                h('h1', { class: 'nyxia-auth-card-title' }, '建立第一位使用者'),
                h(
                  'p',
                  { class: 'nyxia-auth-card-subtitle' },
                  '首次啟動設定：可自由命名與選擇頭像顏色'
                ),
              ]),
            ]),
            h('span', { class: 'nyxia-auth-label' }, '頭像顏色'),
            renderColorSwatches(),
            h('label', { for: 'setup-username', class: 'nyxia-auth-label' }, '使用者名稱'),
            h('input', {
              id: 'setup-username',
              name: 'username',
              autocomplete: 'username',
              required: true,
              placeholder: '自由輸入名稱，例如 Alex',
              value: username.value,
              onInput: (e) => {
                username.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            h('label', { for: 'setup-password', class: 'nyxia-auth-label' }, '密碼'),
            h('input', {
              id: 'setup-password',
              name: 'password',
              type: 'password',
              autocomplete: 'new-password',
              minlength: 8,
              required: true,
              placeholder: '至少 8 個字元',
              value: password.value,
              onInput: (e) => {
                password.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            h(
              'label',
              { for: 'setup-password-confirm', class: 'nyxia-auth-label' },
              '確認密碼'
            ),
            h('input', {
              id: 'setup-password-confirm',
              name: 'confirmPassword',
              type: 'password',
              autocomplete: 'new-password',
              minlength: 8,
              required: true,
              placeholder: '再次輸入密碼',
              value: confirmPassword.value,
              onInput: (e) => {
                confirmPassword.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            errorMessage.value
              ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
              : null,
            h('div', { class: 'nyxia-auth-card-actions' }, [
              h(
                'button',
                { type: 'submit', disabled: submitting.value, class: 'nyxia-btn-primary' },
                submitting.value ? '正在建立…' : '建立並開始使用'
              ),
            ]),
          ]
        ),
      ])
    }

    function renderManualLoginCard() {
      return h('div', { class: 'nyxia-auth-center' }, [
        h('form', { class: 'nyxia-auth-card', onSubmit: handleProfileLogin }, [
          h('div', { class: 'nyxia-auth-card-head' }, [
            h('div', {}, [
              h('h1', { class: 'nyxia-auth-card-title' }, '使用其他帳號登入'),
              h('p', { class: 'nyxia-auth-card-subtitle' }, '輸入管理員使用者名稱與密碼'),
            ]),
          ]),
          h('label', { for: 'manual-username', class: 'nyxia-auth-label' }, '使用者名稱'),
          h('input', {
            id: 'manual-username',
            name: 'username',
            autocomplete: 'username',
            required: true,
            value: username.value,
            onInput: (e) => {
              username.value = e.target.value
            },
            class: 'nyxia-auth-input',
          }),
          h('label', { for: 'manual-password', class: 'nyxia-auth-label' }, '密碼'),
          h('input', {
            id: 'manual-password',
            name: 'password',
            type: 'password',
            autocomplete: 'current-password',
            required: true,
            value: password.value,
            onInput: (e) => {
              password.value = e.target.value
            },
            class: 'nyxia-auth-input',
          }),
          errorMessage.value
            ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
            : null,
          h('div', { class: 'nyxia-auth-card-actions' }, [
            h(
              'button',
              {
                type: 'button',
                class: 'nyxia-btn-outline',
                onClick: () => {
                  clearForm()
                  mode.value = 'picker'
                },
              },
              '返回'
            ),
            h(
              'button',
              { type: 'submit', disabled: submitting.value, class: 'nyxia-btn-primary' },
              submitting.value ? '正在登入…' : '登入'
            ),
          ]),
        ]),
      ])
    }

    function renderModal() {
      if (!modal.value) return null

      if (modal.value === 'login' && activeProfile.value) {
        return h('div', { class: 'nyxia-auth-modal-backdrop' }, [
          h('form', { class: 'nyxia-auth-card', onSubmit: handleProfileLogin }, [
            h('div', { class: 'nyxia-auth-card-head' }, [
              h(
                'div',
                {
                  class: `nyxia-profile-tile--sm nyxia-avatar-${activeProfile.value.avatar_color || 'coral'}`,
                },
                [renderSmileSvg(h, 40)]
              ),
              h('div', {}, [
                h('h2', { class: 'nyxia-auth-card-title' }, activeProfile.value.username),
                h('p', { class: 'nyxia-auth-card-subtitle' }, '請輸入此使用者的密碼'),
              ]),
            ]),
            h('label', { for: 'modal-login-password', class: 'nyxia-auth-label' }, '密碼'),
            h('input', {
              id: 'modal-login-password',
              type: 'password',
              autocomplete: 'current-password',
              required: true,
              autofocus: true,
              placeholder: '請輸入密碼',
              value: password.value,
              onInput: (e) => {
                password.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            errorMessage.value
              ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
              : null,
            h('div', { class: 'nyxia-auth-card-actions' }, [
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-outline', onClick: closeModal },
                '取消'
              ),
              h(
                'button',
                { type: 'submit', disabled: submitting.value, class: 'nyxia-btn-primary' },
                submitting.value ? '正在登入…' : '登入'
              ),
            ]),
            h(
              'button',
              {
                type: 'button',
                class: 'nyxia-auth-link',
                'data-liquid-glass': 'off',
                style: 'display:block;margin:14px auto 0;',
                onClick: () => {
                  const current = activeProfile.value
                  clearForm(current?.avatar_color || 'coral')
                  activeProfile.value = current
                  username.value = current?.username || ''
                  modal.value = 'unlock'
                },
              },
              '管理／重設帳號與密碼'
            ),
          ]),
        ])
      }

      if (modal.value === 'unlock') {
        return h('div', { class: 'nyxia-auth-modal-backdrop' }, [
          h('form', { class: 'nyxia-auth-card', onSubmit: handleUnlockManage }, [
            h('div', { class: 'nyxia-auth-card-head' }, [
              h('div', {}, [
                h('h2', { class: 'nyxia-auth-card-title' }, '驗證管理員身分'),
                h(
                  'p',
                  { class: 'nyxia-auth-card-subtitle' },
                  '選擇任一既有帳號並輸入密碼以管理使用者'
                ),
              ]),
            ]),
            h('span', { class: 'nyxia-auth-label' }, '驗證帳號'),
            h(
              'div',
              { class: 'nyxia-auth-select-pills' },
              profiles.value.map((profile) =>
                h(
                  'button',
                  {
                    key: profile.id,
                    type: 'button',
                    class: [
                      'nyxia-auth-pill',
                      activeProfile.value?.id === profile.id ? 'nyxia-auth-pill--active' : '',
                    ],
                    onClick: () => {
                      activeProfile.value = profile
                      username.value = profile.username
                    },
                  },
                  [
                    h('span', {
                      class: `nyxia-auth-pill-dot nyxia-avatar-${profile.avatar_color || 'coral'}`,
                    }),
                    profile.username,
                  ]
                )
              )
            ),
            h('label', { for: 'unlock-password', class: 'nyxia-auth-label' }, '密碼'),
            h('input', {
              id: 'unlock-password',
              type: 'password',
              autocomplete: 'current-password',
              required: true,
              autofocus: true,
              placeholder: '請輸入密碼',
              value: password.value,
              onInput: (e) => {
                password.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            errorMessage.value
              ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
              : null,
            h('div', { class: 'nyxia-auth-card-actions' }, [
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-outline', onClick: closeModal },
                '取消'
              ),
              h(
                'button',
                { type: 'submit', disabled: submitting.value, class: 'nyxia-btn-primary' },
                submitting.value ? '驗證中…' : '進入管理'
              ),
            ]),
          ]),
        ])
      }

      if (modal.value === 'add') {
        return h('div', { class: 'nyxia-auth-modal-backdrop' }, [
          h('form', { class: 'nyxia-auth-card', onSubmit: handleCreateUser }, [
            h('div', { class: 'nyxia-auth-card-head' }, [
              h('div', { class: `nyxia-profile-tile--sm nyxia-avatar-${avatarColor.value}` }, [
                renderSmileSvg(h, 40),
              ]),
              h('div', {}, [
                h('h2', { class: 'nyxia-auth-card-title' }, '新增使用者'),
                h('p', { class: 'nyxia-auth-card-subtitle' }, '新使用者將共用同一個媒體庫'),
              ]),
            ]),
            h('span', { class: 'nyxia-auth-label' }, '頭像顏色'),
            renderColorSwatches(),
            h('label', { for: 'add-username', class: 'nyxia-auth-label' }, '使用者名稱'),
            h('input', {
              id: 'add-username',
              required: true,
              placeholder: '輸入名稱',
              value: username.value,
              onInput: (e) => {
                username.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            h('label', { for: 'add-password', class: 'nyxia-auth-label' }, '密碼'),
            h('input', {
              id: 'add-password',
              type: 'password',
              autocomplete: 'new-password',
              minlength: 8,
              required: true,
              placeholder: '至少 8 個字元',
              value: password.value,
              onInput: (e) => {
                password.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            h('label', { for: 'add-password-confirm', class: 'nyxia-auth-label' }, '確認密碼'),
            h('input', {
              id: 'add-password-confirm',
              type: 'password',
              autocomplete: 'new-password',
              minlength: 8,
              required: true,
              placeholder: '再次輸入密碼',
              value: confirmPassword.value,
              onInput: (e) => {
                confirmPassword.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            errorMessage.value
              ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
              : null,
            h('div', { class: 'nyxia-auth-card-actions' }, [
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-outline', onClick: closeModal },
                '取消'
              ),
              h(
                'button',
                { type: 'submit', disabled: submitting.value, class: 'nyxia-btn-primary' },
                submitting.value ? '建立中…' : '建立使用者'
              ),
            ]),
          ]),
        ])
      }

      if (modal.value === 'edit' && activeProfile.value) {
        const isCurrentSessionUser = activeProfile.value.username === managedSessionUsername.value
        const canDelete = !isCurrentSessionUser && profiles.value.length > 1
        return h('div', { class: 'nyxia-auth-modal-backdrop' }, [
          h('form', { class: 'nyxia-auth-card', onSubmit: handleUpdateUser }, [
            h('div', { class: 'nyxia-auth-card-head' }, [
              h('div', { class: `nyxia-profile-tile--sm nyxia-avatar-${avatarColor.value}` }, [
                renderSmileSvg(h, 40),
              ]),
              h('div', {}, [
                h('h2', { class: 'nyxia-auth-card-title' }, '編輯使用者'),
                h(
                  'p',
                  { class: 'nyxia-auth-card-subtitle' },
                  isCurrentSessionUser ? '目前驗證中的帳號' : activeProfile.value.username
                ),
              ]),
            ]),
            h('span', { class: 'nyxia-auth-label' }, '頭像顏色'),
            renderColorSwatches(),
            h('label', { for: 'edit-username', class: 'nyxia-auth-label' }, '使用者名稱'),
            h('input', {
              id: 'edit-username',
              required: true,
              value: username.value,
              onInput: (e) => {
                username.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            h(
              'label',
              { for: 'edit-password', class: 'nyxia-auth-label' },
              '重設密碼（不修改請留空）'
            ),
            h('input', {
              id: 'edit-password',
              type: 'password',
              autocomplete: 'new-password',
              placeholder: '至少 8 個字元，留空表示不變更',
              value: password.value,
              onInput: (e) => {
                password.value = e.target.value
              },
              class: 'nyxia-auth-input',
            }),
            password.value
              ? [
                  h(
                    'label',
                    { for: 'edit-password-confirm', class: 'nyxia-auth-label' },
                    '確認新密碼'
                  ),
                  h('input', {
                    id: 'edit-password-confirm',
                    type: 'password',
                    autocomplete: 'new-password',
                    placeholder: '再次輸入新密碼',
                    value: confirmPassword.value,
                    onInput: (e) => {
                      confirmPassword.value = e.target.value
                    },
                    class: 'nyxia-auth-input',
                  }),
                ]
              : null,
            errorMessage.value
              ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
              : null,
            h('div', { class: 'nyxia-auth-card-actions' }, [
              canDelete
                ? h(
                    'button',
                    {
                      type: 'button',
                      disabled: submitting.value,
                      class: 'nyxia-btn-danger',
                      onClick: handleDeleteUser,
                    },
                    confirmDelete.value ? '確認刪除' : '刪除使用者'
                  )
                : null,
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-outline', onClick: closeModal },
                '取消'
              ),
              h(
                'button',
                { type: 'submit', disabled: submitting.value, class: 'nyxia-btn-primary' },
                submitting.value ? '儲存中…' : '儲存變更'
              ),
            ]),
          ]),
        ])
      }

      return null
    }

    function renderProfileStage() {
      const managing = mode.value === 'manage'
      return h('div', { class: 'nyxia-auth-center' }, [
        h('h1', { class: 'nyxia-auth-heading' }, managing ? '管理使用者' : '誰在觀賞影片？'),
        managing
          ? h(
              'p',
              { class: 'nyxia-auth-subheading' },
              '點選頭像可修改名稱、顏色或密碼，或新增共用使用者'
            )
          : null,
        h('div', { class: 'nyxia-profile-grid' }, [
          ...profiles.value.map((profile) =>
            h(
              'button',
              {
                key: profile.id,
                type: 'button',
                class: 'nyxia-profile-item',
                'data-liquid-glass': 'off',
                onClick: () => (managing ? openEditModal(profile) : openLoginModal(profile)),
              },
              [
                h(
                  'div',
                  {
                    class: `nyxia-profile-tile nyxia-avatar-${profile.avatar_color || 'coral'}`,
                  },
                  [
                    renderSmileSvg(h, 76),
                    managing
                      ? h('div', { class: 'nyxia-profile-edit-overlay' }, [
                          h('span', { class: 'nyxia-profile-edit-badge' }, [renderEditSvg(h)]),
                        ])
                      : null,
                  ]
                ),
                h('span', { class: 'nyxia-profile-name' }, profile.username),
              ]
            )
          ),
          managing
            ? h(
                'button',
                {
                  key: '__add__',
                  type: 'button',
                  class: 'nyxia-profile-item',
                  'data-liquid-glass': 'off',
                  onClick: openAddModal,
                },
                [
                  h('div', { class: 'nyxia-profile-tile nyxia-profile-tile--add' }, [
                    renderPlusSvg(h),
                  ]),
                  h('span', { class: 'nyxia-profile-name' }, '新增使用者'),
                ]
              )
            : null,
        ]),
        managing
          ? h('div', { class: 'nyxia-auth-actions' }, [
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-primary', onClick: finishManageAndEnter },
                '完成並進入'
              ),
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-outline', onClick: exitManageAndLogout },
                '登出並返回'
              ),
            ])
          : [
              h(
                'button',
                { type: 'button', class: 'nyxia-btn-outline', onClick: openUnlockModal },
                '管理使用者'
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'nyxia-auth-link',
                  'data-liquid-glass': 'off',
                  onClick: () => {
                    clearForm()
                    activeProfile.value = null
                    mode.value = 'manual'
                  },
                },
                '使用其他帳號登入'
              ),
            ],
      ])
    }

    return () => {
      let body
      if (setupRequired.value) {
        body = renderFirstSetupCard()
      } else if (mode.value === 'manual') {
        body = renderManualLoginCard()
      } else {
        body = renderProfileStage()
      }
      return h('div', { class: 'nyxia-auth-stage' }, [renderBrandHeader(), body, renderModal()])
    }
  }
}

export function createAccountSettingsPanel({
  h,
  ref,
  onMounted,
  authApi,
  useSessionStore,
  useToast,
}) {
  return {
    name: 'AccountSettingsPanel',
    setup() {
      const session = useSessionStore()
      const toast = useToast?.()
      const profiles = ref([])
      const editingId = ref(null)
      const adding = ref(false)
      const confirmDelete = ref(false)
      const loading = ref(false)
      const saving = ref(false)
      const errorMessage = ref('')

      const username = ref('')
      const password = ref('')
      const confirmPassword = ref('')
      const avatarColor = ref('coral')

      function openEdit(profile) {
        adding.value = false
        confirmDelete.value = false
        errorMessage.value = ''
        editingId.value = profile.id
        username.value = profile.username
        avatarColor.value = profile.avatar_color || 'coral'
        password.value = ''
        confirmPassword.value = ''
      }

      function closeEditor() {
        editingId.value = null
        adding.value = false
        confirmDelete.value = false
        errorMessage.value = ''
        password.value = ''
        confirmPassword.value = ''
      }

      function startAdd() {
        adding.value = true
        confirmDelete.value = false
        errorMessage.value = ''
        editingId.value = null
        username.value = ''
        password.value = ''
        confirmPassword.value = ''
        const used = new Set(profiles.value.map((p) => p.avatar_color))
        avatarColor.value = AVATAR_PRESETS.find((c) => !used.has(c.id))?.id || 'coral'
      }

      async function load() {
        loading.value = true
        try {
          const res = await authApi.getProfiles()
          const list = Array.isArray(res.data?.profiles) ? res.data.profiles : []
          profiles.value = list
          if (editingId.value != null) {
            const current = list.find((p) => p.id === editingId.value)
            if (current) openEdit(current)
            else closeEditor()
          }
        } catch (err) {
          errorMessage.value = err?.message || '無法讀取使用者列表'
        } finally {
          loading.value = false
        }
      }

      async function handleSave(event) {
        event.preventDefault()
        if (saving.value) return
        const trimmed = username.value.trim()
        if (!trimmed) {
          errorMessage.value = '請輸入使用者名稱'
          return
        }
        if (adding.value) {
          if (password.value.length < 8 || !password.value.trim()) {
            errorMessage.value = '密碼至少需要 8 個字元'
            return
          }
          if (password.value !== confirmPassword.value) {
            errorMessage.value = '兩次輸入的密碼不一致'
            return
          }
        } else if (password.value) {
          if (password.value.length < 8 || !password.value.trim()) {
            errorMessage.value = '新密碼至少需要 8 個字元'
            return
          }
          if (password.value !== confirmPassword.value) {
            errorMessage.value = '兩次輸入的密碼不一致'
            return
          }
        }

        saving.value = true
        errorMessage.value = ''
        try {
          if (adding.value) {
            const res = await authApi.createProfile({
              username: trimmed,
              password: password.value,
              avatar_color: avatarColor.value,
            })
            const list = Array.isArray(res.data?.profiles) ? res.data.profiles : []
            profiles.value = list
            closeEditor()
            toast?.success?.('已新增使用者')
          } else if (editingId.value != null) {
            const payload = { username: trimmed, avatar_color: avatarColor.value }
            if (password.value) payload.password = password.value
            const res = await authApi.updateProfile(editingId.value, payload)
            const list = Array.isArray(res.data?.profiles) ? res.data.profiles : []
            profiles.value = list
            if (res.data?.current_username) {
              session.username = res.data.current_username
            }
            closeEditor()
            toast?.success?.('帳號名稱／密碼已更新')
          }
        } catch (err) {
          errorMessage.value = err?.message || '儲存失敗，請檢查輸入'
        } finally {
          saving.value = false
        }
      }

      async function handleDelete() {
        if (saving.value || editingId.value == null) return
        if (!confirmDelete.value) {
          confirmDelete.value = true
          return
        }
        saving.value = true
        errorMessage.value = ''
        try {
          const res = await authApi.deleteProfile(editingId.value)
          const list = Array.isArray(res.data?.profiles) ? res.data.profiles : []
          profiles.value = list
          closeEditor()
          toast?.success?.('已刪除使用者')
        } catch (err) {
          errorMessage.value = err?.message || '刪除失敗'
          confirmDelete.value = false
        } finally {
          saving.value = false
        }
      }

      onMounted(load)

      return () => {
        const selected = profiles.value.find((p) => p.id === editingId.value)
        const isCurrent = selected && selected.username === session.username
        const canDelete = !adding.value && selected && !isCurrent && profiles.value.length > 1
        const showEditor = adding.value || editingId.value != null

        return h('section', { class: 'nyxia-settings-card nyxia-account-panel' }, [
          h('div', { class: 'nyxia-account-header' }, [
            h('div', { class: 'nyxia-account-heading' }, [
              h('h3', { class: 'nyxia-settings-card-title' }, '帳號與使用者'),
              h(
                'p',
                { class: 'nyxia-account-desc' },
                '管理共用媒體庫的使用者名稱、密碼與頭像顏色。'
              ),
            ]),
            h(
              'button',
              {
                type: 'button',
                class: 'nyxia-account-add-btn',
                onClick: () => (adding.value ? closeEditor() : startAdd()),
              },
              [
                h(
                  'svg',
                  {
                    width: 16,
                    height: 16,
                    viewBox: '0 0 24 24',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': 2,
                    'stroke-linecap': 'round',
                    'aria-hidden': 'true',
                  },
                  [h('path', { d: 'M12 5v14M5 12h14' })]
                ),
                h('span', {}, adding.value ? '取消新增' : '新增'),
              ]
            ),
          ]),
          loading.value && profiles.value.length === 0
            ? h('p', { class: 'nyxia-account-desc' }, '正在載入使用者列表…')
            : h(
                'div',
                { class: 'nyxia-account-list' },
                profiles.value.map((profile) => {
                  const isEditingThis = !adding.value && editingId.value === profile.id
                  const isActiveUser = profile.username === session.username
                  return h(
                    'div',
                    {
                      key: profile.id,
                      class: [
                        'nyxia-account-row',
                        isEditingThis ? 'nyxia-account-row--active' : '',
                      ],
                    },
                    [
                      h('div', { class: 'nyxia-account-identity' }, [
                        h(
                          'div',
                          {
                            class: `nyxia-account-avatar nyxia-avatar-${profile.avatar_color || 'coral'}`,
                          },
                          [renderSmileSvg(h, 22)]
                        ),
                        h('div', { class: 'nyxia-account-meta' }, [
                          h('span', { class: 'nyxia-account-name' }, profile.username),
                          isActiveUser
                            ? h('span', { class: 'nyxia-account-badge' }, '目前登入')
                            : null,
                        ]),
                      ]),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'nyxia-account-edit-btn',
                          'aria-expanded': String(isEditingThis),
                          onClick: () => (isEditingThis ? closeEditor() : openEdit(profile)),
                        },
                        isEditingThis ? '收合' : '編輯'
                      ),
                    ]
                  )
                })
              ),
          !showEditor && errorMessage.value
            ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
            : null,
          showEditor
            ? h('form', { class: 'nyxia-account-form', onSubmit: handleSave }, [
                h('div', { class: 'nyxia-account-form-head' }, [
                  h('div', { class: `nyxia-profile-tile--sm nyxia-avatar-${avatarColor.value}` }, [
                    renderSmileSvg(h, 36),
                  ]),
                  h('div', {}, [
                    h(
                      'div',
                      { class: 'nyxia-account-form-title' },
                      adding.value ? '建立新使用者' : `編輯：${selected?.username || ''}`
                    ),
                    h(
                      'div',
                      { class: 'nyxia-account-form-subtitle' },
                      adding.value
                        ? '設定名稱與密碼（至少 8 字元）'
                        : '留空密碼欄位表示只修改名稱或頭像顏色'
                    ),
                  ]),
                ]),
                h('span', { class: 'nyxia-auth-label' }, '頭像顏色'),
                h(
                  'div',
                  { class: 'nyxia-color-row', role: 'radiogroup', 'aria-label': '選擇頭像顏色' },
                  AVATAR_PRESETS.map((preset) =>
                    h('button', {
                      key: preset.id,
                      type: 'button',
                      title: preset.label,
                      'aria-label': preset.label,
                      'aria-checked': String(avatarColor.value === preset.id),
                      'data-liquid-glass': 'off',
                      class: [
                        'nyxia-color-swatch',
                        `nyxia-avatar-${preset.id}`,
                        avatarColor.value === preset.id ? 'nyxia-color-swatch--active' : '',
                      ],
                      onClick: () => {
                        avatarColor.value = preset.id
                      },
                    })
                  )
                ),
                h(
                  'label',
                  { for: 'settings-account-username', class: 'nyxia-auth-label' },
                  '使用者名稱'
                ),
                h('input', {
                  id: 'settings-account-username',
                  required: true,
                  placeholder: '自由輸入使用者名稱',
                  value: username.value,
                  onInput: (e) => {
                    username.value = e.target.value
                  },
                  class: 'nyxia-auth-input',
                }),
                h(
                  'label',
                  { for: 'settings-account-password', class: 'nyxia-auth-label' },
                  adding.value ? '密碼' : '重設密碼（不修改請留空）'
                ),
                h('input', {
                  id: 'settings-account-password',
                  type: 'password',
                  autocomplete: 'new-password',
                  required: adding.value,
                  placeholder: adding.value ? '至少 8 個字元' : '至少 8 個字元，留空表示不變更',
                  value: password.value,
                  onInput: (e) => {
                    password.value = e.target.value
                  },
                  class: 'nyxia-auth-input',
                }),
                adding.value || password.value
                  ? [
                      h(
                        'label',
                        { for: 'settings-account-password-confirm', class: 'nyxia-auth-label' },
                        '確認密碼'
                      ),
                      h('input', {
                        id: 'settings-account-password-confirm',
                        type: 'password',
                        autocomplete: 'new-password',
                        required: true,
                        placeholder: '再次輸入密碼',
                        value: confirmPassword.value,
                        onInput: (e) => {
                          confirmPassword.value = e.target.value
                        },
                        class: 'nyxia-auth-input',
                      }),
                    ]
                  : null,
                errorMessage.value
                  ? h('p', { role: 'alert', class: 'nyxia-auth-error' }, errorMessage.value)
                  : null,
                h('div', { class: 'nyxia-auth-card-actions' }, [
                  canDelete
                    ? h(
                        'button',
                        {
                          type: 'button',
                          disabled: saving.value,
                          class: 'nyxia-btn-danger',
                          onClick: handleDelete,
                        },
                        confirmDelete.value ? '確認刪除' : '刪除使用者'
                      )
                    : null,
                  h(
                    'button',
                    { type: 'button', class: 'nyxia-btn-outline', onClick: closeEditor },
                    '取消'
                  ),
                  h(
                    'button',
                    { type: 'submit', disabled: saving.value, class: 'nyxia-btn-primary' },
                    saving.value ? '儲存中…' : adding.value ? '建立使用者' : '儲存變更'
                  ),
                ]),
              ])
            : null,
        ])
      }
    },
  }
}
