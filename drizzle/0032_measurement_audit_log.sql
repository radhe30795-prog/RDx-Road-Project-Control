-- OMMAS-level e-MB Phase 1: append-only audit trail for measurement entries.
-- Additive + idempotent: creates one new table, touches no existing data.
CREATE TABLE IF NOT EXISTS `measurement_audit_log` (
  `id` int AUTO_INCREMENT NOT NULL,
  `measurementEntryId` int NOT NULL,
  `mbNo` varchar(70),
  `actor` varchar(255) NOT NULL,
  `actorRole` varchar(64),
  `action` varchar(64) NOT NULL,
  `oldStatus` varchar(32),
  `newStatus` varchar(32),
  `oldQuantity` decimal(14,3),
  `newQuantity` decimal(14,3),
  `oldRate` decimal(14,2),
  `newRate` decimal(14,2),
  `remarks` text,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_measurement_audit_entry` (`measurementEntryId`)
);
