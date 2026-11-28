-- ============================================================
-- LEXMANAGER | INSTALAÇÃO E ATUALIZAÇÃO COMPLETA REVISADA
-- Revisão: 07/11/2026 | MySQL 8.0+ (não usar MariaDB)
-- Banco: lexmanager_express | Codificação: UTF-8
--
-- Consolida os dois anexos e a revisão v3, incluindo os campos
-- exigidos pelo backend atual (26 tabelas de aplicação).
-- Este é um arquivo NOVO: não substitui uma migração cujo checksum
-- já tenha sido registrado em esquema_migracoes.
--
-- ANTES DE EXECUTAR:
-- 1. Faça backup do banco, de backend/arquivos_privados e das chaves
--    de configuração; ensaie a restauração em ambiente separado.
-- 2. Interrompa a aplicação e outros escritores durante a execução.
-- 3. Abra este arquivo no MySQL Workbench com conta de manutenção.
--    Execute inteiro e configure parada no primeiro erro. No cliente
--    mysql, NÃO use --force. Não execute só um trecho intermediário.
-- 4. Confira o banco abaixo. Para outro nome, altere somente as duas
--    instruções CREATE DATABASE / USE; os demais passos usam DATABASE().
--
-- Não apaga tabelas/dados, não muda senhas, confirmação de e-mail,
-- status/validade de assinaturas ou valores de planos existentes.
-- Colunas novas recebem apenas os padrões explicitados na DDL.
-- Insere planos e referências de normas apenas quando ausentes.
-- Não cria usuário administrador nem configura credenciais MySQL.
--
-- Reexecutável após correção da causa de uma falha. DDL no MySQL
-- faz commits implícitos: não há rollback global deste arquivo.
-- Dados órfãos, vínculos entre escritórios, nomes de índices em conflito
-- ou esquemas personalizados incompatíveis interrompem a atualização;
-- nenhuma correção destrutiva é feita automaticamente.
-- FOREIGN_KEY_CHECKS permanece habilitado.
-- ============================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS lexmanager_express
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE lexmanager_express;

DELIMITER $$
DROP PROCEDURE IF EXISTS lm_r26_preparar$$
CREATE PROCEDURE lm_r26_preparar()
SQL SECURITY INVOKER
BEGIN
  IF VERSION() LIKE '%MariaDB%' OR CAST(SUBSTRING_INDEX(VERSION(),'.',1) AS UNSIGNED)<8 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Esta revisao requer MySQL 8.0 ou superior.';
  END IF;
  IF @@SESSION.foreign_key_checks <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Habilite FOREIGN_KEY_CHECKS antes de executar a revisao.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
             WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='auditoria'
               AND (DELETE_RULE NOT IN ('RESTRICT','NO ACTION') OR UPDATE_RULE NOT IN ('RESTRICT','NO ACTION'))) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Auditoria possui FK com cascata/SET NULL. Revise a restricao antes de continuar.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.TABLES
             WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE' AND ENGINE<>'InnoDB'
               AND TABLE_NAME IN ('planos','escritorios','assinaturas','usuarios','clientes','processos','prazos','tarefas','agenda','lancamentos','documentos','auditoria','convites_clientes','verificacoes_email','historico_prazos','convites_cadastro','solicitacoes_acesso','recuperacoes_senha','conferencias_prazos','cobrancas_assinaturas','pagamentos_assinaturas','normas','processos_normas','dias_sem_expediente','notificacoes_enviadas','mfa_codigos_recuperacao')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Tabela LexManager fora de InnoDB. Converta em manutencao antes de continuar.';
  END IF;
END$$
DELIMITER ;
CALL lm_r26_preparar();
DROP PROCEDURE lm_r26_preparar;

-- 1. TABELAS. As FKs são instaladas após TODOS os índices dos pais.
-- CREATE IF NOT EXISTS não corrige estruturas existentes; as próximas
-- seções acrescentam as colunas, índices e relações que faltarem.

CREATE TABLE IF NOT EXISTS planos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(70) NOT NULL UNIQUE,
  max_usuarios INT NOT NULL,
  armazenamento_mb INT NOT NULL,
  preco_mensal DECIMAL(10,2) NOT NULL DEFAULT 0,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  max_processos_ativos INT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS escritorios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nome VARCHAR(180) NOT NULL,
  documento VARCHAR(20) NULL UNIQUE,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assinaturas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  plano_id INT NOT NULL,
  status ENUM('TRIAL','ATIVA','ATRASADA','SUSPENSA','CANCELADA') NOT NULL DEFAULT 'TRIAL',
  inicio DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data_fim DATETIME NULL,
  INDEX ix_assinaturas_escritorio (escritorio_id),
  UNIQUE KEY uq_r26_assinaturas_tenant_id (escritorio_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  nome VARCHAR(160) NOT NULL,
  email VARCHAR(191) NOT NULL UNIQUE,
  senha_hash VARCHAR(255) NOT NULL,
  sessao_versao INT UNSIGNED NOT NULL DEFAULT 0,
  email_verificado_em DATETIME NULL,
  mfa_segredo TEXT NULL,
  mfa_pendente TEXT NULL,
  mfa_ultimo_contador BIGINT NULL,
  falhas_login INT UNSIGNED NOT NULL DEFAULT 0,
  bloqueado_ate DATETIME NULL,
  papel ENUM('ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA','CLIENTE') NOT NULL DEFAULT 'ADVOGADO',
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  cliente_id INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  notificacoes_email TINYINT(1) NOT NULL DEFAULT 0,
  INDEX ix_usuarios_tenant (escritorio_id, ativo),
  UNIQUE KEY uq_usuarios_tenant_id (escritorio_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clientes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  tipo ENUM('PF','PJ') NOT NULL DEFAULT 'PF',
  nome VARCHAR(190) NOT NULL,
  documento VARCHAR(20) NOT NULL,
  email VARCHAR(191) NULL,
  telefone VARCHAR(25) NULL,
  observacoes TEXT NULL,
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cliente_documento (escritorio_id, documento),
  UNIQUE KEY uq_clientes_tenant_id (escritorio_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS processos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  numero VARCHAR(50) NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  sigilo TINYINT(1) NOT NULL DEFAULT 0,
  cliente_id INT NOT NULL,
  responsavel_id INT NOT NULL,
  tribunal VARCHAR(120) NULL,
  area VARCHAR(90) NULL,
  situacao ENUM('ATIVO','SUSPENSO','ENCERRADO','ARQUIVADO') NOT NULL DEFAULT 'ATIVO',
  descricao TEXT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_processo_tenant_numero (escritorio_id, numero),
  INDEX ix_processos_criado (escritorio_id, criado_em),
  UNIQUE KEY uq_processos_tenant_id (escritorio_id, id),
  INDEX ix_processo_cliente (escritorio_id, cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prazos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  processo_id INT NOT NULL,
  responsavel_id INT NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  origem VARCHAR(255) NOT NULL,
  criterio TEXT NULL,
  data_final DATETIME NOT NULL,
  situacao ENUM('ABERTO','CONCLUIDO','CANCELADO') NOT NULL DEFAULT 'ABERTO',
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_prazos_data (escritorio_id, situacao, data_final),
  UNIQUE KEY uq_prazos_tenant_id (escritorio_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tarefas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  descricao TEXT NULL,
  responsavel_id INT NOT NULL,
  prioridade ENUM('BAIXA','MEDIA','ALTA') NOT NULL DEFAULT 'MEDIA',
  situacao ENUM('A_FAZER','EM_ANDAMENTO','CONCLUIDA') NOT NULL DEFAULT 'A_FAZER',
  data_entrega DATETIME NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_tarefas_status (escritorio_id, situacao)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agenda (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  tipo ENUM('AUDIENCIA','REUNIAO','DILIGENCIA','OUTRO') NOT NULL DEFAULT 'REUNIAO',
  inicio DATETIME NOT NULL,
  fim DATETIME NULL,
  local VARCHAR(200) NULL,
  processo_id INT NULL,
  observacoes TEXT NULL,
  compartilhar_cliente TINYINT(1) NOT NULL DEFAULT 0,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_agenda_inicio (escritorio_id, inicio)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lancamentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  descricao VARCHAR(190) NOT NULL,
  tipo ENUM('RECEITA','DESPESA') NOT NULL,
  valor DECIMAL(12,2) NOT NULL,
  vencimento DATE NOT NULL,
  status ENUM('PENDENTE','PAGO') NOT NULL DEFAULT 'PENDENTE',
  cliente_id INT NULL,
  compartilhar_cliente TINYINT(1) NOT NULL DEFAULT 0,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_lancamentos_status (escritorio_id, tipo, status),
  INDEX ix_lancamentos_vencimento (escritorio_id, vencimento)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS documentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  processo_id INT NULL,
  nome_original VARCHAR(255) NOT NULL,
  arquivo_chave VARCHAR(100) NOT NULL UNIQUE,
  mime VARCHAR(100) NOT NULL,
  tamanho_bytes INT NOT NULL,
  enviado_por INT NOT NULL,
  compartilhar_cliente TINYINT(1) NOT NULL DEFAULT 0,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_documentos_tenant (escritorio_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auditoria (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  usuario_id INT NULL,
  acao VARCHAR(80) NOT NULL,
  entidade VARCHAR(80) NOT NULL,
  entidade_id BIGINT NULL,
  detalhes JSON NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_auditoria_tenant (escritorio_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS convites_clientes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  cliente_id INT NOT NULL,
  email VARCHAR(191) NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expira_em DATETIME NOT NULL,
  utilizado_em DATETIME NULL,
  revogado_em DATETIME NULL,
  criado_por INT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_convites_tenant (escritorio_id, cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS verificacoes_email (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  usuario_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expira_em DATETIME NOT NULL,
  usado_em DATETIME NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_verificacoes_usuario (usuario_id, expira_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS historico_prazos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  prazo_id INT NOT NULL,
  usuario_id INT NOT NULL,
  data_anterior DATETIME NOT NULL,
  data_nova DATETIME NOT NULL,
  justificativa TEXT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_historico_prazos_tenant (escritorio_id, prazo_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS convites_cadastro (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  criado_por INT NOT NULL,
  tipo ENUM('CLIENTE','FUNCIONARIO') NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expira_em DATETIME NOT NULL,
  usado_em DATETIME NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reutilizavel TINYINT(1) NOT NULL DEFAULT 0,
  INDEX ix_convites_cadastro_tenant (escritorio_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS solicitacoes_acesso (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  usuario_id INT NOT NULL,
  tipo ENUM('CLIENTE','FUNCIONARIO') NOT NULL,
  status ENUM('PENDENTE','APROVADO','RECUSADO') NOT NULL DEFAULT 'PENDENTE',
  solicitado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decidido_em DATETIME NULL,
  decidido_por INT NULL,
  dados_cliente JSON NULL,
  UNIQUE KEY uq_solicitacao_usuario (usuario_id),
  INDEX ix_solicitacoes_pendentes (escritorio_id, status, solicitado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recuperacoes_senha (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  usuario_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expira_em DATETIME NOT NULL,
  usado_em DATETIME NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_recuperacoes_usuario (usuario_id, expira_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conferencias_prazos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  prazo_id INT NOT NULL,
  usuario_id INT NOT NULL,
  entrada_json JSON NOT NULL,
  previsao_calculada DATETIME NOT NULL,
  fundamentacao TEXT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX ix_conferencias_tenant (escritorio_id, prazo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cobrancas_assinaturas (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  assinatura_id INT NOT NULL,
  referencia VARCHAR(100) NOT NULL,
  preapproval_id VARCHAR(128) NULL,
  checkout_url TEXT NULL,
  status_provider VARCHAR(40) NOT NULL DEFAULT 'creating',
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  valor_contratado DECIMAL(12,2) NULL,
  moeda CHAR(3) NULL,
  inicio_recorrencia_em DATETIME(3) NULL,
  provider_atualizado_em DATETIME(3) NULL,
  provider_version BIGINT UNSIGNED NULL,
  conciliado_em DATETIME(3) NULL,
  conciliacao_erro VARCHAR(191) NULL,
  criacao_payload JSON NULL,
  criacao_tentada_em DATETIME(3) NULL,
  UNIQUE KEY uq_cobranca_escritorio (escritorio_id),
  UNIQUE KEY uq_cobranca_referencia (referencia),
  UNIQUE KEY uq_cobranca_preapproval (preapproval_id),
  UNIQUE KEY uq_r26_cobrancas_assinaturas_tenant_id (escritorio_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pagamentos_assinaturas (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  cobranca_id BIGINT NOT NULL,
  referencia_provider VARCHAR(40) NOT NULL,
  status_provider VARCHAR(40) NOT NULL,
  valor DECIMAL(12,2) NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  preapproval_id VARCHAR(128) NULL,
  referencia_externa VARCHAR(100) NULL,
  moeda CHAR(3) NULL,
  competencia_inicio DATETIME(3) NULL,
  competencia_fim DATETIME(3) NULL,
  provider_atualizado_em DATETIME(3) NULL,
  UNIQUE KEY uq_fatura_provider (referencia_provider),
  INDEX ix_faturas_tenant (escritorio_id, criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS normas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NULL,
  escopo_id INT AS (COALESCE(escritorio_id, 0)) STORED,
  urn VARCHAR(255) NOT NULL,
  tipo VARCHAR(30) NOT NULL,
  numero VARCHAR(20) NOT NULL,
  data_norma DATE NOT NULL,
  apelido VARCHAR(80) NULL,
  resumo VARCHAR(400) NOT NULL,
  url_texto VARCHAR(300) NULL,
  fonte VARCHAR(30) NOT NULL DEFAULT 'CURADORIA',
  ativo TINYINT(1) NOT NULL DEFAULT 1,
  criado_por INT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_normas_escopo_urn (escopo_id, urn),
  INDEX ix_normas_escritorio (escritorio_id, ativo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS processos_normas (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  processo_id INT NOT NULL,
  norma_id INT NOT NULL,
  dispositivo VARCHAR(120) NOT NULL DEFAULT '',
  observacao VARCHAR(500) NULL,
  criado_por INT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_processo_norma (escritorio_id, processo_id, norma_id, dispositivo),
  INDEX ix_processos_normas_norma (norma_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS dias_sem_expediente (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  dia DATE NOT NULL,
  descricao VARCHAR(190) NOT NULL,
  abrangencia VARCHAR(120) NOT NULL,
  fundamento VARCHAR(255) NOT NULL,
  norma_id INT NULL,
  criado_por INT NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_dias_sem_expediente (escritorio_id, dia, abrangencia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notificacoes_enviadas (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  usuario_id INT NOT NULL,
  tipo VARCHAR(40) NOT NULL,
  dia DATE NOT NULL,
  itens INT UNSIGNED NOT NULL DEFAULT 0,
  enviado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_notificacoes_usuario_tipo_dia (usuario_id, tipo, dia),
  INDEX ix_notificacoes_dia (dia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mfa_codigos_recuperacao (
  usuario_id INT NOT NULL,
  codigo_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  usado_em DATETIME NULL,
  PRIMARY KEY (usuario_id, codigo_hash),
  INDEX ix_mfa_recuperacao_usuario_uso (usuario_id, usado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. AUXILIARES DE MIGRAÇÃO (removidas ao final).
-- Índices/FKs são comparados pela definição completa, não só pelo nome.
DELIMITER $$
DROP PROCEDURE IF EXISTS lm_r26_coluna$$
CREATE PROCEDURE lm_r26_coluna(IN p_tabela VARCHAR(64), IN p_coluna VARCHAR(64), IN p_definicao TEXT)
SQL SECURITY INVOKER
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=p_tabela AND COLUMN_NAME=p_coluna) THEN
    SET @lm_r26_ddl=CONCAT('ALTER TABLE `',p_tabela,'` ADD COLUMN `',p_coluna,'` ',p_definicao);
    PREPARE lm_r26_stmt FROM @lm_r26_ddl;
    EXECUTE lm_r26_stmt;
    DEALLOCATE PREPARE lm_r26_stmt;
  END IF;
END$$

DROP PROCEDURE IF EXISTS lm_r26_indice$$
CREATE PROCEDURE lm_r26_indice(IN p_tabela VARCHAR(64), IN p_nome VARCHAR(64), IN p_colunas VARCHAR(500), IN p_unico TINYINT)
SQL SECURITY INVOKER
BEGIN
  DECLARE v_equivalentes INT DEFAULT 0;
  DECLARE v_mensagem VARCHAR(128);
  SELECT COUNT(*) INTO v_equivalentes FROM (
    SELECT INDEX_NAME, NON_UNIQUE,
           GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS colunas,
           SUM(SUB_PART IS NOT NULL OR COLUMN_NAME IS NULL) AS parcial,
           COUNT(*) AS quantidade
      FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=p_tabela
     GROUP BY INDEX_NAME,NON_UNIQUE
  ) i WHERE colunas=p_colunas AND parcial=0
        AND quantidade=1+LENGTH(p_colunas)-LENGTH(REPLACE(p_colunas,',',''))
        AND (p_unico=0 OR NON_UNIQUE=0);
  IF v_equivalentes=0 THEN
    IF EXISTS (SELECT 1 FROM information_schema.STATISTICS
               WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=p_tabela AND INDEX_NAME=p_nome) THEN
      SET v_mensagem=CONCAT('Indice incompativel: ',p_tabela,'.',p_nome);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT=v_mensagem;
    END IF;
    SET @lm_r26_ddl=CONCAT('ALTER TABLE `',p_tabela,'` ADD ',IF(p_unico=1,'UNIQUE ',''),'INDEX `',p_nome,'` (',p_colunas,')');
    PREPARE lm_r26_stmt FROM @lm_r26_ddl;
    EXECUTE lm_r26_stmt;
    DEALLOCATE PREPARE lm_r26_stmt;
  END IF;
END$$

DROP PROCEDURE IF EXISTS lm_r26_fk$$
CREATE PROCEDURE lm_r26_fk(IN p_tabela VARCHAR(64), IN p_nome VARCHAR(64), IN p_colunas VARCHAR(500), IN p_pai VARCHAR(64), IN p_colunas_pai VARCHAR(500))
SQL SECURITY INVOKER
BEGIN
  DECLARE v_equivalentes INT DEFAULT 0;
  DECLARE v_inseguras INT DEFAULT 0;
  DECLARE v_mensagem VARCHAR(128);
  SELECT COUNT(*),COALESCE(SUM(DELETE_RULE NOT IN ('RESTRICT','NO ACTION') OR UPDATE_RULE NOT IN ('RESTRICT','NO ACTION')),0)
    INTO v_equivalentes,v_inseguras
    FROM (
      SELECT k.CONSTRAINT_NAME,r.DELETE_RULE,r.UPDATE_RULE,
             GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ',') AS colunas,
             GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ',') AS colunas_pai,
             MAX(k.REFERENCED_TABLE_NAME) AS pai,
             MAX(k.REFERENCED_TABLE_SCHEMA) AS banco_pai,
             COUNT(*) AS quantidade
        FROM information_schema.KEY_COLUMN_USAGE k
        JOIN information_schema.REFERENTIAL_CONSTRAINTS r
          ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.TABLE_NAME=k.TABLE_NAME AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME
       WHERE k.TABLE_SCHEMA=DATABASE() AND k.TABLE_NAME=p_tabela
       GROUP BY k.CONSTRAINT_NAME,r.DELETE_RULE,r.UPDATE_RULE
    ) f WHERE colunas=p_colunas AND colunas_pai=p_colunas_pai AND pai=p_pai AND banco_pai=DATABASE()
          AND quantidade=1+LENGTH(p_colunas)-LENGTH(REPLACE(p_colunas,',',''));
  IF v_inseguras>0 THEN
    SET v_mensagem=CONCAT('FK com cascata/SET NULL: ',p_tabela,' -> ',p_pai);
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT=v_mensagem;
  END IF;
  IF v_equivalentes=0 THEN
    IF EXISTS (SELECT 1 FROM information_schema.TABLE_CONSTRAINTS
               WHERE CONSTRAINT_SCHEMA=DATABASE() AND CONSTRAINT_NAME=p_nome AND CONSTRAINT_TYPE='FOREIGN KEY') THEN
      SET v_mensagem=CONCAT('Nome de FK em conflito: ',p_nome);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT=v_mensagem;
    END IF;
    SET @lm_r26_ddl=CONCAT('ALTER TABLE `',p_tabela,'` ADD CONSTRAINT `',p_nome,'` FOREIGN KEY (',p_colunas,') REFERENCES `',p_pai,'` (',p_colunas_pai,') ON UPDATE RESTRICT ON DELETE RESTRICT');
    PREPARE lm_r26_stmt FROM @lm_r26_ddl;
    EXECUTE lm_r26_stmt;
    DEALLOCATE PREPARE lm_r26_stmt;
  END IF;
END$$

DROP PROCEDURE IF EXISTS lm_r26_atualizar$$
CREATE PROCEDURE lm_r26_atualizar()
SQL SECURITY INVOKER
BEGIN
  DECLARE v_tipo TEXT;
  DECLARE v_charset VARCHAR(64);
  DECLARE v_collation VARCHAR(64);
  DECLARE v_default TEXT;
  -- Amplia a nulabilidade, sem reduzir um VARCHAR personalizado.
  IF EXISTS (SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()
             AND TABLE_NAME='escritorios' AND COLUMN_NAME='documento' AND IS_NULLABLE='NO') THEN
    SELECT COLUMN_TYPE,CHARACTER_SET_NAME,COLLATION_NAME,COLUMN_DEFAULT
      INTO v_tipo,v_charset,v_collation,v_default FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='escritorios' AND COLUMN_NAME='documento';
    IF v_tipo NOT LIKE 'varchar(%)' OR v_default IS NOT NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Tipo/default personalizado em escritorios.documento. Revise manualmente.';
    END IF;
    SET @lm_r26_ddl=CONCAT('ALTER TABLE escritorios MODIFY COLUMN documento ',v_tipo,
      ' CHARACTER SET ',v_charset,' COLLATE ',v_collation,' NULL DEFAULT NULL');
    PREPARE lm_r26_stmt FROM @lm_r26_ddl; EXECUTE lm_r26_stmt; DEALLOCATE PREPARE lm_r26_stmt;
  END IF;
  -- Só altera o ENUM legado conhecido, acrescentando CLIENTE ao fim.
  SELECT COLUMN_TYPE INTO v_tipo FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='usuarios' AND COLUMN_NAME='papel';
  IF BINARY v_tipo = BINARY 'enum(''ADMIN'',''ADVOGADO'',''ESTAGIARIO'',''FINANCEIRO'',''SECRETARIA'')' THEN
    ALTER TABLE usuarios MODIFY COLUMN papel
      ENUM('ADMIN','ADVOGADO','ESTAGIARIO','FINANCEIRO','SECRETARIA','CLIENTE') NOT NULL DEFAULT 'ADVOGADO';
  ELSEIF BINARY v_tipo <> BINARY 'enum(''ADMIN'',''ADVOGADO'',''ESTAGIARIO'',''FINANCEIRO'',''SECRETARIA'',''CLIENTE'')' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='usuarios.papel personalizado ou incompativel. Revise os perfis antes de continuar.';
  END IF;

  -- 3. COLUNAS ADITIVAS. Sem preenchimento de históricos financeiros.
  CALL lm_r26_coluna('planos','ativo','TINYINT(1) NOT NULL DEFAULT 1');
  CALL lm_r26_coluna('planos','max_processos_ativos','INT NULL');
  CALL lm_r26_coluna('assinaturas','data_fim','DATETIME NULL');
  CALL lm_r26_coluna('usuarios','cliente_id','INT NULL');
  CALL lm_r26_coluna('usuarios','sessao_versao','INT UNSIGNED NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('usuarios','email_verificado_em','DATETIME NULL');
  CALL lm_r26_coluna('usuarios','mfa_segredo','TEXT NULL');
  CALL lm_r26_coluna('usuarios','mfa_pendente','TEXT NULL');
  CALL lm_r26_coluna('usuarios','mfa_ultimo_contador','BIGINT NULL');
  CALL lm_r26_coluna('usuarios','falhas_login','INT UNSIGNED NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('usuarios','bloqueado_ate','DATETIME NULL');
  CALL lm_r26_coluna('usuarios','notificacoes_email','TINYINT(1) NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('processos','sigilo','TINYINT(1) NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('documentos','compartilhar_cliente','TINYINT(1) NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('agenda','compartilhar_cliente','TINYINT(1) NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('lancamentos','compartilhar_cliente','TINYINT(1) NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('convites_clientes','revogado_em','DATETIME NULL');
  CALL lm_r26_coluna('convites_cadastro','reutilizavel','TINYINT(1) NOT NULL DEFAULT 0');
  CALL lm_r26_coluna('solicitacoes_acesso','dados_cliente','JSON NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','valor_contratado','DECIMAL(12,2) NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','moeda','CHAR(3) NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','inicio_recorrencia_em','DATETIME(3) NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','provider_atualizado_em','DATETIME(3) NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','provider_version','BIGINT UNSIGNED NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','conciliado_em','DATETIME(3) NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','conciliacao_erro','VARCHAR(191) NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','criacao_payload','JSON NULL');
  CALL lm_r26_coluna('cobrancas_assinaturas','criacao_tentada_em','DATETIME(3) NULL');
  CALL lm_r26_coluna('pagamentos_assinaturas','preapproval_id','VARCHAR(128) NULL');
  CALL lm_r26_coluna('pagamentos_assinaturas','referencia_externa','VARCHAR(100) NULL');
  CALL lm_r26_coluna('pagamentos_assinaturas','moeda','CHAR(3) NULL');
  CALL lm_r26_coluna('pagamentos_assinaturas','competencia_inicio','DATETIME(3) NULL');
  CALL lm_r26_coluna('pagamentos_assinaturas','competencia_fim','DATETIME(3) NULL');
  CALL lm_r26_coluna('pagamentos_assinaturas','provider_atualizado_em','DATETIME(3) NULL');

  -- 4. ÍNDICES, inclusive unicidade e chaves compostas dos pais.
  CALL lm_r26_indice('planos','uq_r26_planos_nome','nome',1);
  CALL lm_r26_indice('escritorios','uq_r26_escritorios_documento','documento',1);
  CALL lm_r26_indice('assinaturas','ix_assinaturas_escritorio','escritorio_id',0);
  CALL lm_r26_indice('assinaturas','uq_r26_assinaturas_tenant_id','escritorio_id,id',1);
  CALL lm_r26_indice('usuarios','uq_r26_usuarios_email','email',1);
  CALL lm_r26_indice('usuarios','ix_usuarios_tenant','escritorio_id,ativo',0);
  CALL lm_r26_indice('usuarios','uq_usuarios_tenant_id','escritorio_id,id',1);
  CALL lm_r26_indice('clientes','uq_cliente_documento','escritorio_id,documento',1);
  CALL lm_r26_indice('clientes','uq_clientes_tenant_id','escritorio_id,id',1);
  CALL lm_r26_indice('processos','uq_processo_tenant_numero','escritorio_id,numero',1);
  CALL lm_r26_indice('processos','ix_processos_criado','escritorio_id,criado_em',0);
  CALL lm_r26_indice('processos','uq_processos_tenant_id','escritorio_id,id',1);
  CALL lm_r26_indice('processos','ix_processo_cliente','escritorio_id,cliente_id',0);
  CALL lm_r26_indice('prazos','ix_prazos_data','escritorio_id,situacao,data_final',0);
  CALL lm_r26_indice('prazos','uq_prazos_tenant_id','escritorio_id,id',1);
  CALL lm_r26_indice('tarefas','ix_tarefas_status','escritorio_id,situacao',0);
  CALL lm_r26_indice('agenda','ix_agenda_inicio','escritorio_id,inicio',0);
  CALL lm_r26_indice('lancamentos','ix_lancamentos_status','escritorio_id,tipo,status',0);
  CALL lm_r26_indice('lancamentos','ix_lancamentos_vencimento','escritorio_id,vencimento',0);
  CALL lm_r26_indice('documentos','uq_r26_documentos_arquivo_chave','arquivo_chave',1);
  CALL lm_r26_indice('documentos','ix_documentos_tenant','escritorio_id,criado_em',0);
  CALL lm_r26_indice('auditoria','ix_auditoria_tenant','escritorio_id,criado_em',0);
  CALL lm_r26_indice('convites_clientes','uq_r26_convites_clientes_token_hash','token_hash',1);
  CALL lm_r26_indice('convites_clientes','ix_convites_tenant','escritorio_id,cliente_id',0);
  CALL lm_r26_indice('verificacoes_email','uq_r26_verificacoes_email_token_hash','token_hash',1);
  CALL lm_r26_indice('verificacoes_email','ix_verificacoes_usuario','usuario_id,expira_em',0);
  CALL lm_r26_indice('historico_prazos','ix_historico_prazos_tenant','escritorio_id,prazo_id,id',0);
  CALL lm_r26_indice('convites_cadastro','uq_r26_convites_cadastro_token_hash','token_hash',1);
  CALL lm_r26_indice('convites_cadastro','ix_convites_cadastro_tenant','escritorio_id,criado_em',0);
  CALL lm_r26_indice('solicitacoes_acesso','uq_solicitacao_usuario','usuario_id',1);
  CALL lm_r26_indice('solicitacoes_acesso','ix_solicitacoes_pendentes','escritorio_id,status,solicitado_em',0);
  CALL lm_r26_indice('recuperacoes_senha','uq_r26_recuperacoes_senha_token_hash','token_hash',1);
  CALL lm_r26_indice('recuperacoes_senha','ix_recuperacoes_usuario','usuario_id,expira_em',0);
  CALL lm_r26_indice('conferencias_prazos','ix_conferencias_tenant','escritorio_id,prazo_id',0);
  CALL lm_r26_indice('cobrancas_assinaturas','uq_cobranca_escritorio','escritorio_id',1);
  CALL lm_r26_indice('cobrancas_assinaturas','uq_cobranca_referencia','referencia',1);
  CALL lm_r26_indice('cobrancas_assinaturas','uq_cobranca_preapproval','preapproval_id',1);
  CALL lm_r26_indice('cobrancas_assinaturas','uq_r26_cobrancas_assinaturas_tenant_id','escritorio_id,id',1);
  CALL lm_r26_indice('pagamentos_assinaturas','uq_fatura_provider','referencia_provider',1);
  CALL lm_r26_indice('pagamentos_assinaturas','ix_faturas_tenant','escritorio_id,criado_em',0);
  CALL lm_r26_indice('normas','uq_normas_escopo_urn','escopo_id,urn',1);
  CALL lm_r26_indice('normas','ix_normas_escritorio','escritorio_id,ativo',0);
  CALL lm_r26_indice('processos_normas','uq_processo_norma','escritorio_id,processo_id,norma_id,dispositivo',1);
  CALL lm_r26_indice('processos_normas','ix_processos_normas_norma','norma_id',0);
  CALL lm_r26_indice('dias_sem_expediente','uq_dias_sem_expediente','escritorio_id,dia,abrangencia',1);
  CALL lm_r26_indice('notificacoes_enviadas','uq_notificacoes_usuario_tipo_dia','usuario_id,tipo,dia',1);
  CALL lm_r26_indice('notificacoes_enviadas','ix_notificacoes_dia','dia',0);
  CALL lm_r26_indice('mfa_codigos_recuperacao','uq_r26_mfa_codigos_recuperacao_chave','usuario_id,codigo_hash',1);
  CALL lm_r26_indice('mfa_codigos_recuperacao','ix_mfa_recuperacao_usuario_uso','usuario_id,usado_em',0);
  CALL lm_r26_indice('processos','ix_processos_tenant_responsavel','escritorio_id,responsavel_id,id',0);
  CALL lm_r26_indice('processos','ix_processos_tenant_titulo','escritorio_id,titulo',0);
  CALL lm_r26_indice('tarefas','ix_tarefas_tenant_responsavel','escritorio_id,responsavel_id,id',0);
  CALL lm_r26_indice('documentos','ix_documentos_processo','escritorio_id,processo_id',0);
  CALL lm_r26_indice('lancamentos','ix_lancamentos_tenant_mes','escritorio_id,status,tipo,vencimento',0);
  CALL lm_r26_indice('clientes','ix_clientes_tenant_nome','escritorio_id,nome',0);
  CALL lm_r26_indice('pagamentos_assinaturas','ix_pagamentos_conciliacao','cobranca_id,escritorio_id,preapproval_id,referencia_externa',0);
  CALL lm_r26_indice('pagamentos_assinaturas','ix_pagamentos_competencia','escritorio_id,competencia_inicio,id',0);

  -- 5. RELAÇÕES. Falha em dados órfãos ou de outro escritório.
  CALL lm_r26_fk('assinaturas','fk_r26_assinaturas_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('assinaturas','fk_r26_assinaturas_2','plano_id','planos','id');
  CALL lm_r26_fk('usuarios','fk_r26_usuarios_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('clientes','fk_r26_clientes_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('processos','fk_r26_processos_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('processos','fk_r26_processos_2','escritorio_id,cliente_id','clientes','escritorio_id,id');
  CALL lm_r26_fk('processos','fk_r26_processos_3','escritorio_id,responsavel_id','usuarios','escritorio_id,id');
  CALL lm_r26_fk('prazos','fk_r26_prazos_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('prazos','fk_r26_prazos_2','escritorio_id,processo_id','processos','escritorio_id,id');
  CALL lm_r26_fk('prazos','fk_r26_prazos_3','escritorio_id,responsavel_id','usuarios','escritorio_id,id');
  CALL lm_r26_fk('tarefas','fk_r26_tarefas_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('tarefas','fk_r26_tarefas_2','escritorio_id,responsavel_id','usuarios','escritorio_id,id');
  CALL lm_r26_fk('agenda','fk_r26_agenda_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('agenda','fk_r26_agenda_2','escritorio_id,processo_id','processos','escritorio_id,id');
  CALL lm_r26_fk('lancamentos','fk_r26_lancamentos_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('lancamentos','fk_r26_lancamentos_2','escritorio_id,cliente_id','clientes','escritorio_id,id');
  CALL lm_r26_fk('documentos','fk_r26_documentos_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('documentos','fk_r26_documentos_2','escritorio_id,processo_id','processos','escritorio_id,id');
  CALL lm_r26_fk('documentos','fk_r26_documentos_3','escritorio_id,enviado_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('auditoria','fk_r26_auditoria_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('convites_clientes','fk_r26_convites_clientes_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('convites_clientes','fk_r26_convites_clientes_2','escritorio_id,cliente_id','clientes','escritorio_id,id');
  CALL lm_r26_fk('convites_clientes','fk_r26_convites_clientes_3','escritorio_id,criado_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('verificacoes_email','fk_r26_verificacoes_email_1','usuario_id','usuarios','id');
  CALL lm_r26_fk('historico_prazos','fk_r26_historico_prazos_1','escritorio_id,prazo_id','prazos','escritorio_id,id');
  CALL lm_r26_fk('historico_prazos','fk_r26_historico_prazos_2','escritorio_id,usuario_id','usuarios','escritorio_id,id');
  CALL lm_r26_fk('convites_cadastro','fk_r26_convites_cadastro_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('convites_cadastro','fk_r26_convites_cadastro_2','escritorio_id,criado_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('solicitacoes_acesso','fk_r26_solicitacoes_acesso_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('solicitacoes_acesso','fk_r26_solicitacoes_acesso_2','escritorio_id,usuario_id','usuarios','escritorio_id,id');
  CALL lm_r26_fk('solicitacoes_acesso','fk_r26_solicitacoes_acesso_3','escritorio_id,decidido_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('recuperacoes_senha','fk_r26_recuperacoes_senha_1','usuario_id','usuarios','id');
  CALL lm_r26_fk('conferencias_prazos','fk_conferencias_prazo','escritorio_id,prazo_id','prazos','escritorio_id,id');
  CALL lm_r26_fk('conferencias_prazos','fk_conferencias_usuario','escritorio_id,usuario_id','usuarios','escritorio_id,id');
  CALL lm_r26_fk('cobrancas_assinaturas','fk_r26_cobrancas_assinaturas_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('cobrancas_assinaturas','fk_r26_cobrancas_assinaturas_2','assinatura_id','assinaturas','id');
  CALL lm_r26_fk('pagamentos_assinaturas','fk_r26_pagamentos_assinaturas_1','escritorio_id','escritorios','id');
  CALL lm_r26_fk('pagamentos_assinaturas','fk_r26_pagamentos_assinaturas_2','cobranca_id','cobrancas_assinaturas','id');
  CALL lm_r26_fk('normas','fk_normas_escritorio','escritorio_id','escritorios','id');
  CALL lm_r26_fk('normas','fk_normas_usuario','escritorio_id,criado_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('processos_normas','fk_pn_escritorio','escritorio_id','escritorios','id');
  CALL lm_r26_fk('processos_normas','fk_pn_processo','escritorio_id,processo_id','processos','escritorio_id,id');
  CALL lm_r26_fk('processos_normas','fk_pn_usuario','escritorio_id,criado_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('processos_normas','fk_pn_norma','norma_id','normas','id');
  CALL lm_r26_fk('dias_sem_expediente','fk_dse_escritorio','escritorio_id','escritorios','id');
  CALL lm_r26_fk('dias_sem_expediente','fk_dse_usuario','escritorio_id,criado_por','usuarios','escritorio_id,id');
  CALL lm_r26_fk('dias_sem_expediente','fk_dse_norma','norma_id','normas','id');
  CALL lm_r26_fk('notificacoes_enviadas','fk_notificacoes_usuario','usuario_id','usuarios','id');
  CALL lm_r26_fk('mfa_codigos_recuperacao','fk_mfa_recuperacao_usuario','usuario_id','usuarios','id');
  CALL lm_r26_fk('usuarios','fk_usuarios_cliente_tenant','escritorio_id,cliente_id','clientes','escritorio_id,id');
  CALL lm_r26_fk('cobrancas_assinaturas','fk_r26_cobranca_assinatura_tenant','escritorio_id,assinatura_id','assinaturas','escritorio_id,id');
  CALL lm_r26_fk('pagamentos_assinaturas','fk_r26_pagamento_cobranca_tenant','escritorio_id,cobranca_id','cobrancas_assinaturas','escritorio_id,id');
END$$
DELIMITER ;
CALL lm_r26_atualizar();
DROP PROCEDURE lm_r26_atualizar;
DROP PROCEDURE lm_r26_fk;
DROP PROCEDURE lm_r26_indice;
DROP PROCEDURE lm_r26_coluna;
SET @lm_r26_ddl=NULL;

-- 6. AUDITORIA SOMENTE DE INSERÇÃO (RN-014).
-- Aplicação em manutenção: cada trigger é recriado individualmente.
-- A conta da aplicação não deve possuir DROP, ALTER, TRIGGER, CREATE,
-- privilégios administrativos nem papéis que concedam esses direitos.
-- TRUNCATE/DROP e cascatas não são bloqueados por triggers de DELETE;
-- por isso a pré-verificação recusa cascatas e exige conta sem DDL.
-- Um REVOKE na tabela não anula GRANT mais amplo no banco/global.

DELIMITER $$
DROP TRIGGER IF EXISTS trg_auditoria_nao_atualiza$$
CREATE TRIGGER trg_auditoria_nao_atualiza
BEFORE UPDATE ON auditoria FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Auditoria é somente de inserção';
END$$
DROP TRIGGER IF EXISTS trg_auditoria_nao_apaga$$
CREATE TRIGGER trg_auditoria_nao_apaga
BEFORE DELETE ON auditoria FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Auditoria é somente de inserção';
END$$
DELIMITER ;

-- Tokens: o banco guarda hashes; expiração e consumo atômico são
-- verificados pelo backend. Recuperação de senha usa 1h; convites de
-- equipe também usam recuperacoes_senha e possuem validade de 48h.
-- Limites de plano NULL preservam a ausência de definição comercial;
-- a migração não cria limites, assinaturas nem pagamentos aprovados.
-- Avisos por e-mail ficam desligados quando a preferência ainda não
-- existia (notificacoes_email=0); cada usuário pode ativá-los no perfil.
-- Convites antigos continuam de uso único (reutilizavel=0).
-- Normas gerais (escritorio_id NULL) podem ser usadas por todos; a
-- visibilidade de normas privadas é conferida nas rotas do backend.

-- 7. DADOS INICIAIS. Somente registros ausentes.
INSERT INTO planos (nome, max_usuarios, armazenamento_mb, preco_mensal)
SELECT 'Individual', 1, 1024, 0.00 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM planos WHERE nome = 'Individual');

INSERT INTO planos (nome, max_usuarios, armazenamento_mb, preco_mensal)
SELECT 'Profissional', 10, 10240, 0.00 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM planos WHERE nome = 'Profissional');

INSERT INTO planos (nome, max_usuarios, armazenamento_mb, preco_mensal)
SELECT 'Empresarial', 100, 102400, 0.00 FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM planos WHERE nome = 'Empresarial');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:constituicao:1988-10-05;1988','CONSTITUICAO','1988','1988-10-05','CF/88','Constituição da República Federativa do Brasil de 1988.','https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:constituicao:1988-10-05;1988');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2002-01-10;10406','LEI','10.406','2002-01-10','Código Civil','Institui o Código Civil.','https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2002-01-10;10406');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2015-03-16;13105','LEI','13.105','2015-03-16','CPC','Código de Processo Civil.','https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2015-03-16;13105');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:decreto.lei:1940-12-07;2848','DECRETO_LEI','2.848','1940-12-07','Código Penal','Código Penal.','https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848compilado.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:decreto.lei:1940-12-07;2848');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:decreto.lei:1941-10-03;3689','DECRETO_LEI','3.689','1941-10-03','CPP','Código de Processo Penal.','https://www.planalto.gov.br/ccivil_03/decreto-lei/del3689compilado.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:decreto.lei:1941-10-03;3689');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:decreto.lei:1943-05-01;5452','DECRETO_LEI','5.452','1943-05-01','CLT','Aprova a Consolidação das Leis do Trabalho.','https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:decreto.lei:1943-05-01;5452');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1990-09-11;8078','LEI','8.078','1990-09-11','CDC','Dispõe sobre a proteção do consumidor e dá outras providências.','https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1990-09-11;8078');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1966-10-25;5172','LEI','5.172','1966-10-25','CTN','Dispõe sobre o Sistema Tributário Nacional e institui normas gerais de direito tributário aplicáveis à União, Estados e Municípios.','https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1966-10-25;5172');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1995-09-26;9099','LEI','9.099','1995-09-26','Juizados Especiais','Dispõe sobre os Juizados Especiais Cíveis e Criminais e dá outras providências.','https://www.planalto.gov.br/ccivil_03/leis/l9099.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1995-09-26;9099');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1994-07-04;8906','LEI','8.906','1994-07-04','Estatuto da Advocacia','Dispõe sobre o Estatuto da Advocacia e a Ordem dos Advogados do Brasil (OAB).','https://www.planalto.gov.br/ccivil_03/leis/l8906.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1994-07-04;8906');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2018-08-14;13709','LEI','13.709','2018-08-14','LGPD','Lei Geral de Proteção de Dados Pessoais (LGPD).','https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2018-08-14;13709');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1990-07-13;8069','LEI','8.069','1990-07-13','ECA','Dispõe sobre o Estatuto da Criança e do Adolescente e dá outras providências.','https://www.planalto.gov.br/ccivil_03/leis/l8069.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1990-07-13;8069');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1980-09-22;6830','LEI','6.830','1980-09-22','Lei de Execução Fiscal','Dispõe sobre a cobrança judicial da Dívida Ativa da Fazenda Pública, e dá outras providências.','https://www.planalto.gov.br/ccivil_03/leis/l6830.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1980-09-22;6830');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1999-01-29;9784','LEI','9.784','1999-01-29','Processo Administrativo Federal','Regula o processo administrativo no âmbito da Administração Pública Federal.','https://www.planalto.gov.br/ccivil_03/leis/l9784.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1999-01-29;9784');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1991-10-18;8245','LEI','8.245','1991-10-18','Lei do Inquilinato','Dispõe sobre as locações dos imóveis urbanos e os procedimentos a elas pertinentes.','https://www.planalto.gov.br/ccivil_03/leis/l8245.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1991-10-18;8245');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2005-02-09;11101','LEI','11.101','2005-02-09','Recuperação e Falência','Regula a recuperação judicial, a extrajudicial e a falência do empresário e da sociedade empresária.','https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2005/lei/l11101.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2005-02-09;11101');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2009-08-07;12016','LEI','12.016','2009-08-07','Mandado de Segurança','Disciplina o mandado de segurança individual e coletivo e dá outras providências.','https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2009/lei/l12016.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2009-08-07;12016');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1985-07-24;7347','LEI','7.347','1985-07-24','Ação Civil Pública','Disciplina a ação civil pública de responsabilidade por danos ao meio ambiente, ao consumidor e a outros bens e direitos difusos.',NULL,'CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1985-07-24;7347');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1996-09-23;9307','LEI','9.307','1996-09-23','Lei de Arbitragem','Dispõe sobre a arbitragem.','https://www.planalto.gov.br/ccivil_03/leis/l9307.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1996-09-23;9307');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2015-06-26;13140','LEI','13.140','2015-06-26','Lei de Mediação','Dispõe sobre a mediação entre particulares como meio de solução de controvérsias e sobre a autocomposição de conflitos no âmbito da administração pública.','https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13140.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2015-06-26;13140');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1991-07-24;8213','LEI','8.213','1991-07-24','Benefícios da Previdência Social','Dispõe sobre os Planos de Benefícios da Previdência Social e dá outras providências.',NULL,'CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1991-07-24;8213');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1990-12-11;8112','LEI','8.112','1990-12-11','Regime dos Servidores Federais','Dispõe sobre o regime jurídico dos servidores públicos civis da União, das autarquias e das fundações públicas federais.',NULL,'CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1990-12-11;8112');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1949-04-06;662','LEI','662','1949-04-06','Feriados nacionais','Declara os feriados nacionais (redação atual dada pelas Leis 10.607/2002 e 14.759/2023).','https://www.planalto.gov.br/ccivil_03/leis/l0662.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1949-04-06;662');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1980-06-30;6802','LEI','6.802','1980-06-30','Feriado de 12 de outubro','Declara feriado nacional o dia 12 de outubro, consagrado a Nossa Senhora Aparecida.','https://www.planalto.gov.br/ccivil_03/leis/l6802.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1980-06-30;6802');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1995-09-12;9093','LEI','9.093','1995-09-12','Feriados civis e religiosos','Dispõe sobre feriados.','https://www.planalto.gov.br/ccivil_03/leis/l9093.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1995-09-12;9093');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2002-12-19;10607','LEI','10.607','2002-12-19','Feriados nacionais (alteração)','Dá nova redação ao art. 1º da Lei 662/1949, incluindo 21 de abril e 2 de novembro entre os feriados nacionais.','https://www.planalto.gov.br/ccivil_03/leis/2002/l10607.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2002-12-19;10607');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:2023-12-21;14759','LEI','14.759','2023-12-21','Feriado de 20 de novembro','Declara feriado nacional o Dia Nacional de Zumbi e da Consciência Negra (20 de novembro).','https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2023/lei/l14759.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:2023-12-21;14759');

INSERT INTO normas (escritorio_id,urn,tipo,numero,data_norma,apelido,resumo,url_texto,fonte)
SELECT NULL,'urn:lex:br:federal:lei:1966-05-30;5010','LEI','5.010','1966-05-30','Lei da Justiça Federal','Organiza a Justiça Federal de primeira instância; o art. 62 lista os feriados da Justiça Federal.','https://www.planalto.gov.br/ccivil_03/leis/l5010.htm','CURADORIA' FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM normas WHERE escopo_id=0 AND urn='urn:lex:br:federal:lei:1966-05-30;5010');

-- 8. VERIFICAÇÕES. Nenhuma leitura de hashes ou segredos.
SELECT DATABASE() AS banco, VERSION() AS versao_mysql;
SELECT COUNT(*) AS tabelas_encontradas, 26 AS tabelas_esperadas
  FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_TYPE='BASE TABLE'
   AND TABLE_NAME IN ('planos','escritorios','assinaturas','usuarios','clientes','processos','prazos','tarefas','agenda','lancamentos','documentos','auditoria','convites_clientes','verificacoes_email','historico_prazos','convites_cadastro','solicitacoes_acesso','recuperacoes_senha','conferencias_prazos','cobrancas_assinaturas','pagamentos_assinaturas','normas','processos_normas','dias_sem_expediente','notificacoes_enviadas','mfa_codigos_recuperacao');
SELECT TRIGGER_NAME,EVENT_MANIPULATION,ACTION_TIMING
  FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND EVENT_OBJECT_TABLE='auditoria';
SELECT COUNT(*) AS registros_auditoria FROM auditoria;
SELECT id,nome,max_usuarios,armazenamento_mb,preco_mensal,ativo,max_processos_ativos FROM planos ORDER BY id;
SELECT COUNT(*) AS usuarios_sem_email_confirmado FROM usuarios WHERE email_verificado_em IS NULL;
SELECT COUNT(*) AS normas_no_catalogo_geral FROM normas WHERE escritorio_id IS NULL;
SELECT 'Estrutura revisada concluida; confira as verificacoes e execute o diagnostico do backend.' AS resultado;

-- Uso: arquivo independente para Workbench/cliente mysql. Não registra
-- checksums das migrações históricas e não altera esquema_migracoes.
-- O runner atual não inclui este nome na lista de arquivos permitidos.
-- Consulte npm run diagnosticar antes de reiniciar a aplicação.
-- Referências MySQL consultadas na revisão:
-- https://dev.mysql.com/doc/refman/8.0/en/create-trigger.html
-- https://dev.mysql.com/doc/refman/8.0/en/truncate-table.html
-- https://dev.mysql.com/doc/refman/8.0/en/implicit-commit.html
