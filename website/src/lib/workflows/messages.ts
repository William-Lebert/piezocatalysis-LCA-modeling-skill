import { t, type Lang, type Pair } from '../site';

export function workflowMessage(lang: Lang, reason: string) {
  const [code, detail, column] = reason.split(' ');
  const messages: Record<string, Pair> = {
    format: ['Invalid JSON syntax.', 'JSON 语法错误。'],
    key: ['Duplicate or unsafe JSON key.', 'JSON 键重复或不安全。'],
    precision: [
      'The number cannot be represented at its original precision.',
      '数值无法以原精度表示。',
    ],
    limit: ['Input exceeds the 1 MiB limit.', '输入超过 1 MiB 上限。'],
    encoding: ['Save the file as UTF-8 and select it again.', '请将文件保存为 UTF-8 后重新选择。'],
    object: ['Expected a JSON object at the top level.', 'JSON 最外层应为对象。'],
    inputKind: [
      'Select the task input JSON. It must omit schema_version and schemaVersion.',
      '请选择任务输入 JSON。输入中不能含有 schema_version 或 schemaVersion。',
    ],
    missing: ['Required field is missing: ' + detail, '缺少必填字段：' + detail],
    invalid: ['Check the value or structure of ' + detail, '请核对字段的值或结构：' + detail],
    schema: ['Expected schema_version ' + detail, '此任务需要的 schema_version 为 ' + detail],
    review: [
      'The report’s review setting differs from the current approval option.',
      '报告中的审批设置与当前审批选项不一致。',
    ],
    hash: [
      'The report SHA-256 in ' +
        detail +
        ' differs from the current input. Use the exact exported file, including whitespace.',
      '报告中 ' + detail + ' 的 SHA-256 与当前输入不一致。请核对导出的原文件，包括空格与换行。',
    ],
    clipboard: ['Select and copy the commands above.', '请选中并复制上方命令。'],
    caseNotes: ['Choose files and enter a source and use note for each case.', '请选择文件并逐例填写来源和使用说明。'],
    pairCases: ['Choose different cases for PC and PPC.', 'PC 和 PPC 须选择不同案例。'],
  };
  const message = t(
    lang,
    messages[code] ?? [
      'Could not read this file. Select it again.',
      '无法读取该文件，请重新选择。',
    ],
  );
  const location =
    column && ['format', 'precision', 'key'].includes(code)
      ? t(lang, [
          ' · line ' + detail + ', column ' + column,
          ' · 第 ' + detail + ' 行，第 ' + column + ' 列',
        ])
      : '';
  return (code === 'clipboard' ? '' : 'BLOCKED · ') + message + location;
}
