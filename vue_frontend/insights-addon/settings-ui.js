export function renderSettingsPageHeader(h, { title, description }) {
  return h('header', { class: 'nyxia-settings-page-header' }, [
    h('h2', { class: 'nyxia-settings-page-title' }, title),
    description ? h('p', { class: 'nyxia-settings-page-desc' }, description) : null,
  ])
}

export function renderSettingsSection(h, { title, description, action, className = '' }, children) {
  const hasHead = Boolean(title || description || action)
  return h('section', { class: ['nyxia-settings-card', className].filter(Boolean).join(' ') }, [
    hasHead
      ? h('div', { class: 'nyxia-settings-card-head' }, [
          h('div', { class: 'nyxia-settings-card-head-text' }, [
            title ? h('h3', { class: 'nyxia-settings-card-title' }, title) : null,
            description ? h('p', { class: 'nyxia-settings-card-desc' }, description) : null,
          ]),
          action ? h('div', { class: 'nyxia-settings-card-action' }, [action]) : null,
        ])
      : null,
    ...(Array.isArray(children) ? children : [children]),
  ])
}

export function renderSettingsRow(h, { title, description, control }) {
  return h('div', { class: 'nyxia-setting-row' }, [
    h('div', { class: 'nyxia-setting-meta' }, [
      h('div', { class: 'nyxia-setting-title' }, title),
      description ? h('div', { class: 'nyxia-setting-desc' }, description) : null,
    ]),
    h('div', { class: 'nyxia-setting-control' }, [control]),
  ])
}

export function renderSettingsStatCard(h, { label, value, hint, mono = false }) {
  return h('div', { class: 'nyxia-stat-card' }, [
    h('div', { class: 'nyxia-stat-label' }, label),
    h('div', { class: ['nyxia-stat-value', mono ? 'nyxia-stat-value--mono' : ''] }, value),
    hint ? h('div', { class: 'nyxia-stat-hint' }, hint) : null,
  ])
}

export function renderSettingsChoiceCard(
  h,
  { icon, title, subtitle, description, selected, onClick }
) {
  return h(
    'button',
    {
      type: 'button',
      class: ['settings-choice-card', selected ? 'is-selected' : ''],
      'aria-pressed': String(Boolean(selected)),
      'data-settings-choice': '',
      'data-liquid-glass': 'off',
      onClick,
    },
    [
      h('div', { class: 'settings-choice-card-top' }, [
        h('div', { class: 'settings-choice-card-title-wrap' }, [
          icon ? h('span', { class: 'settings-choice-card-icon', 'aria-hidden': 'true' }, [icon]) : null,
          h('div', { class: 'settings-choice-card-titles' }, [
            h('span', { class: 'settings-choice-card-title' }, title),
            subtitle ? h('span', { class: 'settings-choice-card-subtitle' }, subtitle) : null,
          ]),
        ]),
        h(
          'span',
          { class: 'settings-choice-card-check', 'aria-hidden': 'true' },
          selected
            ? [
                h(
                  'svg',
                  {
                    width: 14,
                    height: 14,
                    viewBox: '0 0 24 24',
                    fill: 'none',
                    stroke: 'currentColor',
                    'stroke-width': '2.5',
                    'stroke-linecap': 'round',
                    'stroke-linejoin': 'round',
                  },
                  [h('path', { d: 'M5 13l4 4L19 7' })]
                ),
              ]
            : null
        ),
      ]),
      description ? h('p', { class: 'settings-choice-card-desc' }, description) : null,
    ]
  )
}

export function renderSettingsPathRow(
  h,
  {
    id,
    label,
    path,
    pendingPath,
    placeholder,
    editing,
    saving,
    draft,
    hint,
    onToggleEdit,
    onInput,
    onSave,
    onCopy,
  }
) {
  const displayPath = pendingPath && pendingPath !== path ? pendingPath : path
  return h('div', { class: 'nyxia-path-row' }, [
    h('div', { class: 'nyxia-path-row-main' }, [
      h('div', { class: 'nyxia-path-row-info' }, [
        h('div', { class: 'nyxia-path-row-label' }, label),
        h('div', { class: 'nyxia-path-row-value', title: displayPath || '' }, displayPath || '沿用預設位置'),
        pendingPath && pendingPath !== path
          ? h('div', { class: 'nyxia-path-row-pending' }, `待重啟生效（目前：${path || '預設位置'}）`)
          : null,
        hint ? h('div', { class: 'nyxia-path-row-hint' }, hint) : null,
      ]),
      h('div', { class: 'nyxia-path-row-actions' }, [
        onCopy
          ? h(
              'button',
              {
                type: 'button',
                class: 'nyxia-action-btn',
                disabled: !displayPath,
                onClick: () => onCopy(displayPath),
              },
              '複製'
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            class: 'nyxia-action-btn',
            'aria-expanded': String(Boolean(editing)),
            onClick: onToggleEdit,
          },
          editing ? '收合' : '變更'
        ),
      ]),
    ]),
    editing
      ? h(
          'form',
          {
            class: 'nyxia-path-row-form',
            onSubmit: (event) => {
              event.preventDefault()
              onSave?.()
            },
          },
          [
            h('input', {
              id,
              type: 'text',
              autocomplete: 'off',
              spellcheck: 'false',
              value: draft ?? '',
              placeholder: placeholder || '絕對目錄路徑',
              class: 'nyxia-settings-input',
              onInput: (event) => onInput?.(event.target.value),
            }),
            h('div', { class: 'nyxia-path-row-form-actions' }, [
              h(
                'button',
                {
                  type: 'submit',
                  class: 'nyxia-primary-btn',
                  disabled: Boolean(saving) || !String(draft || '').trim(),
                },
                saving ? '儲存中…' : '儲存目錄'
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'nyxia-action-btn',
                  disabled: Boolean(saving),
                  onClick: onToggleEdit,
                },
                '取消'
              ),
            ]),
          ]
        )
      : null,
  ])
}

export function renderSettingsEmptyState(h, { text }) {
  return h('div', { class: 'nyxia-empty-state' }, [
    h('p', { class: 'nyxia-empty-state-text' }, text),
  ])
}
