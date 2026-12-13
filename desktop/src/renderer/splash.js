const api = window.nassavDesktop
const setupPanel = document.querySelector('#setup-panel')
const progressPanel = document.querySelector('#progress-panel')
const setupForm = document.querySelector('#setup-form')
const videoDirInput = document.querySelector('#video-dir')
const operatorUsernameInput = document.querySelector('#operator-username')
const passwordInput = document.querySelector('#password')
const browseButton = document.querySelector('#browse-button')
const importExisting = document.querySelector('#import-existing')
const dataRootBlock = document.querySelector('#data-root-block')
const dataRootInput = document.querySelector('#data-root')
const browseDataButton = document.querySelector('#browse-data-button')
const passwordHint = document.querySelector('#password-hint')
const setupError = document.querySelector('#setup-error')
const progressMessage = document.querySelector('#progress-message')
const startupError = document.querySelector('#startup-error')
const startupErrorMessage = document.querySelector('#startup-error-message')
const retryButton = document.querySelector('#retry-button')
const logsButton = document.querySelector('#logs-button')
const logsError = document.querySelector('#logs-error')
const progressTitle = document.querySelector('#progress-title')
const progressCount = document.querySelector('#progress-count')
const progressBar = document.querySelector('#startup-progress')
const progressFill = document.querySelector('#progress-fill')
const stages = [...document.querySelectorAll('[data-stage]')]
const icons = {
  waiting: '<circle cx="12" cy="12" r="7" />',
  running: '<circle class="spinner-track" cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 0 1 8 8" />',
  complete: '<path d="m5 12 4 4L19 6" />',
  error: '<path d="m12 3 10 18H2L12 3Z" /><path d="M12 9v4m0 3v1" />',
}

for (const stage of stages) {
  const label = document.createElement('span')
  label.className = 'stage-label'
  label.textContent = stage.textContent
  const icon = document.createElement('span')
  icon.className = 'stage-icon'
  icon.setAttribute('aria-hidden', 'true')
  const status = document.createElement('span')
  status.className = 'stage-status'
  const detail = document.createElement('span')
  detail.className = 'stage-detail'
  stage.replaceChildren(icon, label, status, detail)
  setStage(stage, 'waiting')
}

function setStage(stage, state, message = '') {
  stage.className = state
  stage.dataset.state = state
  stage.querySelector('.stage-icon').innerHTML =
    `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[state]}</svg>`
  stage.querySelector('.stage-status').textContent = {
    waiting: '等待中',
    running: '處理中',
    complete: '已完成',
    error: '失敗',
  }[state]
  stage.querySelector('.stage-detail').textContent = message
  if (state === 'running') stage.setAttribute('aria-current', 'step')
  else stage.removeAttribute('aria-current')
}

function resetProgress() {
  for (const stage of stages) setStage(stage, 'waiting')
  startupError.classList.add('hidden')
  logsError.textContent = ''
  document.body.classList.remove('launch-ready')
  updateProgress()
}

function updateProgress() {
  const completed = stages.filter((stage) => stage.dataset.state === 'complete').length
  progressCount.textContent = `${completed} / ${stages.length} 階段`
  progressBar.setAttribute('aria-valuenow', String(completed))
  progressFill.style.width = `${(completed / stages.length) * 100}%`
}

api.onSetupRequired(() => {
  setupPanel.classList.remove('hidden')
  progressPanel.classList.add('hidden')
  document.body.classList.add('setup-mode')
  passwordInput.focus()
})

api.onProgress((progress) => {
  document.body.classList.remove('setup-mode')
  if (progress.stage === 'configuration' && progress.state === 'running') resetProgress()
  setupPanel.classList.add('hidden')
  progressPanel.classList.remove('hidden')
  progressMessage.textContent = progress.message
  const stage =
    stages.find((item) => item.dataset.stage === progress.stage) ??
    (progress.state === 'error' ? stages.find((item) => item.dataset.state === 'running') : null)
  if (stage) {
    setStage(stage, progress.state, progress.message)
  }
  updateProgress()
  progressTitle.textContent =
    progress.state === 'error'
      ? '啟動遇到問題'
      : progress.stage === 'ready'
        ? '系統已就緒'
        : '正在初始化系統'
  if (progress.state === 'error') {
    startupErrorMessage.textContent = progress.message
    startupError.classList.remove('hidden')
  } else {
    startupError.classList.add('hidden')
  }
})

api.onLaunchReady(() => document.body.classList.add('launch-ready'))

browseButton.addEventListener('click', async () => {
  const selected = await api.selectVideoDirectory()
  if (selected) {
    videoDirInput.value = selected
  }
})

function syncImportMode() {
  const importing = importExisting.checked
  dataRootBlock.classList.toggle('hidden', !importing)
  passwordHint.classList.toggle('hidden', !importing)
  passwordInput.required = false
  if (!importing) {
    dataRootInput.value = ''
  }
}

importExisting.addEventListener('change', syncImportMode)

browseDataButton.addEventListener('click', async () => {
  const selected = await api.selectDataDirectory()
  if (selected) {
    dataRootInput.value = selected
  }
})

setupForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  setupError.textContent = ''
  const importing = importExisting.checked
  if (importing && !dataRootInput.value.trim()) {
    setupError.textContent = '請選擇既有資料目錄。'
    return
  }
  if (passwordInput.value && passwordInput.value.length < 8) {
    setupError.textContent = '管理員密碼至少需要 8 個字元。'
    return
  }
  const submitButton = setupForm.querySelector('[type="submit"]')
  submitButton.disabled = true
  try {
    await api.submitSetup({
      videoDir: videoDirInput.value,
      operatorUsername: operatorUsernameInput ? operatorUsernameInput.value.trim() : '',
      password: passwordInput.value,
      dataRoot: importing ? dataRootInput.value : null,
    })
  } catch (error) {
    setupError.textContent = error instanceof Error ? error.message : String(error)
  } finally {
    submitButton.disabled = false
  }
})

retryButton.addEventListener('click', async () => {
  retryButton.disabled = true
  startupError.classList.add('hidden')
  try {
    await api.retry()
  } catch (error) {
    startupErrorMessage.textContent = error instanceof Error ? error.message : String(error)
    startupError.classList.remove('hidden')
  } finally {
    retryButton.disabled = false
  }
})

logsButton.addEventListener('click', async () => {
  logsButton.disabled = true
  logsError.textContent = ''
  try {
    await api.openLogs()
  } catch (error) {
    logsError.textContent = error instanceof Error ? error.message : String(error)
  } finally {
    logsButton.disabled = false
  }
})
