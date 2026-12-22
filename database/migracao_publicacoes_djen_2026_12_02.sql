-- ============================================================
-- LEXMANAGER | PUBLICAÇÕES DO DIÁRIO DE JUSTIÇA ELETRÔNICO NACIONAL (DJEN)
-- Data: 02/12/2026 | MySQL 8.0+
--
-- Cria:
--   djen_termos  : OABs que o escritório monitora no DJEN (API pública do CNJ).
--   publicacoes  : comunicações (intimações, citações etc.) recebidas, uma vez
--                  por escritório, ligadas ao processo quando o número confere.
-- Não apaga nem altera dados existentes.
--
-- ANTES DE EXECUTAR: faça backup do banco. Pode ser executado de novo sem
-- efeito (CREATE TABLE IF NOT EXISTS).
--
-- Como executar (escolha um):
--   npm run migrar -- --arquivo migracao_publicacoes_djen_2026_12_02.sql
--   ou abra este arquivo no MySQL Workbench e execute inteiro.
-- Para outro banco, altere somente a instrução USE abaixo.
-- ============================================================
USE lexmanager_express;

CREATE TABLE IF NOT EXISTS djen_termos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  numero_oab VARCHAR(12) NOT NULL,
  uf_oab CHAR(2) NOT NULL,
  nome VARCHAR(160) NULL,
  responsavel_id INT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  sincronizado_ate DATE NULL,
  ultima_consulta_em DATETIME NULL,
  ultimo_erro VARCHAR(255) NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_djen_termo (escritorio_id, numero_oab, uf_oab),
  KEY idx_djen_termo_ativo (ativo, ultima_consulta_em),
  CONSTRAINT fk_djen_termo_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id) ON DELETE CASCADE,
  CONSTRAINT fk_djen_termo_responsavel FOREIGN KEY (responsavel_id) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS publicacoes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  termo_id INT NULL,
  djen_id BIGINT NOT NULL,
  data_disponibilizacao DATE NOT NULL,
  sigla_tribunal VARCHAR(20) NULL,
  tipo_comunicacao VARCHAR(80) NULL,
  tipo_documento VARCHAR(120) NULL,
  orgao VARCHAR(255) NULL,
  classe VARCHAR(255) NULL,
  numero_processo VARCHAR(25) NULL,
  numero_processo_mascara VARCHAR(30) NULL,
  processo_id INT NULL,
  partes VARCHAR(1000) NULL,
  advogados VARCHAR(1000) NULL,
  texto MEDIUMTEXT NOT NULL,
  link VARCHAR(1000) NULL,
  lida_em DATETIME NULL,
  lida_por INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_publicacao_djen (escritorio_id, djen_id),
  KEY idx_publicacao_lista (escritorio_id, lida_em, data_disponibilizacao),
  KEY idx_publicacao_processo (escritorio_id, processo_id),
  KEY idx_publicacao_numero (escritorio_id, numero_processo),
  CONSTRAINT fk_publicacao_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id) ON DELETE CASCADE,
  CONSTRAINT fk_publicacao_termo FOREIGN KEY (termo_id) REFERENCES djen_termos(id) ON DELETE SET NULL,
  CONSTRAINT fk_publicacao_processo FOREIGN KEY (processo_id) REFERENCES processos(id) ON DELETE SET NULL,
  CONSTRAINT fk_publicacao_lida_por FOREIGN KEY (lida_por) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
