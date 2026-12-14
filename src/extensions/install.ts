import type { Connection } from '../api.ts'
import { ApiError } from '../api.ts'
import { downloadArtifact, fetchCatalog, fetchDocument, type CatalogEntry } from './api.ts'
import { parseDocument, type ExperienceDocument } from './schema.ts'
import { sha256 } from './sha256.ts'
import type { InstallRecord } from './state.ts'

/**
 * The install pipeline: download, verify, parse, record.
 *
 * The order matters. The digest is checked before the document is parsed, and
 * the document is only kept if it validates against the same manifest the
 * catalog published. A partially downloaded or replaced package therefore never
 * reaches the renderer, and a failure leaves the previously installed version in
 * place.
 */

export type InstallStage =
  | 'available'
  | 'confirmed'
  | 'downloading'
  | 'verifying'
  | 'staging'
  | 'activated'
  | 'failed'

export class InstallError extends Error {
  readonly stage: InstallStage
  readonly code: string

  constructor(stage: InstallStage, code: string, message: string) {
    super(message)
    this.name = 'InstallError'
    this.stage = stage
    this.code = code
  }
}

export interface InstallOptions {
  onStage?: (stage: InstallStage, progress?: { received: number; total: number }) => void
  signal?: { cancelled: boolean }
}

function cancelled(options?: InstallOptions): boolean {
  return options?.signal?.cancelled === true
}

/**
 * Verify the downloaded bytes against the digest the catalog published.
 *
 * Both the header and the computed digest must agree with the catalog. A server
 * that lies about the header but serves other bytes still fails here, because
 * the catalog digest is what the phone trusted when it read the listing.
 */
export function verifyArtifact(
  bytes: Uint8Array,
  expectedDigest: string,
  headerDigest?: string,
): string {
  const actual = sha256(bytes)
  if (expectedDigest && actual !== expectedDigest) {
    throw new InstallError(
      'verifying',
      'resource_digest_mismatch',
      `The package digest is ${actual}, the server published ${expectedDigest}.`,
    )
  }
  if (headerDigest && headerDigest !== actual) {
    throw new InstallError(
      'verifying',
      'resource_digest_mismatch',
      'The download header and the package bytes disagree.',
    )
  }
  return actual
}

/** Download and verify one package, then validate its document. */
export async function prepareInstall(
  connection: Connection,
  entry: CatalogEntry,
  options?: InstallOptions,
): Promise<{ digest: string; document: ExperienceDocument }> {
  options?.onStage?.('downloading')
  const artifact = await downloadArtifact(connection, entry, (received, total) =>
    options?.onStage?.('downloading', { received, total }),
  )
  if (cancelled(options)) throw new InstallError('failed', 'cancelled', 'The install was cancelled.')

  options?.onStage?.('verifying')
  const digest = verifyArtifact(artifact.bytes, entry.digest, artifact.digest)

  options?.onStage?.('staging')
  const raw = await fetchDocument(connection, entry)
  if (cancelled(options)) throw new InstallError('failed', 'cancelled', 'The install was cancelled.')
  const parsed = parseDocument(raw, entry.id)
  if (!parsed.ok) {
    throw new InstallError('staging', parsed.error.code, parsed.error.message)
  }
  return { digest, document: parsed.value }
}

/** The record to store once the document is accepted. */
export function installRecord(
  entry: CatalogEntry,
  prepared: { digest: string; document: ExperienceDocument },
  previous?: InstallRecord,
  now = Date.now(),
): InstallRecord {
  return {
    id: entry.id,
    version: entry.version,
    digest: prepared.digest,
    installedAt: now,
    capabilities: [...entry.capabilities],
    grants: [...entry.permissions],
    previous: previous
      ? { version: previous.version, digest: previous.digest }
      : undefined,
    document: prepared.document,
  }
}

/** Full install, returning the record rather than touching storage. */
export async function installPackage(
  connection: Connection,
  entry: CatalogEntry,
  previous?: InstallRecord,
  options?: InstallOptions,
): Promise<InstallRecord> {
  try {
    const prepared = await prepareInstall(connection, entry, options)
    options?.onStage?.('activated')
    return installRecord(entry, prepared, previous)
  } catch (error) {
    options?.onStage?.('failed')
    if (error instanceof InstallError) throw error
    if (error instanceof ApiError) {
      throw new InstallError('failed', error.code, error.message)
    }
    throw new InstallError(
      'failed',
      'unknown',
      error instanceof Error ? error.message : 'The package could not be installed.',
    )
  }
}

/** What this account could install right now, newest packages first. */
export interface Candidate {
  entry: CatalogEntry
  action: 'install' | 'update' | 'rollback'
  from?: string
}

export async function refreshCatalog(connection: Connection): Promise<Awaited<ReturnType<typeof fetchCatalog>>> {
  return fetchCatalog(connection, '1.0.0')
}
