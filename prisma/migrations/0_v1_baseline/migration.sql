-- Exact MySQL V1 baseline, including CHECKs and composite foreign keys.

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `amenities` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(191) COLLATE utf8mb4_bin NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_amenities_1` (`code`),
  UNIQUE KEY `uq_amenities_2` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attraction_categories` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(50) COLLATE utf8mb4_bin NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_attraction_categories_1` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `attraction_details` (
  `place_id` int NOT NULL,
  `kind` varchar(20) COLLATE utf8mb4_bin NOT NULL,
  `category_id` int NOT NULL,
  `original_category` varchar(100) COLLATE utf8mb4_bin DEFAULT NULL,
  `ticket_price` decimal(14,2) DEFAULT NULL,
  `currency` char(3) COLLATE utf8mb4_bin DEFAULT NULL,
  `price_is_demo` tinyint(1) NOT NULL,
  `wikidata_id` varchar(30) COLLATE utf8mb4_bin DEFAULT NULL,
  PRIMARY KEY (`place_id`),
  KEY `fk_attraction_details_1` (`place_id`,`kind`),
  KEY `fk_attraction_details_2` (`category_id`),
  CONSTRAINT `fk_attraction_details_1` FOREIGN KEY (`place_id`, `kind`) REFERENCES `places` (`id`, `kind`),
  CONSTRAINT `fk_attraction_details_2` FOREIGN KEY (`category_id`) REFERENCES `attraction_categories` (`id`),
  CONSTRAINT `ck_attraction_details_1` CHECK ((`kind` = _utf8mb4'ATTRACTION')),
  CONSTRAINT `ck_attraction_details_2` CHECK (((`ticket_price` is null) or ((`ticket_price` >= 0) and (`currency` is not null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `data_quality_issues` (
  `id` int NOT NULL AUTO_INCREMENT,
  `place_id` int NOT NULL,
  `field_path` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `code` varchar(80) COLLATE utf8mb4_bin NOT NULL,
  `severity` varchar(10) COLLATE utf8mb4_bin NOT NULL,
  `message` text COLLATE utf8mb4_bin NOT NULL,
  `raw_value` json DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_data_quality_issues_1` (`code`),
  KEY `ix_data_quality_issues_2` (`place_id`,`severity`),
  CONSTRAINT `fk_data_quality_issues_1` FOREIGN KEY (`place_id`) REFERENCES `places` (`id`),
  CONSTRAINT `ck_data_quality_issues_1` CHECK ((`severity` in (_utf8mb4'INFO',_utf8mb4'WARNING')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `data_sources` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(50) COLLATE utf8mb4_bin NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `base_url` text COLLATE utf8mb4_bin NOT NULL,
  `attribution` text COLLATE utf8mb4_bin,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_data_sources_1` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `destinations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `slug` varchar(191) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_destinations_1` (`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `hotel_details` (
  `place_id` int NOT NULL,
  `kind` varchar(20) COLLATE utf8mb4_bin NOT NULL,
  `star_rating` int DEFAULT NULL,
  `check_in_time` time DEFAULT NULL,
  `check_out_time` time DEFAULT NULL,
  `total_room_count` int DEFAULT NULL,
  `floor_count` int DEFAULT NULL,
  PRIMARY KEY (`place_id`),
  KEY `fk_hotel_details_1` (`place_id`,`kind`),
  CONSTRAINT `fk_hotel_details_1` FOREIGN KEY (`place_id`, `kind`) REFERENCES `places` (`id`, `kind`),
  CONSTRAINT `ck_hotel_details_1` CHECK ((`kind` = _utf8mb4'HOTEL')),
  CONSTRAINT `ck_hotel_details_2` CHECK (((`star_rating` is null) or (`star_rating` between 0 and 5))),
  CONSTRAINT `ck_hotel_details_3` CHECK (((`total_room_count` is null) or (`total_room_count` > 0))),
  CONSTRAINT `ck_hotel_details_4` CHECK (((`floor_count` is null) or (`floor_count` > 0)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `place_amenities` (
  `place_id` int NOT NULL,
  `amenity_id` int NOT NULL,
  PRIMARY KEY (`place_id`,`amenity_id`),
  KEY `fk_place_amenities_2` (`amenity_id`),
  CONSTRAINT `fk_place_amenities_1` FOREIGN KEY (`place_id`) REFERENCES `places` (`id`),
  CONSTRAINT `fk_place_amenities_2` FOREIGN KEY (`amenity_id`) REFERENCES `amenities` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `place_contacts` (
  `id` int NOT NULL AUTO_INCREMENT,
  `place_id` int NOT NULL,
  `contact_type` varchar(10) COLLATE utf8mb4_bin NOT NULL,
  `value` varchar(254) COLLATE utf8mb4_bin NOT NULL,
  `display_value` varchar(254) COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_place_contacts_1` (`place_id`,`contact_type`,`value`),
  CONSTRAINT `fk_place_contacts_1` FOREIGN KEY (`place_id`) REFERENCES `places` (`id`),
  CONSTRAINT `ck_place_contacts_1` CHECK ((`contact_type` in (_utf8mb4'PHONE',_utf8mb4'EMAIL')))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `place_images` (
  `id` int NOT NULL AUTO_INCREMENT,
  `place_id` int NOT NULL,
  `url` text COLLATE utf8mb4_bin NOT NULL,
  `url_hash` char(64) COLLATE utf8mb4_bin NOT NULL,
  `storage_type` varchar(10) COLLATE utf8mb4_bin NOT NULL,
  `is_default` tinyint(1) NOT NULL,
  `sort_order` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_place_images_1` (`place_id`,`url_hash`),
  UNIQUE KEY `uq_place_images_2` (`place_id`,`sort_order`),
  CONSTRAINT `fk_place_images_1` FOREIGN KEY (`place_id`) REFERENCES `places` (`id`),
  CONSTRAINT `ck_place_images_1` CHECK ((`storage_type` in (_utf8mb4'REMOTE',_utf8mb4'LOCAL'))),
  CONSTRAINT `ck_place_images_2` CHECK ((`sort_order` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `places` (
  `id` int NOT NULL AUTO_INCREMENT,
  `source_id` int NOT NULL,
  `external_id` varchar(128) COLLATE utf8mb4_bin NOT NULL,
  `kind` varchar(20) COLLATE utf8mb4_bin NOT NULL,
  `destination_id` int DEFAULT NULL,
  `destination_origin` varchar(30) COLLATE utf8mb4_bin NOT NULL,
  `name` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `slug` varchar(191) COLLATE utf8mb4_bin NOT NULL,
  `description` text COLLATE utf8mb4_bin,
  `description_origin` varchar(20) COLLATE utf8mb4_bin NOT NULL,
  `description_is_generated` tinyint(1) NOT NULL,
  `address_full` text COLLATE utf8mb4_bin,
  `address_is_fallback` tinyint(1) NOT NULL,
  `city_raw` varchar(255) COLLATE utf8mb4_bin DEFAULT NULL,
  `province_raw` varchar(255) COLLATE utf8mb4_bin DEFAULT NULL,
  `district_raw` varchar(255) COLLATE utf8mb4_bin DEFAULT NULL,
  `latitude` decimal(10,7) DEFAULT NULL,
  `longitude` decimal(10,7) DEFAULT NULL,
  `website` text COLLATE utf8mb4_bin,
  `opening_hours` text COLLATE utf8mb4_bin,
  `opening_hours_format` varchar(20) COLLATE utf8mb4_bin DEFAULT NULL,
  `opening_hours_origin` varchar(20) COLLATE utf8mb4_bin NOT NULL,
  `opening_hours_is_demo` tinyint(1) NOT NULL,
  `source_rating` decimal(5,2) DEFAULT NULL,
  `source_rating_scale` decimal(5,2) DEFAULT NULL,
  `source_review_count` int DEFAULT NULL,
  `source_url` text COLLATE utf8mb4_bin NOT NULL,
  `crawled_at` datetime(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_places_1` (`slug`),
  UNIQUE KEY `uq_places_2` (`source_id`,`kind`,`external_id`),
  UNIQUE KEY `uq_places_3` (`id`,`kind`),
  KEY `ix_places_1` (`kind`,`destination_id`),
  KEY `ix_places_2` (`name`),
  KEY `fk_places_2` (`destination_id`),
  CONSTRAINT `fk_places_1` FOREIGN KEY (`source_id`) REFERENCES `data_sources` (`id`),
  CONSTRAINT `fk_places_2` FOREIGN KEY (`destination_id`) REFERENCES `destinations` (`id`),
  CONSTRAINT `ck_places_1` CHECK ((`kind` in (_utf8mb4'HOTEL',_utf8mb4'RESTAURANT',_utf8mb4'ATTRACTION'))),
  CONSTRAINT `ck_places_2` CHECK ((`destination_origin` in (_utf8mb4'SOURCE_FIELD',_utf8mb4'ADDRESS_EXTRACTED',_utf8mb4'MISSING'))),
  CONSTRAINT `ck_places_3` CHECK ((`description_origin` in (_utf8mb4'SOURCE',_utf8mb4'GENERATED',_utf8mb4'RECOVERED',_utf8mb4'MISSING'))),
  CONSTRAINT `ck_places_4` CHECK ((`opening_hours_origin` in (_utf8mb4'SOURCE',_utf8mb4'DEMO',_utf8mb4'RECOVERED',_utf8mb4'MISSING'))),
  CONSTRAINT `ck_places_5` CHECK ((((`latitude` is null) and (`longitude` is null)) or ((`latitude` is not null) and (`longitude` is not null) and (`latitude` between -(90) and 90) and (`longitude` between -(180) and 180)))),
  CONSTRAINT `ck_places_6` CHECK (((`source_review_count` is null) or (`source_review_count` >= 0))),
  CONSTRAINT `ck_places_7` CHECK (((`source_rating` is null) or (`source_rating` >= 0))),
  CONSTRAINT `ck_places_8` CHECK (((`source_rating_scale` is null) or ((`source_rating_scale` > 0) and ((`source_rating` is null) or (`source_rating` <= `source_rating_scale`)))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `restaurant_details` (
  `place_id` int NOT NULL,
  `kind` varchar(20) COLLATE utf8mb4_bin NOT NULL,
  `cuisine_text` varchar(255) COLLATE utf8mb4_bin DEFAULT NULL,
  `average_cost_per_person` decimal(14,2) DEFAULT NULL,
  `currency` char(3) COLLATE utf8mb4_bin DEFAULT NULL,
  PRIMARY KEY (`place_id`),
  KEY `fk_restaurant_details_1` (`place_id`,`kind`),
  CONSTRAINT `fk_restaurant_details_1` FOREIGN KEY (`place_id`, `kind`) REFERENCES `places` (`id`, `kind`),
  CONSTRAINT `ck_restaurant_details_1` CHECK ((`kind` = _utf8mb4'RESTAURANT')),
  CONSTRAINT `ck_restaurant_details_2` CHECK (((`average_cost_per_person` is null) or ((`average_cost_per_person` >= 0) and (`currency` is not null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `room_images` (
  `id` int NOT NULL AUTO_INCREMENT,
  `room_type_id` int NOT NULL,
  `url` text COLLATE utf8mb4_bin NOT NULL,
  `url_hash` char(64) COLLATE utf8mb4_bin NOT NULL,
  `storage_type` varchar(10) COLLATE utf8mb4_bin NOT NULL,
  `is_default` tinyint(1) NOT NULL,
  `sort_order` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_room_images_1` (`room_type_id`,`url_hash`),
  UNIQUE KEY `uq_room_images_2` (`room_type_id`,`sort_order`),
  CONSTRAINT `fk_room_images_1` FOREIGN KEY (`room_type_id`) REFERENCES `room_types` (`id`),
  CONSTRAINT `ck_room_images_1` CHECK ((`storage_type` in (_utf8mb4'REMOTE',_utf8mb4'LOCAL'))),
  CONSTRAINT `ck_room_images_2` CHECK ((`sort_order` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `room_types` (
  `id` int NOT NULL AUTO_INCREMENT,
  `hotel_id` int NOT NULL,
  `external_id` varchar(128) COLLATE utf8mb4_bin DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_bin NOT NULL,
  `slug` varchar(191) COLLATE utf8mb4_bin NOT NULL,
  `area_m2` decimal(10,2) DEFAULT NULL,
  `max_adults` int DEFAULT NULL,
  `max_children` int DEFAULT NULL,
  `bed_type` varchar(255) COLLATE utf8mb4_bin DEFAULT NULL,
  `view` varchar(255) COLLATE utf8mb4_bin DEFAULT NULL,
  `reference_price` decimal(14,2) DEFAULT NULL,
  `currency` char(3) COLLATE utf8mb4_bin DEFAULT NULL,
  `price_is_demo` tinyint(1) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_room_types_1` (`slug`),
  UNIQUE KEY `uq_room_types_2` (`hotel_id`,`name`),
  CONSTRAINT `fk_room_types_1` FOREIGN KEY (`hotel_id`) REFERENCES `hotel_details` (`place_id`),
  CONSTRAINT `ck_room_types_1` CHECK (((`area_m2` is null) or (`area_m2` > 0))),
  CONSTRAINT `ck_room_types_2` CHECK (((`max_adults` is null) or (`max_adults` > 0))),
  CONSTRAINT `ck_room_types_3` CHECK (((`max_children` is null) or (`max_children` >= 0))),
  CONSTRAINT `ck_room_types_4` CHECK (((`reference_price` is null) or ((`reference_price` >= 0) and (`currency` is not null))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
/*!40101 SET character_set_client = @saved_cs_client */;
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

