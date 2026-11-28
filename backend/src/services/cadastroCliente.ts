import {z} from '../config/validacao.js';
import {documentoValido,normalizarDocumento} from '../utils/common.js';

// A ficha jurídica só será criada ou vinculada após a revisão do administrador.
export const dadosClienteInput=z.object({
 tipo:z.enum(['PF','PJ']),documento:z.string().trim().min(1).max(20),
 telefone:z.string().trim().max(25).optional().transform(v=>v||null)
}).strict().superRefine((d,ctx)=>{
 if(!documentoValido(d.tipo,d.documento))ctx.addIssue({code:'custom',path:['documento'],message:d.tipo==='PF'?'CPF inválido':'CNPJ inválido'});
}).transform(d=>({...d,documento:normalizarDocumento(d.tipo,d.documento)}));

export function dadosClienteDoPedido(valor:unknown){
 const dados=typeof valor==='string'?JSON.parse(valor):valor;
 if(dados==null)return null;
 // MySQL pode devolver JSON como objeto ou como texto, conforme a conexão.
 return dadosClienteInput.parse({...dados as object,telefone:(dados as any).telefone??undefined});
}

export const mensagemCadastroCliente='Se o e-mail puder ser usado, enviaremos a confirmação. Confirme o e-mail e aguarde a aprovação do escritório antes de entrar.';
