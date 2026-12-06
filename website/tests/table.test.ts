import {test,expect} from 'vitest';
import {readTable,mapFields,safeCSV} from '../src/lib/io/table';
import {readJson,maxRows,maxBytes} from '../src/lib/io/files';
test('BOM, quotes, newline, Chinese, blank and censored rows',()=>{
 const table=readTable('\uFEFF源,量,备注\r\n"甲,乙",,"below_loq\n第二行 ""引用"""\r\n','csv');
 expect(table.rows).toEqual([['甲,乙','','below_loq\n第二行 "引用"']]);expect(readTable(safeCSV(table),'csv')).toEqual(table);
 expect(mapFields(table,['source','amount','note']).rows).toBe(table.rows);
});
test.each(['a,a\n1,2','a,\n1,2','a,b\n1','a,b\n1,2,3','__proto__\n1','a\n"unclosed','a,b\n1,2\n\n3,4'])('invalid CSV %s',s=>expect(()=>readTable(s,'csv')).toThrow());
test('JSON preserves scalar types and escaped HTML as text',()=>{
 const original={headers:['value'],rows:[[null],[0],[false],['<b>label</b>']]};expect(readTable(JSON.stringify({schemaVersion:'piezolca.web-table/1',...original}),'json')).toEqual(original);
 for(const s of ['{','{}','{"constructor":1}','{"v":1e999}'])expect(()=>readTable(s,'json')).toThrow();
 expect(()=>readJson('{"nested":{"__proto__":null}}')).toThrow();
});
test('spreadsheet-safe CSV handles formula-like text and exact numeric strings',()=>{
 const rows=[['=SUM(1,2)'],[' \t@x'],['+formula'],['-cmd'],['-1.2e3'],[-1],['\tordinary'],[null]];
 expect(readTable(safeCSV({headers:['value'],rows}),'csv').rows).toEqual([["'=SUM(1,2)"],["' \t@x"],["'+formula"],["'-cmd"],['-1.2e3'],['-1'],["'\tordinary"],['']]);
});
test('explicit width, cell and file limits',()=>{
 const s='a\n'+'1\n'.repeat(maxRows);expect(readTable(s,'csv').rows).toHaveLength(maxRows);
 expect(()=>readTable(s+'1\n','csv')).toThrow('limit');expect(()=>readTable('a'.repeat(maxBytes+1),'csv')).toThrow('limit');
 expect(()=>readTable(JSON.stringify({schemaVersion:'piezolca.web-table/1',headers:['a'],rows:[[{x:1}]]}),'json')).toThrow('cell 2 1');
 expect(()=>mapFields({headers:['a'],rows:[]},['x','x'])).toThrow('headers');
});
