CREATE TABLE `new_prices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`config_key` text NOT NULL,
	`label` text NOT NULL,
	`seller` text NOT NULL,
	`price` real NOT NULL,
	`url` text,
	`checked_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `new_prices_config_seller_idx` ON `new_prices` (`config_key`,`seller`);