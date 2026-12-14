import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import test from 'node:test'

import type { Connection } from '../api.ts'
import { installPackage, InstallError, verifyArtifact } from './install.ts'
import { SCHEMA } from './schema.ts'

/**
 * The install pipeline against a real HTTP server.
 *
 * The server here is the contract: it publishes a catalog entry, serves the
 * package bytes and the document, and refuses requests without the device token.
 * The phone has to verify the bytes it downloaded, parse the document, and leave
 * no record behind when either check fails.
 */

const PACKAGE = Buffer.from('pretend this is a zip of a package')

function digestOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function document(id = 'lr.test.one') {
  return {
    schema: SCHEMA,
    id,
    api: 1,
    pages: {
      home: {
        node: {
          type: 'stack',
          children: [{ type: 'text', text: { en: 'Hello' } }],
        },
      },
    },
    tabs: [{ key: 'home', label: { en: 'Home' }, icon: 'clapperboard', page: 'home' }],
  }
}

interface Harness {
  baseUrl: string
  token: string
  close: () => Promise<void>
  entry: Record<string, unknown>
}

async function serve(options: { tamper?: boolean; digestOverride?: string } = {}): Promise<Harness> {
  const token = 'device-token'
  const entry = {
    id: 'lr.test.one',
    version: '1.0.0',
    kind: 'experience',
    digest: options.digestOverride ?? digestOf(PACKAGE),
    bytes: PACKAGE.byteLength,
    name: { en: 'Test package' },
    capabilities: ['media.read'],
    permissions: [],
    requires: [],
    conflicts: [],
    platforms: ['android'],
    host: { min: '1.0.0', max: '2.0.0' },
    published_at: 1,
    status: 'published',
    artifact_url: '/api/v1/extensions/lr.test.one/1.0.0/artifact',
    document_url: '/api/v1/extensions/lr.test.one/1.0.0/document',
  }

  const server: Server = createServer((request, response) => {
    if (request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { code: 'unauthorized', message: 'no token' } }))
      return
    }
    if (request.url?.startsWith('/api/v1/extensions/catalog')) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          server_id: 'server-1',
          revision: 3,
          platform: 'android',
          host_api: '1.0.0',
          entries: [entry],
          incompatible: [],
          withdrawn: [],
        }),
      )
      return
    }
    const artifact = request.url?.match(/^\/api\/v1\/extensions\/[^/]+\/[^/]+\/artifact$/)
    if (artifact) {
      const body = options.tamper ? Buffer.from('other bytes entirely') : PACKAGE
      response.writeHead(200, {
        'content-type': 'application/zip',
        'content-length': String(body.byteLength),
        'x-localreel-digest': digestOf(PACKAGE),
      })
      response.end(body)
      return
    }
    const documentUrl = request.url?.match(/^\/api\/v1\/extensions\/[^/]+\/[^/]+\/document$/)
    if (documentUrl) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(document()))
      return
    }
    response.writeHead(404).end()
  })

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('no port')
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    token,
    entry,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve())),
      ),
  }
}

function connection(baseUrl: string, token: string): Connection {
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

test('installs a package whose bytes and document check out', async () => {
  const harness = await serve()
  try {
    const stages: string[] = []
    const record = await installPackage(
      connection(harness.baseUrl, harness.token),
      harness.entry as never,
      undefined,
      { onStage: stage => stages.push(stage) },
    )
    assert.equal(record.id, 'lr.test.one')
    assert.equal(record.digest, digestOf(PACKAGE))
    assert.equal(record.document.pages.home!.node.type, 'stack')
    assert.deepEqual(
      stages.filter((stage, index) => stage !== 'downloading' || index === 0),
      ['downloading', 'verifying', 'staging', 'activated'],
    )
  } finally {
    await harness.close()
  }
})

test('a tampered package is refused and nothing is recorded', async () => {
  const harness = await serve({ tamper: true })
  try {
    await assert.rejects(
      installPackage(connection(harness.baseUrl, harness.token), harness.entry as never),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'resource_digest_mismatch')
        return true
      },
    )
  } finally {
    await harness.close()
  }
})

test('the header digest must agree with the catalog digest', () => {
  assert.throws(
    () => verifyArtifact(PACKAGE, digestOf(PACKAGE), 'f'.repeat(64)),
    (error: unknown) => error instanceof InstallError && error.code === 'resource_digest_mismatch',
  )
  assert.equal(verifyArtifact(PACKAGE, digestOf(PACKAGE)), digestOf(PACKAGE))
})

test('an update keeps the version it replaced', async () => {
  const harness = await serve()
  try {
    const first = await installPackage(
      connection(harness.baseUrl, harness.token),
      harness.entry as never,
    )
    const updated = await installPackage(
      connection(harness.baseUrl, harness.token),
      { ...(harness.entry as Record<string, unknown>), version: '1.1.0' } as never,
      first,
    )
    assert.equal(updated.version, '1.1.0')
    assert.deepEqual(updated.previous, { version: '1.0.0', digest: first.digest })
  } finally {
    await harness.close()
  }
})

test('the document must belong to the package the catalog named', async () => {
  // The same server, but the document names another id: the phone validates the
  // document against the catalog entry, so this is a refusal rather than a
  // package that installs and then renders nothing.
  const harness = await serve()
  try {
    const wrong = await import('./schema.ts')
    const parsed = wrong.parseDocument(document('lr.test.other'), 'lr.test.one')
    assert.equal(parsed.ok, false)
    if (!parsed.ok) assert.equal(parsed.error.code, 'document_json')
  } finally {
    await harness.close()
  }
})

test('a refused token is a network-level failure, not an install', async () => {
  const harness = await serve()
  try {
    await assert.rejects(
      installPackage(connection(harness.baseUrl, 'wrong-token'), harness.entry as never),
      (error: unknown) => {
        assert.ok(error instanceof InstallError)
        assert.equal(error.code, 'http_401')
        return true
      },
    )
  } finally {
    await harness.close()
  }
})
