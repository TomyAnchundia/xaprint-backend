CREATE INDEX IF NOT EXISTS `idx_pedidos_estado_created_priority_id`
	ON `pedidos` (`estado`, `created_at`, `prioridad`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_pedidos_updated_at_estado`
	ON `pedidos` (`updated_at`, `estado`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_pedidos_estado_pago_estado_created`
	ON `pedidos` (`estado_pago`, `estado`, `created_at`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_historial_pedidos_pedido_created`
	ON `historial_pedidos` (`pedido_id`, `created_at`);
