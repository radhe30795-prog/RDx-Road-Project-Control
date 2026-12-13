-- Billed Cumulative Approved record per project
-- Admin entered department approved billed gross cumulative
-- Shown beside ERP cumulative so pending deduction is visible
-- Additive and idempotent and touches no existing data
-- No amount is seeded here and the user enters it himself
-- Comments in this file intentionally contain no semicolons
CREATE TABLE IF NOT EXISTS `emb_billed_cumulative` (
  `id` int AUTO_INCREMENT NOT NULL,
  `projectId` int NOT NULL,
  `label` varchar(255) NOT NULL DEFAULT 'Billed Cumulative (Approved)',
  `grossAmount` decimal(16,2) NOT NULL,
  `asOnDate` varchar(20),
  `sourceRef` varchar(255),
  `enteredBy` varchar(255),
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_emb_billed_cumulative_project` (`projectId`)
);
--> statement-breakpoint
-- RA bill record amounts entered by Admin from the department Bill Form
-- belowAmount holds the below abstract amount and roadId becomes
-- nullable so a cumulative RA bill can cover all roads of the project
ALTER TABLE `billing` ADD COLUMN IF NOT EXISTS `belowAmount` decimal(16,2) DEFAULT '0.00';
ALTER TABLE `billing` MODIFY `roadId` int NULL;
