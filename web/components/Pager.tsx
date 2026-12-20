import Link from 'next/link';

/** Newer and older, for long lists. `more` is whether this page is full. */
export function Pager({ path, query = {}, page, more }: {
  path: string; query?: Record<string, string>; page: number; more: boolean;
}) {
  if (page === 1 && !more) return null;
  const to = (n: number) => `${path}?${new URLSearchParams({ ...query, page: String(n) })}`;
  return (
    <nav className="pager" aria-label="Pages">
      {page > 1 ? <Link href={to(page - 1)}>Newer</Link> : <span />}
      <span className="muted">Page {page}</span>
      {more ? <Link href={to(page + 1)}>Older</Link> : <span />}
    </nav>
  );
}

export type Search = Promise<Record<string, string | string[] | undefined>>;

export async function readSearch(search: Search) {
  const query = await search;
  const one = (key: string) => (typeof query[key] === 'string' ? query[key] : '');
  return { one, page: Math.min(Math.max(1, Math.floor(Number(one('page'))) || 1), 100_000) };
}
