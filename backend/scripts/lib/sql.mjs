// DELIMITER pertence ao cliente MySQL, não ao protocolo SQL. Este leitor respeita
// aspas/comentários e envia procedures/triggers como uma única instrução.
export function separarSql(sql) {
  const statements = [];
  let delimiter = ';', buffer = '', quote = '', comment = '', lineStart = true, hasSql = false;
  const flush = () => {if (hasSql) statements.push(buffer.trim()); buffer = ''; hasSql = false;};
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i], next = sql[i + 1];
    if (lineStart && !quote && !comment) {
      const end = sql.indexOf('\n', i);
      const line = sql.slice(i, end < 0 ? sql.length : end).replace(/\r$/, '');
      const directive = /^\s*DELIMITER\s+(\S+)\s*$/i.exec(line);
      if (directive) {
        if (hasSql) throw Error('DELIMITER encontrado no meio de uma instrução SQL.');
        delimiter = directive[1];
        i = end < 0 ? sql.length : end;
        lineStart = true;
        continue;
      }
    }
    lineStart = ch === '\n';
    if (comment === 'line') {buffer += ch; if (ch === '\n') comment = ''; continue;}
    if (comment === 'block') {
      buffer += ch;
      if (ch === '*' && next === '/') {buffer += next; i++; comment = '';}
      continue;
    }
    if (quote) {
      buffer += ch;
      if (ch === '\\') {if (next !== undefined) {buffer += next; i++;} continue;}
      if (ch === quote) {
        if (next === quote) {buffer += next; i++;} else quote = '';
      }
      continue;
    }
    if ((ch === '-' && next === '-' && /\s/.test(sql[i + 2] || '\n')) || ch === '#') {
      comment = 'line'; buffer += ch; continue;
    }
    if (ch === '/' && next === '*') {if(sql[i+2]==='!')hasSql=true;comment = 'block'; buffer += ch; continue;}
    if (ch === "'" || ch === '"' || ch === '`') {quote = ch; hasSql = true; buffer += ch; continue;}
    if (sql.startsWith(delimiter, i)) {flush(); i += delimiter.length - 1; continue;}
    buffer += ch;
    if (!/\s/.test(ch)) hasSql = true;
  }
  if (quote || comment === 'block') throw Error('SQL contém aspas ou comentário sem fechamento.');
  flush();
  return statements;
}

export function sqlParaBanco(statement, banco) {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(banco)) throw Error('DB_NAME inválido.');
  const clean = statement.replace(/^(?:\s|--[^\n]*(?:\n|$)|#[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, '');
  if (/^CREATE\s+DATABASE\b/i.test(clean)) return `CREATE DATABASE IF NOT EXISTS \`${banco}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`;
  if (/^USE\s+/i.test(clean)) return `USE \`${banco}\``;
  if (/\b(?:USE|DROP\s+DATABASE)\s+`?lexmanager_express`?/i.test(clean)) throw Error('Instrução de troca/remoção de banco inesperada.');
  return statement;
}
