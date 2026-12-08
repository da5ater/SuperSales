// The jobs' only I/O: GraphQL on the workspace the function runs in. Twenty hands each run a token
// scoped to that workspace (TWENTY_APP_ACCESS_TOKEN), so no query can reach another workspace.

export type Money = { amountMicros: number | string | null; currencyCode: string | null } | null;

export const createApi = () => {
  let calls = 0;

  const gql = async <T>(query: string, variables: Record<string, unknown> = {}): Promise<T> => {
    calls++;
    const response = await fetch(`${process.env.TWENTY_API_URL}/graphql`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.TWENTY_APP_ACCESS_TOKEN}`,
      },
      body: JSON.stringify({ query, variables }),
    });
    const body = await response.json();

    if (!response.ok || body.errors?.length) {
      throw new Error(`GraphQL ${response.status}: ${JSON.stringify(body.errors ?? body)}`);
    }
    return body.data as T;
  };

  // Every record of `plural` matching `filter` (a GraphQL literal), 200 per page (Twenty's maximum).
  const readAll = async <T>(plural: string, fields: string, filter = '{}'): Promise<T[]> => {
    const rows: T[] = [];
    let after: string | null = null;

    do {
      const page: Record<string, { edges: { node: T }[]; pageInfo: { hasNextPage: boolean; endCursor: string } }> = await gql(
        `query($after: String) { ${plural}(first: 200, after: $after, filter: ${filter}) {
          edges { node { ${fields} } } pageInfo { hasNextPage endCursor } } }`,
        { after },
      );
      rows.push(...page[plural].edges.map((e) => e.node));
      after = page[plural].pageInfo.hasNextPage ? page[plural].pageInfo.endCursor : null;
    } while (after);

    return rows;
  };

  // One bulk update per distinct value: rows that get the same value share one call. Returns rows written.
  const updateByValue = async <V>(
    singular: string,
    plural: string,
    changes: readonly { id: string; value: V }[],
    data: (value: V) => Record<string, unknown>,
    extraFilter = '',
  ): Promise<number> => {
    const byValue = new Map<string, string[]>();
    for (const { id, value } of changes) byValue.set(JSON.stringify(value), [...(byValue.get(JSON.stringify(value)) ?? []), id]);

    let written = 0;
    for (const [value, ids] of byValue) {
      const result: Record<string, { id: string }[]> = await gql(
        `mutation($ids: [UUID!], $data: ${singular}UpdateInput!) {
          update${plural}(filter: { id: { in: $ids } ${extraFilter} }, data: $data) { id } }`,
        { ids, data: data(JSON.parse(value) as V) },
      );
      written += result[`update${plural}`].length;
    }
    return written;
  };

  return { gql, readAll, updateByValue, calls: () => calls };
};

// An amount in EGP, or null when empty or in another currency (nothing compares across currencies).
export const egpAmount = (money: Money): number | null =>
  money?.amountMicros === null || money?.amountMicros === undefined || money.currencyCode !== 'EGP'
    ? null
    : Number(money.amountMicros) / 1_000_000;

export const egpMoney = (value: number | null) => ({
  amountMicros: value === null ? null : Math.round(value * 1_000_000),
  currencyCode: 'EGP',
});
