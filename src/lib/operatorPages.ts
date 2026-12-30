interface OperatorRow {
  created_at: string
  id: string
}

interface OrderedQuery<T> {
  order(key: 'created_at' | 'id', options: { ascending: boolean }): OrderedQuery<T>
  or(condition: string): OrderedQuery<T>
  limit(size: number): PromiseLike<{ data: T[] | null; error: unknown }>
}

// Never truncate a queue or a history at the PostgREST page boundary. Filter in
// buildQuery before applying the deterministic timestamp + UUID cursor.
export async function readOperatorPages<T extends OperatorRow>(
  buildQuery: () => OrderedQuery<T>,
  ascending = false,
) {
  const result: T[] = []
  const direction = ascending ? 'gt' : 'lt'
  const pageSize = 100
  let last: OperatorRow | null = null
  while (true) {
    let query = buildQuery()
      .order('created_at', { ascending })
      .order('id', { ascending })
    if (last) {
      const { created_at, id } = last
      query = query.or(`created_at.${direction}.${created_at},and(created_at.eq.${created_at},id.${direction}.${id})`)
    }
    const { data, error } = await query.limit(pageSize)
    if (error) throw error
    if (!data?.length) break
    const tail = data[data.length - 1]
    if (tail.id === last?.id) throw new Error('Unable to advance the queue. Try again.')
    result.push(...data)
    if (data.length < pageSize) break
    last = tail
  }
  return result
}

export async function readIdBatches<T>(ids: string[], fetch: (batch: string[]) => Promise<T[]>) {
  const rows: T[] = []
  // Keep query strings below mobile proxy length limits, even for full UUIDs.
  for (let start = 0; start < ids.length; start += 40) {
    rows.push(...await fetch(ids.slice(start, start + 40)))
  }
  return rows
}
