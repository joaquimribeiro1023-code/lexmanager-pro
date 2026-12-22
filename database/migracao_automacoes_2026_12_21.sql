-- ============================================================
-- LEXMANAGER | AUTOMAÇÕES DO ESCRITÓRIO
-- Data: 21/12/2026 | MySQL 8.0+
--
-- Cria:
--   automacoes            : regras prontas que o administrador liga e ajusta
--                           ("quando acontecer X, faça Y"), uma linha por regra.
--   automacoes_execucoes  : o que cada regra já fez. A chave única impede que a
--                           mesma ação aconteça duas vezes (ex.: dois e-mails da
--                           mesma publicação), mesmo com o servidor reiniciado.
-- Não apaga nem altera dados existentes.
--
-- ANTES DE EXECUTAR: faça backup do banco. Pode ser executado de novo sem
-- efeito (CREATE TABLE IF NOT EXISTS).
--
-- Como executar (escolha um):
--   npm run migrar -- --arquivo migracao_automacoes_2026_12_21.sql
--   ou abra este arquivo no MySQL Workbench e execute inteiro.
-- Para outro banco, altere somente a instrução USE abaixo.
-- ============================================================
USE lexmanager_express;

CREATE TABLE IF NOT EXISTS automacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  tipo VARCHAR(40) NOT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 0,
  config VARCHAR(4000) NULL,
  ativado_em DATETIME NULL,
  atualizado_por INT NULL,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  ultima_execucao_em DATETIME NULL,
  ultimo_resultado VARCHAR(255) NULL,
  UNIQUE KEY uk_automacao_tipo (escritorio_id, tipo),
  KEY idx_automacao_ativa (ativo, ultima_execucao_em),
  CONSTRAINT fk_automacao_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id) ON DELETE CASCADE,
  CONSTRAINT fk_automacao_usuario FOREIGN KEY (atualizado_por) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS automacoes_execucoes (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  automacao_id INT NOT NULL,
  escritorio_id INT NOT NULL,
  chave VARCHAR(80) NOT NULL,
  situacao ENUM('OK','FALHA') NOT NULL DEFAULT 'OK',
  descricao VARCHAR(255) NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_automacao_execucao (automacao_id, chave),
  KEY idx_automacao_execucao_escritorio (escritorio_id, criado_em),
  CONSTRAINT fk_automacao_execucao_regra FOREIGN KEY (automacao_id) REFERENCES automacoes(id) ON DELETE CASCADE,
  CONSTRAINT fk_automacao_execucao_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
