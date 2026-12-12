// Deterministic presentation rules, not image-content recognition.
export function coverPresentation(width, height, preserveContent = false) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    return 'cover'
  if (width < 900) return 'low-resolution'
  const ratio = width / height
  return preserveContent || ratio > 2 || ratio < 1.2 ? 'contain' : 'cover'
}

export async function preloadImages(urls, { ImageClass = Image, timeout = 3500 } = {}) {
  await Promise.all([...new Set(urls)].filter(Boolean).map(url => new Promise(resolve => {
    const image = new ImageClass()
    let timer
    const finish = () => { clearTimeout(timer); image.onload = null; image.onerror = null; resolve() }
    timer = setTimeout(finish, timeout)
    image.onload = finish
    image.onerror = finish
    image.src = url
  })))
}
