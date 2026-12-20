import type { Connection } from '../api'
import { fetchPreview, fetchUnifiedCatalog, fetchUnifiedDocument } from './api'
import {
  buildAndroidRuntimeCatalog,
  isOfflineTransportError,
  offlineAndroidCatalog,
  type AndroidRuntimeTransports,
  type RuntimeCatalogResult,
} from './runtimeCatalog'
import { HOST_API } from './schema'
import type { AccountState } from './state'
import { buildDeviceEnvironment } from './unified'

const transports: AndroidRuntimeTransports = {
  fetchCatalog: connection => fetchUnifiedCatalog(connection as Connection, HOST_API),
  preview: (connection, request) => fetchPreview(connection as Connection, request),
  fetchDocument: (connection, id, version, component) =>
    fetchUnifiedDocument(connection as Connection, { id, version, component }),
}

/**
 * Load the server's unified Android experience documents for the default
 * interface shell. Without a connection the bundled release catalog is the
 * documented offline recovery source. An online empty catalog stays empty.
 */
export async function loadAndroidRuntimeCatalog(
  connection: Connection | null,
  bundledCatalog: unknown,
  account: AccountState,
  arch: string,
): Promise<RuntimeCatalogResult> {
  if (!connection) return offlineAndroidCatalog('server unavailable: not connected', bundledCatalog)
  try {
    const response = await fetchUnifiedCatalog(connection, HOST_API, arch)
    const environment = buildDeviceEnvironment(account, { arch })
    return await buildAndroidRuntimeCatalog(response, environment, connection, transports)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (isOfflineTransportError(error)) return offlineAndroidCatalog(`server catalog unavailable: ${message}`, bundledCatalog)
    return { catalog: [], source: 'server', revision: null, diagnostics: [`server catalog rejected: ${message}`] }
  }
}
