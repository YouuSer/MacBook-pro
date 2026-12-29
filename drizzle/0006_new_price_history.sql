CREATE TABLE `new_price_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`config_key` text NOT NULL,
	`seller` text NOT NULL,
	`price` real NOT NULL,
	`first_seen_at` text NOT NULL,
	`last_seen_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `new_price_history_config_seller_idx` ON `new_price_history` (`config_key`,`seller`,`last_seen_at`);