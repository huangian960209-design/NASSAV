import {
  chooseDirectory,
  getDirectory,
  setDirectory,
} from '#infra/localDirectory'
import { Button, Text, VStack } from '@chakra-ui/react'
import React, { useEffect, useState } from 'react'
import Browser from 'webextension-polyfill'

export default function LocalDirectoryControl({
  destination,
}: { destination?: 'thumbnail' | 'photo' } = {}) {
  const thumbnail = destination === 'thumbnail'
  const [name, setName] = useState('尚未選擇')
  const [error, setError] = useState('')
  useEffect(() => {
    void getDirectory(destination)
      .then(handle => setName(handle?.name ?? '尚未選擇'))
      .catch(() => setError('無法讀取資料夾設定。'))
  }, [destination])
  return (
    <VStack
      align="start"
      width="100%"
      spacing={3}
      paddingX={thumbnail ? 0 : 6}
      paddingY={thumbnail ? 4 : 6}
    >
      <Text
        fontSize={thumbnail ? 'xl' : '1.5em'}
        fontWeight="bold"
        lineHeight="none"
      >
        {thumbnail
          ? '影片縮圖儲存資料夾'
          : destination === 'photo'
            ? '照片下載資料夾'
            : '本機下載資料夾'}
      </Text>
      <Text>目前資料夾：{name}</Text>
      <Text>
        {thumbnail
          ? '可為影片縮圖與推文資訊 HTML 選擇獨立資料夾；未指定時沿用本機下載資料夾。設定會立即儲存。'
          : destination === 'photo'
            ? '一般照片會儲存於此；未指定時沿用本機下載資料夾，不影響影片、縮圖及 HTML。'
            : '影片儲存於此；未另指定位置的照片也會沿用此資料夾。設定會立即儲存。'}
      </Text>
      <Button
        type="button"
        onClick={async () => {
          try {
            const handle = await chooseDirectory(destination)
            setName(handle.name)
            setError('')
            await Browser.action.setBadgeText({ text: '' })
          } catch (reason) {
            if (
              !(reason instanceof DOMException && reason.name === 'AbortError')
            )
              setError(String(reason))
          }
        }}
      >
        {thumbnail
          ? '選擇縮圖資料夾'
          : destination === 'photo'
            ? '選擇照片資料夾'
            : '選擇資料夾'}
      </Button>
      {destination && (
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            try {
              await setDirectory(undefined, destination)
              const handle = await getDirectory()
              setName(handle?.name ?? '尚未選擇')
              setError('')
            } catch (reason) {
              setError(String(reason))
            }
          }}
        >
          改用本機下載資料夾
        </Button>
      )}
      <Text>
        下載會在背景儲存，不另開分頁。若瀏覽器要求重新授權，請返回此處選擇資料夾後重試；同名檔案會覆蓋。
      </Text>
      {error && <Text role="alert">{error}</Text>}
    </VStack>
  )
}
