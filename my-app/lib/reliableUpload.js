// Reliable uploads to Supabase Storage (full original files, never resized).
// - Files over 6 MB use Supabase's resumable upload (TUS protocol) in 6 MB chunks:
//   a dropped connection only re-sends the current chunk, and progress is reported per chunk.
// - Smaller files use the normal upload.
// - Every upload is retried (3 attempts, with a short wait) before it counts as failed.
// - If the resumable endpoint can't be used, it falls back to the normal upload.
import { supabase } from '@/lib/supabase'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const CHUNK = 6 * 1024 * 1024 // Supabase requires exactly 6 MB chunks
export const RESUMABLE_OVER = 6 * 1024 * 1024

const wait = ms => new Promise(r => setTimeout(r, ms))
const b64 = s => btoa(unescape(encodeURIComponent(s)))
const alreadyExists = err => /exist|duplicate|409/i.test(`${err?.message || ''} ${err?.statusCode || ''} ${err?.error || ''}`)

async function authHeaders() {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token || ANON_KEY
  return { authorization: `Bearer ${token}`, apikey: ANON_KEY }
}

async function standardUpload(bucket, path, file, onProgress) {
  let last
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || undefined })
    if (!error || (attempt > 1 && alreadyExists(error))) { onProgress?.(file.size); return }
    last = error
    if (/payload too large|maximum allowed size|413/i.test(error.message || '')) break // retrying won't help
    await wait(attempt * 1500)
  }
  throw last
}

async function resumableUpload(bucket, path, file, onProgress) {
  const base = `${SUPABASE_URL}/storage/v1/upload/resumable`
  const create = await fetch(base, {
    method: 'POST',
    headers: {
      ...(await authHeaders()),
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(file.size),
      'Upload-Metadata': [
        `bucketName ${b64(bucket)}`, `objectName ${b64(path)}`,
        `contentType ${b64(file.type || 'application/octet-stream')}`, `cacheControl ${b64('3600')}`,
      ].join(','),
      'x-upsert': 'false',
    },
  })
  if (!create.ok) {
    const text = await create.text().catch(() => '')
    const err = new Error(text || `Upload could not start (${create.status})`)
    err.status = create.status
    throw err
  }
  let loc = create.headers.get('Location')
  if (!loc) { const e = new Error('no-location'); e.fallback = true; throw e }
  if (loc.startsWith('/')) loc = new URL(loc, SUPABASE_URL).toString()

  let offset = 0
  let failures = 0
  while (offset < file.size) {
    try {
      const chunk = file.slice(offset, Math.min(offset + CHUNK, file.size))
      const res = await fetch(loc, {
        method: 'PATCH',
        headers: { ...(await authHeaders()), 'Tus-Resumable': '1.0.0', 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
        body: chunk,
      })
      if (!res.ok) throw new Error(`chunk ${res.status}`)
      offset = Number(res.headers.get('Upload-Offset')) || offset + chunk.size
      failures = 0
      onProgress?.(offset)
    } catch (e) {
      if (++failures > 4) throw new Error(`Connection lost while uploading (${e.message || e})`)
      await wait(failures * 2000)
      // ask the server how much it already has, then carry on from there
      try {
        const head = await fetch(loc, { method: 'HEAD', headers: { ...(await authHeaders()), 'Tus-Resumable': '1.0.0' } })
        const o = Number(head.headers.get('Upload-Offset'))
        if (head.ok && !Number.isNaN(o)) offset = o
      } catch { /* still offline – try again */ }
    }
  }
}

// Upload one file. onProgress(bytesSentForThisFile) is called as it goes.
export async function uploadReliable(bucket, path, file, onProgress) {
  if (file.size > RESUMABLE_OVER && SUPABASE_URL) {
    try { return await resumableUpload(bucket, path, file, onProgress) } catch (e) {
      // Size limits and permissions are real errors; anything else → try the normal upload
      if (e.status === 413 || e.status === 403 || /maximum|too large|exceeded/i.test(e.message || '')) throw e
      if (!e.fallback) console.warn('Resumable upload failed, using normal upload', e)
    }
  }
  return standardUpload(bucket, path, file, onProgress)
}

// Run async jobs with a limit on how many run at once.
export async function runLimited(items, limit, worker) {
  let i = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; await worker(items[idx], idx) }
  })
  await Promise.all(runners)
}
