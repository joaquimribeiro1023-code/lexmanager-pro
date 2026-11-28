-- ============================================================
-- LEXMANAGER | VERIFICAÇÃO EM DUAS ETAPAS POR E-MAIL
-- Data: 17/11/2026 | MySQL 8.0+
--
-- Acrescenta usuarios.mfa_email (0 = desligada, 1 = código por e-mail
-- a cada login). Não apaga nem altera dados existentes: todas as contas
-- começam com a verificação por e-mail desligada.
--
-- ANTES DE EXECUTAR: faça backup do banco. Pode ser executado de novo
-- sem efeito (confere a coluna antes de criar).
--
-- Como executar (escolha um):
--   npm run migrar -- --arquivo migracao_mfa_email_2026_11_17.sql
--   ou abra este arquivo no MySQL Workbench e execute inteiro.
-- Para outro banco, altere somente a instrução USE abaixo.
-- ============================================================
USE lexmanager_express;

SET @lm_mfa_email_ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE usuarios ADD COLUMN mfa_email TINYINT(1) NOT NULL DEFAULT 0 AFTER mfa_ultimo_contador',
    'SELECT ''coluna mfa_email ja existe'' AS resultado')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'mfa_email'
);
PREPARE lm_mfa_email_stmt FROM @lm_mfa_email_ddl;
EXECUTE lm_mfa_email_stmt;
DEALLOCATE PREPARE lm_mfa_email_stmt;
SET @lm_mfa_email_ddl = NULL;

SELECT COUNT(*) AS coluna_mfa_email_presente
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'mfa_email';
