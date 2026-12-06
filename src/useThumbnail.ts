import { useEffect, useState } from 'react'
import { Directory, File, Paths } from 'expo-file-system'

import { authHeaders, thumbnailUrl, type Connection } from './api'

/**
 * Thumbnails need the device token, and Android's plain `<Image>` does not
 * reliably attach request headers. Download the bytes once into the cache with
 * the authenticated client and render the local file instead. The file name is
 * the server's thumbnail name, which already contains the source size and
 * modification time, so a changed thumbnail is a different file.
 */
const cache = new Directory(Paths.cache, 'localreel-thumbs')

function ensureCache(): void {
  try {
    cache.create({ intermediates: true, idempotent: true })
  } catch {
    // The cache directory can already exist; a failure is retried on download.
  }
}

export function useThumbnail(
  connection: Connection | null,
  path: string | null | undefined,
): string | null {
  const [uri, setUri] = useState<string | null>(null)

  useEffect(() => {
    if (!connection || !path) {
      setUri(null)
      return
    }
    const remote = thumbnailUrl(connection, path)
    if (!remote) {
      setUri(null)
      return
    }
    ensureCache()
    const name = path.split('/').pop() ?? 'thumbnail.jpg'
    const file = new File(cache, name)
    if (file.exists) {
      setUri(file.uri)
      return
    }
    let active = true
    File.downloadFileAsync(remote, file, {
      headers: authHeaders(connection),
      idempotent: true,
    })
      .then(downloaded => {
        if (active) setUri(downloaded.uri)
      })
      .catch(() => {
        if (active) setUri(null)
      })
    return () => {
      active = false
    }
  }, [connection, path])

  return uri
}
