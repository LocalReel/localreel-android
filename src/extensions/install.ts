import type { Connection } from '../api.ts'
import { ApiError } from '../api.ts'
import {
  downloadArtifact,
  fetchCatalog,
  fetchDocument,
  fetchPreview,
  fetchUnifiedDocument,
  type CatalogEntry,
  type DeviceEnvironment,
  type PreviewReport,
} from './api.ts'
import { parseDocument, type ExperienceDocument } from './schema.ts'
import { sha256 } from './sha256.ts'
import type { InstallRecord } from './state.ts'
import { planUnifiedInstall } from './unified.ts'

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
  const record: InstallRecord = {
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
  // Remember package dependencies with the install so a later removal can be
  // recognised without the catalogue (or offline) and fall back to the default
  // interface instead of composing half a bar. Legacy entries without
  // dependencies keep exactly the record shape they had before.
  if (entry.requires.length > 0) record.requires = entry.requires.map(dep => ({ ...dep }))
  if (entry.conflicts.length > 0) record.conflicts = [...entry.conflicts]
  return record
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

/** A unified component document plus the whole-package digest it arrived with. */
export interface PreparedUnifiedInstall {
  digest: string
  component: string
  document: ExperienceDocument
}

/**
 * Download, verify and validate one unified component.
 *
 * The whole `.lrplug` bytes are checked against the digest the catalogue
 * published before the component document is requested, and the document is
 * validated against the component id (`document.id == component`), not the
 * package id. A tampered archive, a wrong component or a document from another
 * package therefore fails before any record exists.
 */
export async function prepareUnifiedInstall(
  connection: Connection,
  entry: CatalogEntry,
  options?: InstallOptions,
): Promise<PreparedUnifiedInstall> {
  if (entry.format !== 'localreel.package' || !entry.component) {
    throw new InstallError('failed', 'component_missing', 'The package has no selected declarative component.')
  }
  const component = entry.component
  options?.onStage?.('downloading')
  const artifact = await downloadArtifact(connection, entry, (received, total) =>
    options?.onStage?.('downloading', { received, total }),
  )
  if (cancelled(options)) throw new InstallError('failed', 'cancelled', 'The install was cancelled.')

  options?.onStage?.('verifying')
  const digest = verifyArtifact(artifact.bytes, entry.digest, artifact.digest)

  options?.onStage?.('staging')
  const raw = await fetchUnifiedDocument(connection, entry, component)
  if (cancelled(options)) throw new InstallError('failed', 'cancelled', 'The install was cancelled.')
  const parsed = parseDocument(raw, component)
  if (!parsed.ok) {
    throw new InstallError('staging', parsed.error.code, parsed.error.message)
  }
  return { digest, component, document: parsed.value }
}

/** The record to store for a unified package once its component document is accepted. */
export function unifiedInstallRecord(
  entry: CatalogEntry,
  prepared: PreparedUnifiedInstall,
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
    previous: previous ? { version: previous.version, digest: previous.digest } : undefined,
    format: entry.format,
    component: prepared.component,
    publisher: entry.publisher ?? null,
    provides: [...(entry.provides ?? [])],
    document: prepared.document,
  }
}

/** Full unified install, returning the record rather than touching storage. */
export async function installUnifiedPackage(
  connection: Connection,
  entry: CatalogEntry,
  previous?: InstallRecord,
  options?: InstallOptions,
): Promise<InstallRecord> {
  try {
    const prepared = await prepareUnifiedInstall(connection, entry, options)
    options?.onStage?.('activated')
    return unifiedInstallRecord(entry, prepared, previous)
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

/** Options for the device-side unified install flow. */
export interface UnifiedInstallFlowOptions extends InstallOptions {
  previous?: InstallRecord
  /** The confirmation dialog already showed the permissions the preview added. */
  confirmedPermissions?: boolean
}

/**
 * The whole unified install decision, against a live preview.
 *
 * Re-evaluate first, then plan, then require confirmation for newly added
 * permissions, and only then download. A stale catalogue entry that now blocks
 * (missing dependency, conflict), selects zero or several components, or asks
 * for a new permission therefore never reaches the artifact download. Kept as
 * one function so the refusal path is testable against a real HTTP fixture.
 */
export async function installUnifiedFromCatalog(
  connection: Connection,
  entry: CatalogEntry,
  environment: DeviceEnvironment,
  options: UnifiedInstallFlowOptions = {},
): Promise<InstallRecord> {
  if (entry.format !== 'localreel.package') {
    throw new InstallError('failed', 'component_missing', 'The package is not a unified experience.')
  }
  let preview: PreviewReport
  try {
    preview = await fetchPreview(connection, {
      id: entry.id,
      version: entry.version,
      environment,
    })
  } catch (cause) {
    if (cause instanceof ApiError) throw new InstallError('failed', cause.code, cause.message)
    throw new InstallError(
      'failed',
      'preview_failed',
      cause instanceof Error ? cause.message : 'The package could not be previewed.',
    )
  }
  const plan = planUnifiedInstall(preview, entry)
  if (!plan.ok) throw new InstallError('failed', plan.code, plan.message)
  // The dialog showed the catalog entry. A new preview may narrow that
  // permission set, but must never extend the approval to undisclosed grants.
  const undisclosed = plan.plan.permissions.some(permission => !entry.permissions.includes(permission))
  if (undisclosed || (plan.plan.requiresConfirmation && options.confirmedPermissions !== true)) {
    throw new InstallError(
      'failed',
      'permission_confirmation_required',
      'This package asks for new permissions. Confirm them before installing.',
    )
  }
  const effective: CatalogEntry = {
    ...entry,
    component: plan.plan.component,
    permissions: plan.plan.permissions,
    capabilities: plan.plan.capabilities,
  }
  return installUnifiedPackage(connection, effective, options.previous, options)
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
