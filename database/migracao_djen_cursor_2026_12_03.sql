-- Persist pagination progress for DJEN lookups interrupted by the page limit.
-- Safe for existing data; apply through the normal migration runner after backup.
USE lexmanager_express;

ALTER TABLE djen_termos ADD COLUMN busca_de DATE NULL;
ALTER TABLE djen_termos ADD COLUMN busca_ate DATE NULL;
ALTER TABLE djen_termos ADD COLUMN pagina_pendente INT UNSIGNED NOT NULL DEFAULT 1;
