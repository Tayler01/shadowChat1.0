export type ProfileEdit = { ownerId: string; current: () => boolean }
type Kind = 'profile' | 'avatar' | 'banner'

/** Serialize writes for one account. A new account never waits for a previous account's upload. */
export class ProfileEdits {
  private generation = 0
  private latest = { profile: 0, avatar: 0, banner: 0 }
  private pending: Promise<void> = Promise.resolve()

  invalidate() {
    this.generation += 1
    this.pending = Promise.resolve()
  }

  enqueue<T>(
    ownerId: string,
    kind: Kind,
    stillOwner: () => boolean,
    write: (edit: ProfileEdit) => Promise<T | undefined>,
  ) {
    const generation = this.generation
    const token = ++this.latest[kind]
    const current = () => generation === this.generation && token === this.latest[kind] && stillOwner()
    const request = this.pending.then(() => current() ? write({ ownerId, current }) : undefined)
    this.pending = request.then(() => {}, () => {})
    return request
  }
}

export function ensureProfileOwner(edit: ProfileEdit | undefined, id: string) {
  if (edit && (edit.ownerId !== id || !edit.current())) {
    throw new Error('Your profile changed. Reopen it before saving.')
  }
}
