-- ============================================================
-- LEXMANAGER | AVISOS DENTRO DO SISTEMA
-- Data: 21/12/2026 | MySQL 8.0+
--
-- Cria:
--   avisos : mensagens das automações para cada pessoa da equipe (botão
--            "Avisos" no topo da tela), com marcação de lido.
-- Não apaga nem altera dados existentes.
--
-- ANTES DE EXECUTAR: faça backup do banco. Pode ser executado de novo sem
-- efeito (CREATE TABLE IF NOT EXISTS).
--
-- Como executar (escolha um):
--   npm run migrar -- --arquivo migracao_avisos_2026_12_21.sql
--   ou abra este arquivo no MySQL Workbench e execute inteiro.
-- Para outro banco, altere somente a instrução USE abaixo.
-- ============================================================
USE lexmanager_express;

CREATE TABLE IF NOT EXISTS avisos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  escritorio_id INT NOT NULL,
  usuario_id INT NOT NULL,
  titulo VARCHAR(190) NOT NULL,
  texto VARCHAR(1000) NULL,
  link VARCHAR(255) NULL,
  lido_em DATETIME NULL,
  criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_avisos_usuario (usuario_id, lido_em, id),
  KEY idx_avisos_escritorio (escritorio_id, criado_em),
  CONSTRAINT fk_aviso_escritorio FOREIGN KEY (escritorio_id) REFERENCES escritorios(id) ON DELETE CASCADE,
  CONSTRAINT fk_aviso_usuario FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
