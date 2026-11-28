-- ============================================================
-- LEXMANAGER | HORAS, CONTRATOS DE HONORÁRIOS, FUNIL COMERCIAL
--              E MELHORIAS DO FINANCEIRO
-- Data: 23/11/2026 | MySQL 8.0+ | Mecânicas trazidas do OfficeManager
--
-- O que muda (nada é apagado; dados existentes continuam iguais):
--  * lancamentos: categoria, centro_custo, pago_em (data da baixa) e
--    contrato_id (parcela de um contrato de honorários).
--  * apontamentos: horas trabalhadas por pessoa, cliente e processo.
--  * contratos: contratos de honorários (fixo, mensal, êxito, misto),
--    com vínculo opcional ao processo e à oportunidade do funil.
--  * oportunidades: funil comercial (prospecção → proposta →
--    negociação → ganha/perdida).
--
-- ANTES DE EXECUTAR: faça backup do banco. Pode ser executado de novo
-- sem efeito (confere cada coluna e tabela antes de criar).
--
-- Como executar (escolha um):
--   npm run migrar -- --arquivo migracao_honorarios_horas_crm_2026_11_23.sql
--   ou abra este arquivo no MySQL Workbench e execute inteiro.
-- Para outro banco, altere somente a instrução USE abaixo.
-- ============================================================
USE lexmanager_express;

-- 1. Financeiro: categoria e centro de custo
SET @lm_hhc_ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE lancamentos ADD COLUMN categoria VARCHAR(80) NULL AFTER descricao',
    'SELECT ''coluna categoria ja existe'' AS resultado')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lancamentos' AND COLUMN_NAME = 'categoria'
);
PREPARE lm_hhc_stmt FROM @lm_hhc_ddl;
EXECUTE lm_hhc_stmt;
DEALLOCATE PREPARE lm_hhc_stmt;
SET @lm_hhc_ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE lancamentos ADD COLUMN centro_custo VARCHAR(80) NULL AFTER categoria',
    'SELECT ''coluna centro_custo ja existe'' AS resultado')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lancamentos' AND COLUMN_NAME = 'centro_custo'
);
PREPARE lm_hhc_stmt FROM @lm_hhc_ddl;
EXECUTE lm_hhc_stmt;
DEALLOCATE PREPARE lm_hhc_stmt;

-- 2. Financeiro: data do pagamento (baixa)
SET @lm_hhc_ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE lancamentos ADD COLUMN pago_em DATE NULL AFTER status',
    'SELECT ''coluna pago_em ja existe'' AS resultado')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lancamentos' AND COLUMN_NAME = 'pago_em'
);
PREPARE lm_hhc_stmt FROM @lm_hhc_ddl;
EXECUTE lm_hhc_stmt;
DEALLOCATE PREPARE lm_hhc_stmt;

-- 3. Financeiro: parcela de contrato de honorários
SET @lm_hhc_ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE lancamentos ADD COLUMN contrato_id INT NULL AFTER cliente_id, ADD INDEX ix_lancamentos_contrato (escritorio_id, contrato_id)',
    'SELECT ''coluna contrato_id ja existe'' AS resultado')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lancamentos' AND COLUMN_NAME = 'contrato_id'
);
PREPARE lm_hhc_stmt FROM @lm_hhc_ddl;
EXECUTE lm_hhc_stmt;
DEALLOCATE PREPARE lm_hhc_stmt;
SET @lm_hhc_ddl = NULL;

-- 4. Horas trabalhadas
CREATE TABLE IF NOT EXISTS apontamentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  usuario_id INT NOT NULL,
  cliente_id INT NULL,
  processo_id INT NULL,
  data DATE NOT NULL,
  minutos INT NOT NULL,
  descricao VARCHAR(255) NOT NULL,
  faturavel TINYINT(1) NOT NULL DEFAULT 1,
  valor_hora DECIMAL(12,2) NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_apontamentos_data (escritorio_id, data),
  INDEX ix_apontamentos_usuario (escritorio_id, usuario_id, data),
  CONSTRAINT fk_apontamentos_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id),
  CONSTRAINT fk_apontamentos_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
  CONSTRAINT fk_apontamentos_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_apontamentos_processo FOREIGN KEY (processo_id) REFERENCES processos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Funil comercial
CREATE TABLE IF NOT EXISTS oportunidades (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  cliente_id INT NULL,
  contato VARCHAR(190) NULL,
  area VARCHAR(90) NULL,
  valor DECIMAL(12,2) NULL,
  previsao DATE NULL,
  responsavel_id INT NULL,
  situacao ENUM('PROSPECCAO','PROPOSTA','NEGOCIACAO','GANHA','PERDIDA') NOT NULL DEFAULT 'PROSPECCAO',
  observacoes TEXT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_oportunidades_situacao (escritorio_id, situacao),
  CONSTRAINT fk_oportunidades_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id),
  CONSTRAINT fk_oportunidades_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_oportunidades_responsavel FOREIGN KEY (responsavel_id) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Contratos de honorários
CREATE TABLE IF NOT EXISTS contratos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  numero VARCHAR(60) NULL,
  tipo ENUM('FIXO','MENSAL','EXITO','MISTO','OUTRO') NOT NULL DEFAULT 'FIXO',
  cliente_id INT NOT NULL,
  processo_id INT NULL,
  oportunidade_id INT NULL,
  valor DECIMAL(12,2) NULL,
  percentual_exito DECIMAL(5,2) NULL,
  inicio DATE NOT NULL,
  fim DATE NULL,
  situacao ENUM('VIGENTE','ENCERRADO','CANCELADO') NOT NULL DEFAULT 'VIGENTE',
  observacoes TEXT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_contratos_situacao (escritorio_id, situacao),
  INDEX ix_contratos_oportunidade (escritorio_id, oportunidade_id),
  CONSTRAINT fk_contratos_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id),
  CONSTRAINT fk_contratos_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id),
  CONSTRAINT fk_contratos_processo FOREIGN KEY (processo_id) REFERENCES processos(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SELECT
  (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lancamentos' AND COLUMN_NAME IN ('categoria','centro_custo','pago_em','contrato_id')) AS colunas_financeiro_de_4,
  (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('apontamentos','oportunidades','contratos')) AS tabelas_novas_de_3;
