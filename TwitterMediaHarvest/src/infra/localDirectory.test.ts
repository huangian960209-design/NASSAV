import {
  type WritableDirectory,
  getDirectory,
  getJob,
  newDirectoryJobId,
  safeSegments,
  saveJob,
  setDirectory,
  validateMediaUrl,
  writeMedia,
} from './localDirectory'

describe('local directory downloads', () => {
  it('keeps photo selection separate and falls back when cleared', async () => {
    await setDirectory({ name: 'videos' } as WritableDirectory)
    await setDirectory({ name: 'photos' } as WritableDirectory, 'photo')
    expect((await getDirectory('photo'))?.name).toBe('photos')
    expect((await getDirectory())?.name).toBe('videos')
    await setDirectory(undefined, 'photo')
    expect((await getDirectory('photo'))?.name).toBe('videos')
    await setDirectory(undefined)
  })
  it('uses a separate thumbnail directory and falls back to media when cleared', async () => {
    await setDirectory({ name: 'videos' } as WritableDirectory)
    expect((await getDirectory('thumbnail'))?.name).toBe('videos')
    await setDirectory({ name: 'covers' } as WritableDirectory, 'thumbnail')
    expect((await getDirectory('thumbnail'))?.name).toBe('covers')
    expect((await getDirectory())?.name).toBe('videos')
    await setDirectory(undefined, 'thumbnail')
    expect((await getDirectory('thumbnail'))?.name).toBe('videos')
    await setDirectory(undefined)
  })
  it.each([
    '../file.jpg',
    '/file.jpg',
    'folder/../file.jpg',
    'C:\\file.jpg',
    'folder//file.jpg',
  ])('rejects unsafe path %s', value => {
    expect(() => safeSegments(value)).toThrow()
  })
  it.each([
    'https://pbs.twimg.com/media/image.jpg',
    'https://video.twimg.com/video.mp4',
  ])('accepts X media %s', value => {
    expect(() => validateMediaUrl(value)).not.toThrow()
  })
  it.each([
    'http://video.twimg.com/a',
    'https://video.twimg.com.evil.test/a',
    'file:///a',
  ])('rejects unexpected URL %s', value => {
    expect(() => validateMediaUrl(value)).toThrow()
  })
  it('persists a job across database connections', async () => {
    const job = {
      id: newDirectoryJobId(),
      url: 'https://pbs.twimg.com/a.jpg',
      filename: 'a.jpg',
      fileSize: 0,
      state: 'queued' as const,
    }
    expect(Number.isSafeInteger(job.id)).toBe(true)
    expect(job.id).toBeLessThan(0)
    await saveJob(job)
    expect(await getJob(job.id)).toEqual(job)
  })
  it('streams bytes to the selected directory and closes the writer', async () => {
    const chunks: Uint8Array[] = []
    const close = jest.fn()
    const file = {
      createWritable: jest.fn(
        async () =>
          new WritableStream<Uint8Array>({
            write(chunk) {
              chunks.push(chunk)
            },
            close,
          })
      ),
    }
    const getFileHandle = jest.fn(async () => file)
    const directory = { getFileHandle } as unknown as WritableDirectory
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3])))
    try {
      const size = await writeMedia(
        directory,
        {
          id: -1,
          url: 'https://pbs.twimg.com/a.jpg',
          filename: 'a.jpg',
          fileSize: 0,
          state: 'running',
        },
        new AbortController().signal,
        jest.fn()
      )
      expect(size).toBe(3)
      expect(getFileHandle).toHaveBeenCalledWith('a.jpg', { create: true })
      expect(chunks[0]).toEqual(new Uint8Array([1, 2, 3]))
      expect(close).toHaveBeenCalledTimes(1)
    } finally {
      fetchMock.mockRestore()
    }
  })
  it('does not open or overwrite a file when the HTTP request fails', async () => {
    const getFileHandle = jest.fn()
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(null, { status: 403 }))
    try {
      await expect(
        writeMedia(
          { getFileHandle } as unknown as WritableDirectory,
          {
            id: -2,
            url: 'https://pbs.twimg.com/a.jpg',
            filename: 'a.jpg',
            fileSize: 0,
            state: 'running',
          },
          new AbortController().signal,
          jest.fn()
        )
      ).rejects.toThrow('403')
      expect(getFileHandle).not.toHaveBeenCalled()
    } finally {
      fetchMock.mockRestore()
    }
  })
})
