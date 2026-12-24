// Chat media: images, audio and video travel to the model as real content parts (image_url, input_audio, video_url),
// never as an unreadable file name. What a model accepts is the provider's call (llm.ts maps its refusal); this
// module only reads the stored file and keeps one request inside a sane payload budget.
import { readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { BilimindError, type ContentPart } from '@bilimind/engine/contracts'
import type { Row } from '../store.ts'

export type MediaKind = 'image' | 'audio' | 'video'

export interface MediaAttachment {
  kind: MediaKind
  label: string
  mime: string
  bytes: number
  part: ContentPart
}

export const MAX_MEDIA_BYTES = 8 * 1024 * 1024
export const MAX_MEDIA_TOTAL_BYTES = 16 * 1024 * 1024

const AUDIO_FORMATS: Record<string, string> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
}

export function mediaKindOf(mime: string): MediaKind | null {
  const m = mime.toLowerCase()
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('audio/')) return 'audio'
  if (m.startsWith('video/')) return 'video'
  return null
}

const mb = (bytes: number): string => (bytes / 1_048_576).toFixed(1)

/**
 * The stored file for an attachment as a provider content part, or null when there is no media to send (not a media
 * mime, or the file is gone: the caller then treats it like any other unreadable attachment).
 */
export function readMedia(item: Row, filesDir: string, label: string, kind: MediaKind, usedBytes: number): MediaAttachment | null {
  const stored = item.meta?.path
  if (typeof stored !== 'string' || !stored) return null
  // Only the name: `meta` is client-writable, and this must never read outside the files folder.
  const path = join(filesDir, basename(stored))
  let size: number
  try { size = statSync(path).size } catch { return null }
  if (size > MAX_MEDIA_BYTES || usedBytes + size > MAX_MEDIA_TOTAL_BYTES) {
    const limit = size > MAX_MEDIA_BYTES ? MAX_MEDIA_BYTES : MAX_MEDIA_TOTAL_BYTES
    throw new BilimindError(
      `"${label}" is too big to send to the model (${mb(size)} MB; the limit is ${Math.round(limit / 1_048_576)} MB). Attach a smaller file, or remove it and ask again.`,
      undefined,
      { category: 'attachment_too_large', details: { retryable: false, capability: kind, label, bytes: size } },
    )
  }
  const mime = String(item.meta?.mime ?? '').toLowerCase()
  if (kind === 'audio' && !AUDIO_FORMATS[mime]) {
    throw new BilimindError(
      `This audio file (${mime || 'unknown format'}) can't be sent to the model as audio. Use WAV or MP3, or remove it and ask again.`,
      undefined,
      { category: 'unsupported_media_format', details: { retryable: false, capability: 'audio', label, mime } },
    )
  }
  let bytes: Buffer
  try { bytes = readFileSync(path) } catch { return null }
  const data = bytes.toString('base64')
  const part: ContentPart = kind === 'image'
    ? { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }
    : kind === 'audio'
      ? { type: 'input_audio', input_audio: { data, format: AUDIO_FORMATS[mime]! } }
      : { type: 'video_url', video_url: { url: `data:${mime};base64,${data}` } }
  return { kind, label, mime, bytes: bytes.length, part }
}
