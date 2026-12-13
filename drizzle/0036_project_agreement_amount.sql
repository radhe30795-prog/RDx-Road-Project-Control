-- Agreement amount per project for overall progress denominator
ALTER TABLE `projects` ADD COLUMN IF NOT EXISTS `agreementAmount` decimal(16,2);
UPDATE `projects` SET `agreementAmount` = 231562000 WHERE `projectId` = 'CG16-201' AND `agreementAmount` IS NULL;
