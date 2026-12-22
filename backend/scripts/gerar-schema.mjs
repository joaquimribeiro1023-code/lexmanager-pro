import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
const backendDir=fileURLToPath(new URL('../',import.meta.url));
export function esquemaDosArquivos(){
  const resultado={};
  for(const nome of ['lexmanager_completo_revisado_2026_11_07.sql','migracao_mfa_email_2026_11_17.sql','migracao_honorarios_horas_crm_2026_11_23.sql','migracao_favoritos_menu_2026_11_26.sql','migracao_publicacoes_djen_2026_12_02.sql','migracao_djen_cursor_2026_12_03.sql', 'migracao_automacoes_2026_12_21.sql', 'migracao_avisos_2026_12_21.sql']){
    const sql=readFileSync(join(backendDir,'../database',nome),'utf8');
    for(const match of sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_]+)\s*\(([\s\S]*?)\)\s*ENGINE/gi)){
      const tabela=match[1];resultado[tabela]??=[];
      for(const linha of match[2].split('\n')){
        const coluna=/^\s*`?([a-z_]+)`?\s+(?:BIGINT|INT|TINYINT|SMALLINT|VARCHAR|CHAR|TEXT|LONGTEXT|MEDIUMTEXT|DATETIME|TIMESTAMP|DATE|DECIMAL|ENUM|JSON|BOOLEAN|BLOB|VARBINARY)\b/i.exec(linha);
        if(coluna&&!resultado[tabela].includes(coluna[1]))resultado[tabela].push(coluna[1]);
      }
    }
    for(const match of sql.matchAll(/ALTER TABLE\s+([a-z_]+)\s+ADD COLUMN\s+([a-z_]+)/gi)){
      resultado[match[1]]??=[];
      if(!resultado[match[1]].includes(match[2]))resultado[match[1]].push(match[2]);
    }
  }
  return resultado;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  writeFileSync(join(backendDir,'schema.json'),JSON.stringify(esquemaDosArquivos(),null,2)+'\n');
  console.log('Manifesto de tabelas e colunas atualizado a partir das migrações.');
}
