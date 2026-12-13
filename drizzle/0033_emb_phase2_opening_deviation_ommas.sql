-- OMMAS-level e-MB Phase 2: opening balance, deviation records,
-- OMMAS reconciliation fields. Additive + idempotent; touches no data.
CREATE TABLE IF NOT EXISTS `emb_opening_balances` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projectId` int NOT NULL,
  `roadId` int NOT NULL,
  `boqItemId` int NOT NULL,
  `openingQty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `asOnDate` varchar(20),
  `sourceRef` varchar(255),
  `remarks` text,
  `enteredBy` varchar(255),
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_emb_opening_item` (`projectId`, `roadId`, `boqItemId`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `emb_deviations` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projectId` int NOT NULL,
  `roadId` int NOT NULL,
  `boqItemId` int NOT NULL,
  `excessQtySnapshot` decimal(14,3),
  `sanctionedQty` decimal(14,3) NOT NULL DEFAULT '0.000',
  `reason` text,
  `sanctionRef` varchar(255),
  `sanctionDate` varchar(20),
  `status` enum('Proposed','Sanctioned','Rejected') NOT NULL DEFAULT 'Proposed',
  `remarks` text,
  `enteredBy` varchar(255),
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_emb_deviation_item` (`projectId`, `roadId`, `boqItemId`)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `emb_change_log` (
  `id` int AUTO_INCREMENT NOT NULL,
  `entityType` varchar(32) NOT NULL,
  `entityId` int,
  `projectId` int,
  `roadId` int,
  `boqItemId` int,
  `actor` varchar(255) NOT NULL,
  `actorRole` varchar(64),
  `action` varchar(64) NOT NULL,
  `oldQuantity` decimal(14,3),
  `newQuantity` decimal(14,3),
  `remarks` text,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_emb_change_entity` (`entityType`, `entityId`)
);
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasRef` varchar(100);
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasStatus` enum('Not Entered','Entered','Checked','Approved','Billed','Paid','Returned') NOT NULL DEFAULT 'Not Entered';
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasQty` decimal(14,3);
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasRemarks` text;
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasSourceRef` varchar(255);
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasPrintDate` varchar(20);
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasUpdatedAt` timestamp NULL;
--> statement-breakpoint
ALTER TABLE `measurement_entries` ADD COLUMN IF NOT EXISTS `ommasUpdatedBy` varchar(255);
