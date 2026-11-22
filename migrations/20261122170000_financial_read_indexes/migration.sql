CREATE INDEX IF NOT EXISTS `idx_pedidos_cliente_estado`
	ON `pedidos` (`cliente_id`, `estado`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_historial_pedidos_estado_created_pedido_id`
	ON `historial_pedidos` (`estado_nuevo`, `created_at`, `pedido_id`, `id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_pagos_created_at`
	ON `pagos` (`created_at`);
