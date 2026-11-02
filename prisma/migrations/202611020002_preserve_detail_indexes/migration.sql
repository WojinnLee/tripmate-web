-- MySQL may discard implicit FK indexes when an equivalent UNIQUE index is added.
-- Preserve explicitly named V1 indexes on both live databases and restored dumps.
-- Only CREATE INDEX is executed when the index is absent; no existing index/FK is dropped.
SET @tripmate_index_sql = IF(EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'attraction_details' AND index_name = 'fk_attraction_details_1'), 'SELECT 1', 'CREATE INDEX `fk_attraction_details_1` ON `attraction_details` (`place_id`, `kind`)');
PREPARE tripmate_index_statement FROM @tripmate_index_sql;
EXECUTE tripmate_index_statement;
DEALLOCATE PREPARE tripmate_index_statement;

SET @tripmate_index_sql = IF(EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'hotel_details' AND index_name = 'fk_hotel_details_1'), 'SELECT 1', 'CREATE INDEX `fk_hotel_details_1` ON `hotel_details` (`place_id`, `kind`)');
PREPARE tripmate_index_statement FROM @tripmate_index_sql;
EXECUTE tripmate_index_statement;
DEALLOCATE PREPARE tripmate_index_statement;

SET @tripmate_index_sql = IF(EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'restaurant_details' AND index_name = 'fk_restaurant_details_1'), 'SELECT 1', 'CREATE INDEX `fk_restaurant_details_1` ON `restaurant_details` (`place_id`, `kind`)');
PREPARE tripmate_index_statement FROM @tripmate_index_sql;
EXECUTE tripmate_index_statement;
DEALLOCATE PREPARE tripmate_index_statement;

