/** Weighted random pick helpers — keep PICK_WEIGHTS in sync with django_backend/nassav/random_pick.py */

export const PICK_WEIGHTS = {
  unwatched: 2.0,
  watched: 0.35,
  favorite: 1.6,
  rating_per_star: 0.45,
  downloaded: 1.15,
  not_downloaded: 0.85,
}

/**
 * @param {{ watched?: boolean, is_favorite?: boolean, rating?: number, has_video?: boolean, file_exists?: boolean }} resource
 */
export function computeResourcePickWeight(resource) {
  let weight = 1
  if (resource.watched) weight *= PICK_WEIGHTS.watched
  else weight *= PICK_WEIGHTS.unwatched
  if (resource.is_favorite) weight *= PICK_WEIGHTS.favorite
  const rating = Number(resource.rating || 0)
  if (rating >= 1) weight *= 1 + rating * PICK_WEIGHTS.rating_per_star
  const hasVideo = resource.has_video ?? resource.file_exists
  if (hasVideo) weight *= PICK_WEIGHTS.downloaded
  else weight *= PICK_WEIGHTS.not_downloaded
  return Math.max(weight, 0.01)
}

/**
 * @template T
 * @param {T[]} candidates
 * @param {() => number} [rng]
 * @returns {T | null}
 */
export function pickWeightedRandom(candidates, rng = Math.random) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null
  const weights = candidates.map((item) => computeResourcePickWeight(item))
  const total = weights.reduce((sum, value) => sum + value, 0)
  if (total <= 0) return candidates[candidates.length - 1]

  let roll = rng() * total
  for (let index = 0; index < candidates.length; index += 1) {
    roll -= weights[index]
    if (roll <= 0) return candidates[index]
  }
  return candidates[candidates.length - 1]
}
