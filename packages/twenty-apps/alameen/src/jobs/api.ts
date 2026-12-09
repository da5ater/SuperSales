import { type Amount, FOREIGN } from 'src/jobs/match';

// The jobs' only I/O: GraphQL on the workspace the function runs in. Twenty hands each run a token
// scoped to that workspace (TWENTY_APP_ACCESS_TOKEN), so no query can reach another workspace.

export type Money = { amountMicros: number | string | null; currencyCode: string | null } | null;

// Twenty's QUERY_MAX_RECORDS: a read page, a create and an update each take at most this many rows.
export const MAX_ROWS = 200;
// Writes in flight at once. Twenty refuses two of the same mutation in one document, so rows that each
// need their own value cost one request each; running them side by side keeps a big night inside the timeout.
export const WRITE_CONCURRENCY = 8;

export const chunks = <T>(rows: readonly T[], size = MAX_ROWS): T[][] =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

const inPool = async <T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};

// A filter field that lets a read see soft-deleted records too.
export const WITH_DELETED = 'and: [{ or: [{ deletedAt: { is: NULL } }, { deletedAt: { is: NOT_NULL } }] }]';

export const createApi = () => {
  let calls = 0;

  // `endpoint` is graphql for records, metadata for Twenty's schema, menu and layouts.
  const request = async <T>(endpoint: 'graphql' | 'metadata', query: string, variables: Record<string, unknown>): Promise<T> => {
    calls++;
    const response = await fetch(`${process.env.TWENTY_API_URL}/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({ query, variables }),
    });
    const body = await response.json();

    if (!response.ok || body.errors?.length) {
      throw new Error(`GraphQL ${endpoint} ${response.status}: ${JSON.stringify(body.errors ?? body)}`);
    }
    return body.data as T;
  };
  const gql = <T>(query: string, variables: Record<string, unknown> = {}) => request<T>('graphql', query, variables);
  const metadata = <T>(query: string, variables: Record<string, unknown> = {}) => request<T>('metadata', query, variables);

  // Every record of `plural` matching `filter` (a GraphQL literal), a page of MAX_ROWS at a time.
  const readAll = async <T>(plural: string, fields: string, filter = '{}'): Promise<T[]> => {
    const rows: T[] = [];
    let after: string | null = null;

    do {
      const page: Record<string, { edges: { node: T }[]; pageInfo: { hasNextPage: boolean; endCursor: string } }> = await gql(
        `query($after: String) { ${plural}(first: ${MAX_ROWS}, after: $after, filter: ${filter}) {
          edges { node { ${fields} } } pageInfo { hasNextPage endCursor } } }`,
        { after },
      );
      rows.push(...page[plural].edges.map((e) => e.node));
      after = page[plural].pageInfo.hasNextPage ? page[plural].pageInfo.endCursor : null;
    } while (after);

    return rows;
  };

  // The records whose `field` is one of `values`, MAX_ROWS values per query; `extra` (filter fields, such as
  // WITH_DELETED) is ANDed in.
  const readWhereIn = async <T>(plural: string, fields: string, field: string, values: readonly string[], extra = ''): Promise<T[]> => {
    const rows: T[] = [];
    for (const chunk of chunks(values)) {
      rows.push(...(await readAll<T>(plural, fields, `{ ${field}: { in: ${JSON.stringify(chunk)} } ${extra} }`)));
    }
    return rows;
  };

  // Creates the rows, MAX_ROWS per mutation. Returns rows created.
  const createMany = async (singular: string, plural: string, rows: readonly Record<string, unknown>[]): Promise<number> => {
    let created = 0;
    for (const chunk of chunks(rows)) {
      const result: Record<string, { id: string }[]> = await gql(
        `mutation($data: [${singular}CreateInput!]!) { create${plural}(data: $data) { id } }`,
        { data: chunk },
      );
      created += result[`create${plural}`].length;
    }
    return created;
  };

  // Sets each row's value, rows with the same value sharing an update of up to MAX_ROWS ids. `guard` (a
  // GraphQL filter literal) is ANDed in, so a row that changed since it was read is left alone. Returns rows written.
  const updateByValue = async <V>(
    singular: string,
    plural: string,
    changes: readonly { id: string; value: V }[],
    data: (value: V) => Record<string, unknown>,
    guard = '',
  ): Promise<number> => {
    const byValue = new Map<string, string[]>();
    for (const { id, value } of changes) byValue.set(JSON.stringify(value), [...(byValue.get(JSON.stringify(value)) ?? []), id]);
    const writes = [...byValue].flatMap(([value, ids]) => chunks(ids).map((chunk) => ({ value: JSON.parse(value) as V, ids: chunk })));

    const written = await inPool(writes, WRITE_CONCURRENCY, async ({ value, ids }) => {
      const result: Record<string, { id: string }[]> = await gql(
        `mutation($ids: [UUID!], $data: ${singular}UpdateInput!) {
          update${plural}(filter: { id: { in: $ids } ${guard} }, data: $data) { id } }`,
        { ids, data: data(value) },
      );
      return result[`update${plural}`].length;
    });
    return written.reduce((sum, n) => sum + n, 0);
  };

  return { gql, metadata, readAll, readWhereIn, createMany, updateByValue, calls: () => calls };
};

// An amount in EGP, FOREIGN when entered in another currency, or null when empty.
export const amount = (money: Money): Amount =>
  money?.amountMicros === null || money?.amountMicros === undefined ? null : money.currencyCode === 'EGP' ? Number(money.amountMicros) / 1_000_000 : FOREIGN;

// An amount in EGP, or null when empty or in another currency (nothing compares across currencies).
export const egpAmount = (money: Money): number | null =>
  money?.amountMicros === null || money?.amountMicros === undefined || money.currencyCode !== 'EGP'
    ? null
    : Number(money.amountMicros) / 1_000_000;

export const egpMoney = (value: number | null) => ({
  amountMicros: value === null ? null : Math.round(value * 1_000_000),
  currencyCode: 'EGP',
});
