// These suffixes are reserved children of a uniquely generated upload path.
// Persisting the original path is sufficient to retry cleanup of the whole asset.
export const getChatUploadCleanupPaths = (path: string) => [path, `${path}.preview.webp`, `${path}.preview.jpg`, `${path}.preview.png`]

