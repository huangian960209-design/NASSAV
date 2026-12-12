export function columnCount(width, density = 'normal') {
  if (width < 600) return 2
  const target = density === 'compact' ? 175 : density === 'large' ? 280 : 220
  return Math.max(2, Math.min(8, Math.floor((width + 12) / (target + 12))))
}

// Stable shortest-column placement uses stored dimensions before image decoding.
export function masonry(items, width, density) {
  const count = columnCount(width, density)
  const gap = 12
  const target = density === 'compact' ? 175 : density === 'large' ? 280 : 220
  const tileWidth = Math.max(
    1,
    Math.min(width < 600 ? Infinity : target * 1.25, (width - gap * (count - 1)) / count)
  )
  const heights = Array(count).fill(0)
  const tiles = items.map((item) => {
    const column = heights.indexOf(Math.min(...heights))
    const height = tileWidth * (Math.max(1, item.height) / Math.max(1, item.width))
    const tile = {
      item,
      x: column * (tileWidth + gap),
      y: heights[column],
      width: tileWidth,
      height,
    }
    heights[column] += height + 16
    return tile
  })
  return { tiles, height: Math.max(0, ...heights) }
}

export function visibleTiles(tiles, top, height, overscan = 800) {
  return tiles.filter(
    (tile) => tile.y + tile.height >= top - overscan && tile.y <= top + height + overscan
  )
}
