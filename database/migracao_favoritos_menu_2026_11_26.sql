-- ============================================================
-- LEXMANAGER | FAVORITOS DO MENU
-- Data: 26/11/2026 | MySQL 8.0+
--
-- Acrescenta usuarios.favoritos_menu: lista (JSON) das telas que cada
-- pessoa favoritou no menu lateral, para acompanhar a conta em qualquer
-- computador ou celular. NULL = ainda não salvou nada.
-- Não apaga nem altera dados existentes.
--
-- ANTES DE EXECUTAR: faça backup do banco. Pode ser executado de novo
-- sem efeito (confere a coluna antes de criar).
--
-- Como executar (escolha um):
--   npm run migrar -- --arquivo migracao_favoritos_menu_2026_11_26.sql
--   ou abra este arquivo no MySQL Workbench e execute inteiro.
-- Para outro banco, altere somente a instrução USE abaixo.
-- ============================================================
USE lexmanager_express;

SET @lm_favoritos_ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE usuarios ADD COLUMN favoritos_menu VARCHAR(1000) NULL',
    'SELECT ''coluna favoritos_menu ja existe'' AS resultado')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'favoritos_menu'
);
PREPARE lm_favoritos_stmt FROM @lm_favoritos_ddl;
EXECUTE lm_favoritos_stmt;
DEALLOCATE PREPARE lm_favoritos_stmt;
SET @lm_favoritos_ddl = NULL;
