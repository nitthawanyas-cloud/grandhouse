CREATE TABLE `gh_branch_transfers` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_branch_transfers_parent` ON `gh_branch_transfers` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_branch_transfers_branch_date` ON `gh_branch_transfers` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_branches` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_branches_parent` ON `gh_branches` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_branches_branch_date` ON `gh_branches` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_leftover_items` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_leftover_items_parent` ON `gh_leftover_items` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_leftover_items_branch_date` ON `gh_leftover_items` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_leftover_reports` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_leftover_reports_parent` ON `gh_leftover_reports` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_leftover_reports_branch_date` ON `gh_leftover_reports` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_office_returns` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_office_returns_parent` ON `gh_office_returns` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_office_returns_branch_date` ON `gh_office_returns` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_order_items` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_order_items_parent` ON `gh_order_items` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_order_items_branch_date` ON `gh_order_items` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_order_logs` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_order_logs_parent` ON `gh_order_logs` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_order_logs_branch_date` ON `gh_order_logs` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_orders` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_orders_parent` ON `gh_orders` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_orders_branch_date` ON `gh_orders` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_products` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_products_parent` ON `gh_products` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_products_branch_date` ON `gh_products` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_shipment_items` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_shipment_items_parent` ON `gh_shipment_items` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_shipment_items_branch_date` ON `gh_shipment_items` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_shipments` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_shipments_parent` ON `gh_shipments` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_shipments_branch_date` ON `gh_shipments` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_special_requests` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_special_requests_parent` ON `gh_special_requests` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_special_requests_branch_date` ON `gh_special_requests` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_state_fields` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_state_fields_parent` ON `gh_state_fields` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_state_fields_branch_date` ON `gh_state_fields` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_stock_items` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_stock_items_parent` ON `gh_stock_items` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_stock_items_branch_date` ON `gh_stock_items` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_stock_links` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_stock_links_parent` ON `gh_stock_links` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_stock_links_branch_date` ON `gh_stock_links` (`epoch`,`branch_id`,`business_date`);--> statement-breakpoint
CREATE TABLE `gh_stock_movements` (
	`epoch` text NOT NULL,
	`record_key` text NOT NULL,
	`parent_key` text NOT NULL,
	`position` integer NOT NULL,
	`record_id` text,
	`branch_id` text,
	`business_date` text,
	`product_id` text,
	`stock_id` text,
	`status` text,
	`name` text,
	`qty` real,
	`unit_cost` real,
	`unit` text,
	`body` text NOT NULL,
	`layout` text,
	PRIMARY KEY(`epoch`, `record_key`)
);
--> statement-breakpoint
CREATE INDEX `gh_stock_movements_parent` ON `gh_stock_movements` (`epoch`,`parent_key`,`position`);--> statement-breakpoint
CREATE INDEX `gh_stock_movements_branch_date` ON `gh_stock_movements` (`epoch`,`branch_id`,`business_date`);