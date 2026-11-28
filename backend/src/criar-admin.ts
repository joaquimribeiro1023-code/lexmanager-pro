import 'dotenv/config';
import bcrypt from 'bcryptjs';
import {pool} from './config/database.js';
import {documentoValido,normalizarDocumento,senhaSegura} from './utils/common.js';
function obrigatoria(nome:string,min=1){const v=(process.env[nome]||'').trim();if(v.length<min)throw Error(`Preencha ${nome} no backend/.env (mínimo ${min} caracteres)`);return v;}
const nomeEscritorio=obrigatoria('ESCRITORIO_NOME');const documento=normalizarDocumento('PJ',obrigatoria('ESCRITORIO_DOCUMENTO'));
if(!documentoValido('PF',documento)&&!documentoValido('PJ',documento))throw Error('ESCRITORIO_DOCUMENTO precisa ser um CPF ou CNPJ válido.');
const adminNome=obrigatoria('ADMIN_NOME');const adminEmail=obrigatoria('ADMIN_EMAIL').toLowerCase();
const senha=senhaSegura.parse(obrigatoria('ADMIN_SENHA',12));
const c=await pool.getConnection();
try {
 await c.beginTransaction();
 const [found]=await c.query<any[]>('SELECT id FROM escritorios WHERE documento=?',[documento]);
 let escritorioId:number;
 if(found.length){escritorioId=found[0].id;} else {
  const [result]=await c.execute<any>('INSERT INTO escritorios(nome,documento) VALUES(?,?)',[nomeEscritorio,documento]);escritorioId=result.insertId;
  const [planos]=await c.query<any[]>("SELECT id FROM planos WHERE nome='Profissional' LIMIT 1");
  if(!planos.length)throw Error('Plano Profissional ausente. Confira npm run diagnosticar e o roteiro de migração no README antes de criar o administrador.');
  await c.execute("INSERT INTO assinaturas(escritorio_id,plano_id,status,data_fim) VALUES(?,?,'TRIAL',DATE_ADD(NOW(),INTERVAL 14 DAY))",[escritorioId,planos[0].id]);
 }
 const [usuarios]=await c.query<any[]>('SELECT id FROM usuarios WHERE email=?',[adminEmail]);
 if(usuarios.length)throw Error('Já existe usuário com esse e-mail. Não foi alterada nenhuma senha.');
 await c.execute("INSERT INTO usuarios(escritorio_id,nome,email,senha_hash,papel,email_verificado_em) VALUES(?,?,?,?,'ADMIN',NOW())",[escritorioId,adminNome,adminEmail,await bcrypt.hash(senha,12)]);
 await c.commit();console.log('Administrador criado:',adminEmail,'| escritório:',escritorioId);
} catch(e){await c.rollback();console.error(e);process.exitCode=1;}finally{c.release();await pool.end();}
