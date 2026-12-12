-- Runs once, on the database container's first boot.
--
-- The integration tests truncate every table between runs, so they need a
-- database of their own rather than sharing the development one. Creating it
-- here means `docker compose up -d` is the only setup step.

CREATE DATABASE IF NOT EXISTS qayd_test
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

GRANT ALL PRIVILEGES ON qayd_test.* TO 'qayd'@'%';
FLUSH PRIVILEGES;
