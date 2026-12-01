import type { ImageOptimizeOptions } from './imageOptimization'

// Decoding/canvas work is needed only after an image is selected for upload.
// Keep it out of startup while preserving the existing async API and errors.
export async function optimizeImageFile(file: File, options: ImageOptimizeOptions): Promise<File> {
  const optimizer = await import('./imageOptimization')
  return optimizer.optimizeImageFile(file, options)
}
