ALTER TABLE `pedidos` ADD `archivado` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `pedidos` ADD `archivado_at` integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_pedidos_archivado_estado_pago_updated`
	ON `pedidos` (`archivado`, `estado_pago`, `estado`, `updated_at`);
