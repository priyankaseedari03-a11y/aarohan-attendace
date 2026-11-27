CREATE DATABASE IF NOT EXISTS aarohan_attendance
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE aarohan_attendance;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(160) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  display_name VARCHAR(160) NOT NULL,
  role ENUM('Admin', 'Trainer') NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB;

ALTER TABLE users
  MODIFY username VARCHAR(160) NOT NULL,
  MODIFY display_name VARCHAR(160) NOT NULL;

CREATE TABLE IF NOT EXISTS students (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id VARCHAR(64) NOT NULL,
  roll_number VARCHAR(64) NULL,
  student_name VARCHAR(160) NOT NULL,
  class_name VARCHAR(120) NOT NULL,
  program VARCHAR(120) NOT NULL,
  registration_date DATE NOT NULL,
  status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_student_id (student_id),
  UNIQUE KEY uq_students_roll_number (roll_number),
  KEY idx_students_status_name (status, student_name)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS face_enrollments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  descriptor_ciphertext MEDIUMTEXT NOT NULL,
  descriptor_iv VARCHAR(24) NOT NULL,
  descriptor_auth_tag VARCHAR(24) NOT NULL,
  key_version SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  consent_recorded BOOLEAN NOT NULL,
  consented_by_name VARCHAR(160) NOT NULL,
  enrolled_by BIGINT UNSIGNED NOT NULL,
  enrolled_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_face_enrollments_student (student_id),
  CONSTRAINT fk_face_enrollments_student FOREIGN KEY (student_id)
    REFERENCES students (id) ON DELETE RESTRICT,
  CONSTRAINT fk_face_enrollments_user FOREIGN KEY (enrolled_by)
    REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS attendance (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  attendance_date DATE NOT NULL,
  status ENUM('Present', 'Absent', 'Late') NOT NULL,
  marked_at DATETIME NOT NULL,
  source ENUM('face', 'manual') NOT NULL DEFAULT 'manual',
  marked_by BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_student_day (student_id, attendance_date),
  KEY idx_attendance_date_status (attendance_date, status),
  KEY idx_attendance_source_date (source, attendance_date),
  CONSTRAINT fk_attendance_student FOREIGN KEY (student_id)
    REFERENCES students (id) ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_user FOREIGN KEY (marked_by)
    REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS activity_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  activity_type VARCHAR(80) NOT NULL,
  description VARCHAR(500) NOT NULL,
  performed_by BIGINT UNSIGNED NULL,
  occurred_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  legacy_key CHAR(64) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_activity_legacy_key (legacy_key),
  KEY idx_activity_occurred_at (occurred_at),
  KEY idx_activity_type (activity_type),
  CONSTRAINT fk_activity_user FOREIGN KEY (performed_by)
    REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;
