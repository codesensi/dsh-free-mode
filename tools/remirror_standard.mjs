#!/usr/bin/env node
// remirror_standard.mjs — 把 patch/free.patch.yml 的插件行尾部重新镜像到指定 DSH
// 版本官方 standard 预设（DSH 升级、standard 构成变化时使用，见 README「版本兼容性说明」）。
//
// 用法：
//   node tools/remirror_standard.mjs --standard <standard.patch.yml 路径>
//                                    [--patch <free.patch.yml 路径>] [--dry-run]
//
// 原理：
//   - 两个文件的插件行都是 10 空格缩进的 `          - id: <名称>`；
//   - free 补丁中 persona 行之前（含 persona 行本身与其多行 prefix）的全部内容 —
//     注释头、`- insert:` 声明头、preset-free 配置头 — 逐字节保留；
//   - persona 行之后的尾部整体替换为 standard 预设 persona 行之后的内容；
//   - 输出 LF、无 BOM、以单个换行结尾。
//
// 断言：persona 行恰好一处；两侧尾部锚点存在；新尾部非空且不含 persona；
//       写回后头部逐字节一致、口令回执恰好一次。
// 局限：只保证结构镜像，不校验新尾部引用的包在目标 DSH 版本中存在；
//       升级后请再跑 tools/validate_patch.py 并在目标版本实际挂载验证。
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROW = /^ {10}- id: /;

function argValue(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return null;
  const v = process.argv[i + 1];
  return v && !v.startsWith('--') ? v : null;
}

const stdPath = argValue('standard');
const patchPath = argValue('patch') ||
  path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'patch', 'free.patch.yml');
const dryRun = process.argv.includes('--dry-run');

if (!stdPath) {
  console.error('用法: node tools/remirror_standard.mjs --standard <standard.patch.yml> [--patch <free.patch.yml>] [--dry-run]');
  process.exit(2);
}

function personaIndex(lines, label) {
  const hits = [];
  lines.forEach((l, i) => { if (/^ {10}- id: persona\s*$/.test(l)) hits.push(i); });
  if (hits.length !== 1) throw new Error(`${label}: persona 行应恰好一处，实际 ${hits.length} 处`);
  return hits[0];
}

function tailStart(lines, from, label) {
  for (let i = from + 1; i < lines.length; i++) {
    if (ROW.test(lines[i])) return i;
  }
  throw new Error(`${label}: persona 之后未找到插件行锚点（10 空格缩进的 "- id: "）`);
}

const freeText = readFileSync(patchPath, 'utf8');
const stdText = readFileSync(stdPath, 'utf8');
if (freeText.charCodeAt(0) === 0xfeff) throw new Error('free 补丁带 BOM（应无 BOM）');
if (freeText.includes('\r') || stdText.includes('\r')) throw new Error('含 CR — 期望 LF-only');

const freeLines = freeText.split('\n');
const stdLines = stdText.split('\n');

const fp = personaIndex(freeLines, 'free 补丁');
const sp = personaIndex(stdLines, 'standard 预设');
const ft = tailStart(freeLines, fp, 'free 补丁');
const st = tailStart(stdLines, sp, 'standard 预设');

const head = freeLines.slice(0, ft);
if (!head.some((l) => l.trim() === '- insert:')) throw new Error('free 头部缺少 "- insert:"');
if (!head.some((l) => l.includes('id: preset-free'))) throw new Error('free 头部缺少 "id: preset-free"');

const newTail = stdLines.slice(st);
const tailRows = newTail.filter((l) => ROW.test(l));
if (tailRows.length === 0) throw new Error('新尾部没有任何插件行');
if (tailRows.some((l) => /^ {10}- id: persona\s*$/.test(l))) throw new Error('新尾部混入 persona 行');

const outLines = [...head, ...newTail];
while (outLines.length > 0 && outLines[outLines.length - 1] === '') outLines.pop();
const outText = outLines.join('\n') + '\n';

const oldRows = freeLines.slice(ft).filter((l) => ROW.test(l));
const newIds = tailRows.map((l) => l.trim().slice(6));
console.log(`free 补丁 : ${patchPath}`);
console.log(`standard   : ${stdPath}`);
console.log(`头部保留   : ${head.length} 行（persona 行在第 ${fp + 1} 行）`);
console.log(`旧尾部     : ${freeLines.length - ft} 行 / ${oldRows.length} 个插件行`);
console.log(`新尾部     : ${newTail.length} 行 / ${newIds.length} 个插件行`);
console.log(`插件行     : ${newIds.join(', ')}`);

if (dryRun) {
  console.log('[dry-run] 未写盘');
  process.exit(0);
}

writeFileSync(patchPath, outText, 'utf8');

// 写回自检
const check = readFileSync(patchPath, 'utf8');
const cl = check.split('\n');
if (check.includes('\r')) throw new Error('写回后含 CR');
if (cl.slice(0, head.length).join('\n') !== head.join('\n')) throw new Error('写回后头部并非逐字节一致');
const pass = (check.match(/已自在｜目标 DSH｜自在模式 v4/g) || []).length;
if (pass !== 1) throw new Error(`口令回执应恰好一次，实际 ${pass} 次`);
console.log(`[OK] 已写回 ${patchPath}（${cl.length - 1} 行，LF 无 BOM）`);
console.log('下一步: python tools/validate_patch.py patch/free.patch.yml，并在目标 DSH 版本实际挂载验证。');