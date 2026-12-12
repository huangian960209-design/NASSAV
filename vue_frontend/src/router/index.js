import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  {
    path: '/',
    name: 'Home',
    component: () => import('../views/HomeFeedView.vue'),
  },
  {
    path: '/resources',
    name: 'Resources',
    component: () => import('../views/ResourcesView.vue'),
  },
  {
    path: '/resources/actors',
    name: 'Actors',
    component: () => import('../views/ActorsView.vue'),
  },
  {
    path: '/resources/genres',
    name: 'Genres',
    component: () => import('../views/GenresView.vue'),
  },
  {
    path: '/resources/publishers',
    name: 'Publishers',
    component: () => import('../views/PublishersView.vue'),
  },
  {
    path: '/resources/series',
    name: 'Series',
    component: () => import('../views/SeriesView.vue'),
  },
  {
    path: '/resources/collections',
    name: 'Collections',
    component: () => import('../views/CollectionsView.vue'),
  },
  {
    path: '/collections/queues/:presetId',
    name: 'SavedQueueDetail',
    component: () => import('../views/SavedQueueDetailView.vue'),
    props: true,
  },
  {
    path: '/collections/:collectionId',
    name: 'CollectionDetail',
    component: () => import('../views/CollectionDetailView.vue'),
    props: true,
  },
  {
    path: '/actors/:actorId',
    name: 'ActorResources',
    component: () => import('../views/ActorDetailView.vue'),
    props: true,
  },
  {
    path: '/genres/:genreId',
    name: 'GenreResources',
    component: () => import('../views/GenreDetailView.vue'),
    props: true,
  },
  {
    path: '/publishers/:publisherId',
    name: 'PublisherResources',
    component: () => import('../views/PublisherDetailView.vue'),
    props: true,
  },
  {
    path: '/series/:seriesId',
    name: 'SeriesResources',
    component: () => import('../views/SeriesDetailView.vue'),
    props: true,
  },
  {
    path: '/resource/:avid',
    name: 'ResourceDetail',
    component: () => import('../views/ResourceDetailView.vue'),
    props: true,
  },
  {
    path: '/wall',
    name: 'PlaybackWall',
    component: () => import('../views/PlaybackWallView.vue'),
  },
  {
    path: '/add',
    name: 'AddResource',
    component: () => import('../views/AddResourceView.vue'),
  },
  {
    path: '/downloads',
    name: 'Downloads',
    component: () => import('../views/DownloadsView.vue'),
  },
  {
    path: '/recommendations',
    name: 'Recommendations',
    component: () => import('../views/RecommendationsView.vue'),
  },
  {
    path: '/insights',
    name: 'Insights',
    component: () => import('../views/InsightsView.vue'),
  },
  {
    path: '/photos',
    name: 'Photos',
    component: () => import('../views/PhotoLibraryView.vue'),
  },
  {
    path: '/photos/favorites',
    name: 'PhotosFavorites',
    component: () => import('../views/PhotoLibraryView.vue'),
  },
  {
    path: '/photos/albums',
    name: 'PhotosAlbums',
    component: () => import('../views/PhotoLibraryView.vue'),
  },
  {
    path: '/photos/recent',
    name: 'PhotosRecent',
    component: () => import('../views/PhotoLibraryView.vue'),
  },
  {
    path: '/x',
    name: 'XVideos',
    component: () => import('../views/XVideosView.vue'),
  },
  {
    path: '/x/creators',
    name: 'XCreators',
    component: () => import('../views/XGroupsView.vue'),
    props: { kind: 'creators' },
  },
  {
    path: '/x/tags',
    name: 'XTags',
    component: () => import('../views/XGroupsView.vue'),
    props: { kind: 'tags' },
  },
  {
    path: '/x/creators/:creatorId',
    name: 'XCreatorVideos',
    component: () => import('../views/XVideosView.vue'),
    props: true,
  },
  {
    path: '/x/tags/:tagId',
    name: 'XTagVideos',
    component: () => import('../views/XVideosView.vue'),
    props: true,
  },
  {
    path: '/x/:videoId',
    name: 'XVideoDetail',
    component: () => import('../views/XVideoDetailView.vue'),
    props: true,
  },
  {
    path: '/focus-training',
    name: 'FocusTraining',
    component: () => import('../views/FocusTrainingView.vue'),
  },
  {
    path: '/settings',
    name: 'Settings',
    component: () => import('../views/SettingsView.vue'),
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
})

export default router
