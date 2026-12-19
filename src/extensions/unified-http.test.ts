import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import test from 'node:test'

import type { Connection } from '../api.ts'
import { ApiError } from '../api.ts'
import {
  fetchCatalog,
  fetchComponentAsset,
  fetchDocument,
  fetchPreview,
  fetchUnifiedCatalog,
  fetchUnifiedDocument,
  type CatalogEntry,
  type PreviewReport,
  type UnifiedEntry,
} from './api.ts'
import {
  installPackage,
  installUnifiedFromCatalog,
  installUnifiedPackage,
  InstallError,
} from './install.ts'
import { SCHEMA } from './schema.ts'
import { emptyAccount } from './state.ts'
import { buildDeviceEnvironment, toCatalogEntry } from './unified.ts'

/**
 * Unified distribution against a local HTTP server that behaves like the T11
 * API: opt-in catalogue, pure preview, per-component document/assets and the
 * old `.lrexp` endpoints side by side.
 *
 * The harness plays the server contract; the phone code under test is the real
 * API client and install pipeline. No device is involved.
 */

const PACKAGE_ID = 'lr.test.unified'
const COMPONENT = 'lr.test.unified.exp'
const LEGACY_ID = 'lr.legacy.one'
const TOKEN = 'device-token'
const V1 = Buffer.from('pretend this is a lrplug archive v1')
const V2 = Buffer.from('pretend this is a lrplug archive v2')
const LEGACY_PACKAGE = Buffer.from('pretend this is a legacy lrexp zip')
const ASSET = Buffer.from('PNG-ish bytes')

function digestOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function document(id = COMPONENT) {
  return {
    schema: SCHEMA,
    id,
    api: 1,
    pages: {
      home: {
        node: { type: 'stack', children: [{ type: 'text', text: { en: 'Unified' } }] },
      },
    },
    tabs: [{ key: 'home', label: { en: 'Home' }, icon: 'clapperboard', page: 'home' }],
  }
}

function unifiedSummary(version: string, bytes: Uint8Array): UnifiedEntry {
  return {
    id: PACKAGE_ID,
    version,
    format: 'localreel.package',
    kind: 'experience',
    digest: digestOf(bytes),
    bytes: bytes.byteLength,
    name: { en: 'Unified sample', zh: '统一示例' },
    description: { en: 'Sample' },
    publisher: 'lr.test',
    license: null,
    roles: ['android'],
    components: [
      {
        id: COMPONENT,
        group: 'experience',
        required: true,
        roles: ['android'],
        runtime: 'declarative',
        permissions: ['history.record'],
        capabilities: ['media.read', 'library.browse', 'history.write'],
        provides: [{ capability: 'history.events', version: '1.0.0' }],
      },
    ],
    status: 'published',
    published_at: 10,
    published_by: 'admin',
    artifact_url: `/api/v1/extensions/${PACKAGE_ID}/${version}/artifact`,
    preview_url: '/api/v1/extensions/preview',
  }
}

function legacyEntry(): Record<string, unknown> {
  return {
    id: LEGACY_ID,
    version: '1.0.0',
    kind: 'experience',
    digest: digestOf(LEGACY_PACKAGE),
    bytes: LEGACY_PACKAGE.byteLength,
    name: { en: 'Legacy one' },
    capabilities: ['media.read'],
    permissions: [],
    requires: [],
    conflicts: [],
    platforms: ['android'],
    host: { min: '1.0.0', max: '2.0.0' },
    published_at: 1,
    published_by: 'admin',
    status: 'published',
    artifact_url: `/api/v1/extensions/${LEGACY_ID}/1.0.0/artifact`,
    document_url: `/api/v1/extensions/${LEGACY_ID}/1.0.0/document`,
  }
}

function normalPreview(version: string, bytes: Uint8Array, overrides: Partial<PreviewReport> = {}): PreviewReport {
  return {
    status: 'applicable',
    blocked_reasons: [],
    package: {
      format: 'localreel.package',
      format_version: 1,
      origin: 'localreel.package/v1',
      id: PACKAGE_ID,
      version,
      publisher: 'lr.test',
      digest: digestOf(bytes),
      signature: 'unverified',
    },
    environment: { role: 'android', platform: 'android', arch: 'arm64', host_api: '1.0.0' },
    selected: [{ component: COMPONENT, group: 'experience', runtime: 'declarative', match: 'exact', required: true }],
    skipped: [],
    rejected: [],
    groups: [],
    dependencies: [
      { capability: 'media.read', range: '^1.0.0', required_by: COMPONENT, required: true, status: 'satisfied', provider: 'host', provider_source: 'host' },
      { capability: 'library.browse', range: '^1.0.0', required_by: COMPONENT, required: true, status: 'satisfied', provider: 'host', provider_source: 'host' },
      { capability: 'history.write', range: '^1.0.0', required_by: COMPONENT, required: true, status: 'satisfied', provider: 'host', provider_source: 'host' },
    ],
    conflicts: [],
    permissions: {
      added: version === '1.2.0' ? ['history.record', 'likes.write'] : ['history.record'],
      existing: [],
      removed: [],
      requires_confirmation: true,
    },
    would_activate: [COMPONENT],
    ...overrides,
  }
}

interface PreviewReply {
  status?: number
  body: unknown
  envelope?: boolean
}

interface HarnessOptions {
  /** Simulate an older server that ignores `include=unified`. */
  catalogUnified?: boolean
  tamper?: boolean
  badDocument?: boolean
  preview?: (id: string, version: string, environment: unknown) => PreviewReply
  versions?: Record<string, Buffer>
}

interface Harness {
  baseUrl: string
  requests: Array<{ method: string; url: string; body?: unknown }>
  artifactHits: number
  unifiedDocumentHits: number
  legacyDocumentHits: number
  previewHits: number
  assetHits: number
  close: () => Promise<void>
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function serve(options: HarnessOptions = {}): Promise<Harness> {
  const versions = options.versions ?? { '1.0.0': V1, '1.2.0': V2 }
  const state = {
    requests: [] as Harness['requests'],
    artifactHits: 0,
    unifiedDocumentHits: 0,
    legacyDocumentHits: 0,
    previewHits: 0,
    assetHits: 0,
  }
  const server: Server = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
      response.writeHead(401, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { code: 'unauthorized', message: 'no token' } }))
      return
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const path = url.pathname
    const entry: { method: string; url: string; body?: unknown } = {
      method: request.method ?? 'GET',
      url: request.url ?? '/',
    }
    state.requests.push(entry)
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers })
      response.end(JSON.stringify(body))
    }

    if (path === '/api/v1/extensions/catalog') {
      const includeUnified = url.searchParams.get('include') === 'unified' && options.catalogUnified !== false
      const body: Record<string, unknown> = {
        server_id: 'server-1',
        revision: 3,
        platform: 'android',
        host_api: '1.0.0',
        entries: [legacyEntry()],
        incompatible: [],
        withdrawn: [],
      }
      if (includeUnified) {
        body.unified = Object.entries(versions)
          .sort(([left], [right]) => (left < right ? -1 : 1))
          .map(([version, bytes]) => unifiedSummary(version, bytes))
        body.unified_withdrawn = [{ id: 'lr.test.gone', version: '0.9.0', at: 7 }]
      }
      json(200, body)
      return
    }

    if (path === '/api/v1/extensions/preview' && request.method === 'POST') {
      state.previewHits += 1
      const raw = await readBody(request)
      let body: { id?: string; version?: string; environment?: unknown } = {}
      try {
        body = JSON.parse(raw) as typeof body
      } catch {
        json(400, { error: { code: 'bad_request', message: 'invalid JSON' } })
        return
      }
      entry.body = body
      const id = body.id ?? ''
      const version = body.version ?? ''
      const bytes = versions[version]
      if (options.preview) {
        const reply = options.preview(id, version, body.environment)
        json(reply.status ?? 200, reply.body, { 'cache-control': 'no-store' })
        return
      }
      if (id === LEGACY_ID) {
        json(409, { error: { code: 'extension_not_unified', message: 'legacy packages use the old path' } })
        return
      }
      if (id !== PACKAGE_ID || !bytes) {
        json(404, { error: { code: 'not_found', message: 'no such unified package' } })
        return
      }
      json(200, normalPreview(version, bytes), { 'cache-control': 'no-store' })
      return
    }

    const componentDocument = path.match(
      /^\/api\/v1\/extensions\/([^/]+)\/([^/]+)\/components\/([^/]+)\/document$/,
    )
    if (componentDocument) {
      state.unifiedDocumentHits += 1
      const component = decodeURIComponent(componentDocument[3]!)
      if (componentDocument[1] !== PACKAGE_ID || !versions[componentDocument[2]!]) {
        json(404, { error: { code: 'not_found', message: 'no such component' } })
        return
      }
      json(200, options.badDocument ? document('lr.test.wrong') : document(component), { 'cache-control': 'no-store' })
      return
    }

    const componentAsset = path.match(
      /^\/api\/v1\/extensions\/([^/]+)\/([^/]+)\/components\/([^/]+)\/assets\/(.+)$/,
    )
    if (componentAsset) {
      state.assetHits += 1
      entry.body = { path: decodeURIComponent(componentAsset[4]!) }
      response.writeHead(200, { 'content-type': 'image/png', 'content-length': String(ASSET.byteLength) })
      response.end(ASSET)
      return
    }

    const legacyDocument = path.match(/^\/api\/v1\/extensions\/([^/]+)\/([^/]+)\/document$/)
    if (legacyDocument) {
      state.legacyDocumentHits += 1
      if (legacyDocument[1] !== LEGACY_ID) {
        json(404, { error: { code: 'not_found', message: 'unified packages use the component document' } })
        return
      }
      json(200, document(LEGACY_ID))
      return
    }

    const artifact = path.match(/^\/api\/v1\/extensions\/([^/]+)\/([^/]+)\/artifact$/)
    if (artifact) {
      const id = artifact[1]!
      const version = artifact[2]!
      if (id === LEGACY_ID) {
        response.writeHead(200, {
          'content-type': 'application/zip',
          'content-length': String(LEGACY_PACKAGE.byteLength),
          'x-localreel-digest': digestOf(LEGACY_PACKAGE),
        })
        response.end(LEGACY_PACKAGE)
        return
      }
      state.artifactHits += 1
      const expected = versions[version]
      if (id !== PACKAGE_ID || !expected) {
        json(404, { error: { code: 'not_found', message: 'no such version' } })
        return
      }
      const body = options.tamper ? Buffer.from('other bytes entirely') : expected
      response.writeHead(200, {
        'content-type': 'application/zip',
        'content-length': String(body.byteLength),
        'x-localreel-digest': digestOf(expected),
      })
      response.end(body)
      return
    }

    response.writeHead(404).end()
  })

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('no port')
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    // Getters keep the counters live while the test mutates the harness state.
    get requests() {
      return state.requests
    },
    get artifactHits() {
      return state.artifactHits
    },
    get unifiedDocumentHits() {
      return state.unifiedDocumentHits
    },
    get legacyDocumentHits() {
      return state.legacyDocumentHits
    },
    get previewHits() {
      return state.previewHits
    },
    get assetHits() {
      return state.assetHits
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve())),
      ),
  }
}

function connection(baseUrl: string, token = TOKEN): Connection {
  return {
    baseUrl,
    token,
    user: {
      id: 1,
      username: 'viewer-a',
      role: 'user',
      enabled: true,
      created_at: 0,
      updated_at: 0,
      last_login_at: null,
    },
  }
}

async function mappedEntry(harness: Harness, version = '1.0.0'): Promise<{ entry: CatalogEntry; preview: PreviewReport }> {
  const harnessConnection = connection(harness.baseUrl)
  const preview = await fetchPreview(harnessConnection, {
    id: PACKAGE_ID,
    version,
    environment: buildDeviceEnvironment(emptyAccount()),
  })
  const summary = unifiedSummary(version, version === '1.2.0' ? V2 : V1)
  return { entry: toCatalogEntry(summary, preview), preview }
}

test('unified catalog is opt-in and an older server falls back to the legacy list', async () => {
  const harness = await serve()
  try {
    const harnessConnection = connection(harness.baseUrl)
    const legacy = await fetchCatalog(harnessConnection, '1.0.0')
    assert.equal(legacy.entries.length, 1)
    assert.equal(legacy.entries[0]!.id, LEGACY_ID)
    assert.equal(legacy.unified, undefined)
    const legacyRequest = harness.requests.find(item => item.url.startsWith('/api/v1/extensions/catalog'))!
    assert.equal(legacyRequest.url, '/api/v1/extensions/catalog?platform=android&host_api=1.0.0')

    const unified = await fetchUnifiedCatalog(harnessConnection, '1.0.0')
    assert.equal(unified.entries.length, 1)
    assert.equal(unified.unified?.length, 2)
    assert.deepEqual(unified.unified?.map(item => item.id), [PACKAGE_ID, PACKAGE_ID])
    assert.deepEqual(unified.unified_withdrawn, [{ id: 'lr.test.gone', version: '0.9.0', at: 7 }])
    const unifiedRequest = harness.requests.filter(item => item.url.startsWith('/api/v1/extensions/catalog'))[1]!
    const query = new URL(unifiedRequest.url, 'http://127.0.0.1').searchParams
    assert.equal(query.get('include'), 'unified')
    assert.equal(query.get('role'), 'android')
    assert.equal(query.get('platform'), 'android')
    assert.equal(query.get('arch'), 'arm64')
    assert.equal(query.get('host_api'), '1.0.0')
  } finally {
    await harness.close()
  }

  // Old server: the same request succeeds with the legacy list only; the
  // client can treat the missing `unified` field as "no unified packages".
  const old = await serve({ catalogUnified: false })
  try {
    const response = await fetchUnifiedCatalog(connection(old.baseUrl), '1.0.0')
    assert.equal(response.entries.length, 1)
    assert.equal(response.unified, undefined)
    assert.equal(response.unified_withdrawn, undefined)
  } finally {
    await old.close()
  }
})

test('preview is a pure POST with environment only and no credentials or device identity', async () => {
  const harness = await serve()
  try {
    const harnessConnection = connection(harness.baseUrl)
    const environment = buildDeviceEnvironment(emptyAccount())
    const preview = await fetchPreview(harnessConnection, { id: PACKAGE_ID, version: '1.0.0', environment })
    assert.equal(preview.status, 'applicable')
    assert.deepEqual(preview.selected.map(item => item.component), [COMPONENT])
    assert.equal(harness.previewHits, 1)
    const request = harness.requests.find(item => item.url === '/api/v1/extensions/preview')!
    assert.equal(request.method, 'POST')
    const body = request.body as { id: string; version: string; environment: Record<string, unknown> }
    assert.deepEqual(Object.keys(body).sort(), ['environment', 'id', 'version'])
    assert.equal(body.id, PACKAGE_ID)
    assert.equal(body.version, '1.0.0')
    const serialized = JSON.stringify(body)
    for (const leak of [TOKEN, harness.baseUrl, 'server-1', 'viewer-a', 'user":1', 'deviceId']) {
      assert.equal(serialized.includes(leak), false, `preview body must not carry ${leak}`)
    }
    // A legacy package is refused by the preview endpoint (409), never
    // disguised as a unified one.
    await assert.rejects(
      fetchPreview(harnessConnection, { id: LEGACY_ID, version: '1.0.0', environment }),
      (error: unknown) =>
        error instanceof ApiError && error.status === 409 && error.code === 'extension_not_unified',
    )
  } finally {
    await harness.close()
  }
})

test('component documents and assets use their own safe paths', async () => {
  const harness = await serve()
  try {
    const harnessConnection = connection(harness.baseUrl)
    const entry = { id: PACKAGE_ID, version: '1.0.0', component: COMPONENT }

    const raw = await fetchUnifiedDocument(harnessConnection, entry)
    assert.equal((raw as { id: string }).id, COMPONENT)
    assert.equal(harness.unifiedDocumentHits, 1)
    assert.equal(harness.legacyDocumentHits, 0)
    const docRequest = harness.requests.find(item => item.url.includes('/components/'))!
    assert.equal(docRequest.url, `/api/v1/extensions/${PACKAGE_ID}/1.0.0/components/${COMPONENT}/document`)

    const asset = await fetchComponentAsset(harnessConnection, entry, COMPONENT, 'assets/logo.png')
    assert.deepEqual(Buffer.from(asset.bytes), ASSET)
    assert.equal(asset.contentType, 'image/png')
    const assetRequest = harness.requests.find(item => item.url.includes('/assets/'))!
    assert.equal(assetRequest.url, `/api/v1/extensions/${PACKAGE_ID}/1.0.0/components/${COMPONENT}/assets/assets/logo.png`)

    // Traversal, absolute paths and drive-letter paths are refused before any
    // request is made.
    for (const path of ['../secret', 'assets/../secret', 'assets\\logo.png', '/etc/passwd', 'C:/secret', 'a:b']) {
      await assert.rejects(
        fetchComponentAsset(harnessConnection, entry, COMPONENT, path),
        (error: unknown) => error instanceof ApiError && error.code === 'unsafe_path',
      )
    }
    assert.equal(harness.assetHits, 1)

    // The old document endpoint does not hand out a unified package, and the
    // new component endpoint is the only way in.
    await assert.rejects(
      fetchDocument(harnessConnection, { id: PACKAGE_ID, version: '1.0.0' }),
      (error: unknown) => error instanceof ApiError && error.status === 404,
    )
  } finally {
    await harness.close()
  }
})

test('a unified package installs after whole-package digest and component document checks', async () => {
  const harness = await serve()
  try {
    const harnessConnection = connection(harness.baseUrl)
    const { entry } = await mappedEntry(harness)
    const stages: string[] = []
    const record = await installUnifiedPackage(harnessConnection, entry, undefined, {
      onStage: stage => stages.push(stage),
    })
    assert.equal(record.id, PACKAGE_ID)
    assert.equal(record.version, '1.0.0')
    assert.equal(record.digest, digestOf(V1))
    assert.equal(record.format, 'localreel.package')
    assert.equal(record.component, COMPONENT)
    assert.equal(record.publisher, 'lr.test')
    assert.deepEqual(record.provides, ['history.events'])
    assert.deepEqual(record.capabilities, ['history.write', 'library.browse', 'media.read'])
    assert.deepEqual(record.grants, ['history.record'])
    assert.equal(record.document.id, COMPONENT)
    assert.equal(record.document.pages.home!.node.type, 'stack')
    assert.deepEqual(
      stages.filter((stage, index) => stage !== 'downloading' || index === 0),
      ['downloading', 'verifying', 'staging', 'activated'],
    )
    assert.equal(harness.artifactHits, 1)
    assert.equal(harness.unifiedDocumentHits, 1)
    assert.equal(harness.legacyDocumentHits, 0)

    // Update: the previous record is kept for rollback, and the new document
    // belongs to the component, not the package id.
    const next = await mappedEntry(harness, '1.2.0')
    const updated = await installUnifiedPackage(harnessConnection, next.entry, record)
    assert.equal(updated.version, '1.2.0')
    assert.equal(updated.digest, digestOf(V2))
    assert.deepEqual(updated.previous, { version: '1.0.0', digest: digestOf(V1) })
    assert.equal(updated.document.id, COMPONENT)

    // The legacy path is still the legacy path: `/document`, not a component
    // path, and a record without unified fields.
    const legacy = (await fetchCatalog(harnessConnection, '1.0.0')).entries[0]!
    const legacyRecord = await installPackage(harnessConnection, legacy)
    assert.equal(legacyRecord.id, LEGACY_ID)
    assert.equal(legacyRecord.format, undefined)
    assert.equal(legacyRecord.document.id, LEGACY_ID)
    assert.equal(harness.legacyDocumentHits, 1)
  } finally {
    await harness.close()
  }
})

test('a tampered artifact or a document for another component is refused before any record', async () => {
  const tampered = await serve({ tamper: true })
  try {
    const harnessConnection = connection(tampered.baseUrl)
    const { entry } = await mappedEntry(tampered)
    await assert.rejects(
      installUnifiedPackage(harnessConnection, entry),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.stage, 'verifying')
        assert.equal(error.code, 'resource_digest_mismatch')
        return true
      },
    )
    // The digest is checked before the component document is requested.
    assert.equal(tampered.artifactHits, 1)
    assert.equal(tampered.unifiedDocumentHits, 0)
  } finally {
    await tampered.close()
  }

  const badDoc = await serve({ badDocument: true })
  try {
    const harnessConnection = connection(badDoc.baseUrl)
    const { entry } = await mappedEntry(badDoc)
    await assert.rejects(
      installUnifiedPackage(harnessConnection, entry),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.stage, 'staging')
        assert.equal(error.code, 'document_json')
        assert.match(error.message, /does not match manifest id/)
        return true
      },
    )
    assert.equal(badDoc.artifactHits, 1)
    assert.equal(badDoc.unifiedDocumentHits, 1)
  } finally {
    await badDoc.close()
  }
})

test('a blocked or multi-component preview stops the install before any download', async () => {
  const blocked = await serve({
    preview: (_id, version, _environment) => ({
      body: normalPreview(version, V1, {
        status: 'blocked',
        blocked_reasons: ['missing_required_capability'],
      }),
    }),
  })
  try {
    const harnessConnection = connection(blocked.baseUrl)
    const environment = buildDeviceEnvironment(emptyAccount())
    const preview = await fetchPreview(harnessConnection, { id: PACKAGE_ID, version: '1.0.0', environment })
    const entry = toCatalogEntry(unifiedSummary('1.0.0', V1), preview)
    assert.equal(entry.incompatible, 'missing_required_capability')
    await assert.rejects(
      installUnifiedFromCatalog(harnessConnection, entry, environment, { confirmedPermissions: true }),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'missing_required_capability')
        return true
      },
    )
    // One preview when mapping the catalogue entry, one fresh check at install.
    assert.equal(blocked.previewHits, 2)
    assert.equal(blocked.artifactHits, 0)
    assert.equal(blocked.unifiedDocumentHits, 0)
  } finally {
    await blocked.close()
  }

  const multiple = await serve({
    preview: (_id, version, _environment) => ({
      body: normalPreview(version, V1, {
        selected: [
          { component: COMPONENT, group: 'experience', runtime: 'declarative', match: 'exact', required: true },
          { component: 'lr.test.unified.exp2', group: 'experience', runtime: 'declarative', match: 'exact', required: true },
        ],
      }),
    }),
  })
  try {
    const harnessConnection = connection(multiple.baseUrl)
    const environment = buildDeviceEnvironment(emptyAccount())
    const preview = await fetchPreview(harnessConnection, { id: PACKAGE_ID, version: '1.0.0', environment })
    const entry = toCatalogEntry(unifiedSummary('1.0.0', V1), preview)
    assert.equal(entry.incompatible, 'multiple_components_unsupported')
    await assert.rejects(
      installUnifiedFromCatalog(harnessConnection, entry, environment, { confirmedPermissions: true }),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'multiple_components_unsupported')
        return true
      },
    )
    assert.equal(multiple.artifactHits, 0)
  } finally {
    await multiple.close()
  }
})

test('confirmation of an older permission list cannot authorize new preview permissions', async () => {
  const harness = await serve()
  try {
    const { entry } = await mappedEntry(harness, '1.0.0')
    assert.ok(entry.permissions.length > 0)
    await assert.rejects(
      installUnifiedFromCatalog(connection(harness.baseUrl), { ...entry, permissions: [] },
        buildDeviceEnvironment(emptyAccount()), { confirmedPermissions: true }),
      (error: unknown) => error instanceof InstallError && error.code === 'permission_confirmation_required',
    )
    assert.equal(harness.artifactHits, 0)
    assert.equal(harness.unifiedDocumentHits, 0)
  } finally {
    await harness.close()
  }
})

test('new permissions need confirmation, and an update re-confirms without losing the old record', async () => {
  const harness = await serve()
  try {
    const harnessConnection = connection(harness.baseUrl)
    const environment = buildDeviceEnvironment(emptyAccount())
    const first = await mappedEntry(harness, '1.0.0')

    // Without the confirmation the dialog would provide, nothing is downloaded.
    await assert.rejects(
      installUnifiedFromCatalog(harnessConnection, first.entry, environment),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'permission_confirmation_required')
        return true
      },
    )
    assert.equal(harness.artifactHits, 0)
    assert.equal(harness.unifiedDocumentHits, 0)

    const record = await installUnifiedFromCatalog(harnessConnection, first.entry, environment, {
      confirmedPermissions: true,
    })
    assert.equal(record.version, '1.0.0')
    assert.equal(harness.artifactHits, 1)

    const second = await mappedEntry(harness, '1.2.0')
    assert.equal(second.preview.permissions?.added?.length, 2)
    await assert.rejects(
      installUnifiedFromCatalog(harnessConnection, second.entry, environment, { previous: record }),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'permission_confirmation_required')
        return true
      },
    )
    assert.equal(harness.artifactHits, 1, 'a refused update downloads nothing')
    const updated = await installUnifiedFromCatalog(harnessConnection, second.entry, environment, {
      previous: record,
      confirmedPermissions: true,
    })
    assert.equal(updated.version, '1.2.0')
    assert.deepEqual(updated.previous, { version: '1.0.0', digest: digestOf(V1) })
    assert.deepEqual(updated.grants, ['history.record', 'likes.write'])
  } finally {
    await harness.close()
  }
})

test('a preview error becomes an install failure, not a silent legacy download', async () => {
  const harness = await serve({
    preview: () => ({ status: 404, body: { error: { code: 'not_found', message: 'withdrawn' } } }),
  })
  try {
    const harnessConnection = connection(harness.baseUrl)
    const environment = buildDeviceEnvironment(emptyAccount())
    const entry = toCatalogEntry(unifiedSummary('1.0.0', V1), normalPreview('1.0.0', V1))
    await assert.rejects(
      installUnifiedFromCatalog(harnessConnection, entry, environment, { confirmedPermissions: true }),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'not_found')
        return true
      },
    )
    assert.equal(harness.artifactHits, 0)
    assert.equal(harness.unifiedDocumentHits, 0)
  } finally {
    await harness.close()
  }
})

test('fetchPreview tolerates a wrapped report and fetchUnifiedDocument requires a component', async () => {
  const harness = await serve({
    preview: (_id, version, _environment) => ({
      body: { preview: normalPreview(version, V1) },
      envelope: true,
    }),
  })
  try {
    const harnessConnection = connection(harness.baseUrl)
    const preview = await fetchPreview(harnessConnection, {
      id: PACKAGE_ID,
      version: '1.0.0',
      environment: buildDeviceEnvironment(emptyAccount()),
    })
    assert.equal(preview.status, 'applicable')
    await assert.rejects(
      fetchUnifiedDocument(harnessConnection, { id: PACKAGE_ID, version: '1.0.0' }),
      (error: unknown) => error instanceof ApiError && error.code === 'component_missing',
    )
  } finally {
    await harness.close()
  }
})
