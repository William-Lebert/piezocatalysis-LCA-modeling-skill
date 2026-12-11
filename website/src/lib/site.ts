export type Lang = 'en' | 'zh';
export type Pair = readonly [string, string];
export const t = (lang: Lang, value: Pair) => value[lang === 'en' ? 0 : 1];
export const sections = {
  '': ['Overview', '总览'],
  workflows: ['Workflows', '工作流'],
  tools: ['Online tools', '在线工具'],
  data: ['Data workbench', '数据工作台'],
  ecosystem: ['Ecosystem', '资源目录'],
  learn: ['Learn', '学习'],
  validation: ['Validation', '验证证据'],
  about: ['Project', '关于项目'],
  developer: ['Developers', '开发者'],
} as const;
export const instruments = {
  removal: ['Apparent removal', '表观去除'],
  energy: ['Metered electricity', '实测用电'],
  preparation: ['Preparation inventory', '制备投入清单'],
  conversion: ['Unit conversion', '单位换算'],
} as const;
export type Instrument = keyof typeof instruments;
export const base = import.meta.env.BASE_URL.replace(/\/$/, '');
export function route(lang: Lang, page = '') {
  return (
    base +
    '/' +
    [lang === 'zh' ? 'zh' : '', page]
      .filter(Boolean)
      .map((part) => part + '/')
      .join('')
  );
}
export const repo = 'https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill';
export const evidenceRevision = '25d94f7e0dcae4d88eed6c541f4af787676e1d6e';
export const source = (path: string, revision: string) => repo + '/blob/' + revision + '/' + path;
export const ref = (name: string, revision: string) =>
  source('piezocatalysis-lca-modeling/references/' + name + '.md', revision);
