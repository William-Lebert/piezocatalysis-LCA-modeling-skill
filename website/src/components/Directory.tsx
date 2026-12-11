import { useLayoutEffect, useRef, useState } from 'react';
import resources from '../content/resources.json';
import evidence from '../content/resource-checks.json';
import { source, t, type Lang, type Pair } from '../lib/site';
export default function Directory({ lang, buildSha }: { lang: Lang; buildSha: string }) {
  const tr = (a: string, b: string) => t(lang, [a, b]);
  const searchInput = useRef<HTMLInputElement>(null);
  const categorySelect = useRef<HTMLSelectElement>(null);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');

  // The server-rendered controls can already contain user input when React attaches.
  useLayoutEffect(() => {
    setQ(searchInput.current?.value ?? '');
    setCategory(categorySelect.current?.value ?? '');
  }, []);
  const cats: Record<string, Pair> = {
    software: ['Software', '软件'],
    data: ['Databases', '数据库'],
    archive: ['Archives', '科研归档'],
    project: ['Project', '项目'],
  };
  const items = resources.filter(
    (r) =>
      (!category || r.category === category) &&
      [r.name, ...r.description].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  );
  function link(url: string, label: string) {
    const code = evidence.http[url as keyof typeof evidence.http];
    return (
      <a key={url} href={url}>
        {label} ↗
        {code < 200 || code >= 400 ? ' · ' + tr('Reachability unverified', '可达性未确认') : ''}
      </a>
    );
  }
  return (
    <>
      <div className="grid">
        <label>
          {tr('Search resources', '搜索资源')}
          <input ref={searchInput} type="search" onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>
          {tr('Category', '类别')}
          <select ref={categorySelect} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{tr('All categories', '全部类别')}</option>
            {Object.entries(cats).map(([id, pair]) => (
              <option key={id} value={id}>
                {t(lang, pair)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p>
        {tr('Links checked', '链接核对日期')} {evidence.checked} ·{' '}
        {tr('Data access is arranged with each provider.', '数据使用权按各提供方条款取得。')}
      </p>
      <div className="cards">
        {items.map((r) => (
          <article className="box" key={r.name}>
            <small>{t(lang, cats[r.category])}</small>
            <h2>{r.name}</h2>
            <p>{r.description[lang === 'en' ? 0 : 1]}</p>
            <div className="actions">
              {link(r.url, tr('Official site', '官网'))}
              {r.docs && link(r.docs, tr('Documentation', '文档'))}
              {r.docsPath && (
                <a href={source(r.docsPath, buildSha)}>{tr('User manual', '使用手册')} ↗</a>
              )}
              {r.github && link(r.github, 'GitHub')}
            </div>
          </article>
        ))}
      </div>
      {!items.length && <p role="status">{tr('No matching resources.', '未找到匹配资源。')}</p>}
    </>
  );
}
