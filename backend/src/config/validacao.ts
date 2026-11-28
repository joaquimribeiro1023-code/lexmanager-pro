import {z} from 'zod';

// Todos os schemas usam a mesma configuração, inclusive quando carregados
// fora do servidor (scripts/testes). Mensagens próprias das regras prevalecem.
z.config(z.locales.pt());

export {z,ZodError} from 'zod';
