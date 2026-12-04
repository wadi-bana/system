-- ==========================================================
-- نظام شركة وادي بناء للنقل البري VIP الشامل
-- Unified Database Schema (MySQL / MariaDB)
-- ==========================================================

CREATE DATABASE IF NOT EXISTS wadi_bina_db
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE wadi_bina_db;

-- 1. جدول المستخدمين والصلاحيات
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'موظف',
    branch VARCHAR(100) NOT NULL DEFAULT 'كل الافرع',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- أضف العمود إلى قواعد البيانات التي شُغّلت عليها نسخة أقدم من المخطط.
SET @add_users_branch = IF(
    (SELECT COUNT(*)
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'users'
       AND COLUMN_NAME = 'branch') = 0,
    'ALTER TABLE users ADD COLUMN branch VARCHAR(100) NOT NULL DEFAULT ''كل الافرع'' AFTER role',
    'SELECT 1'
);
PREPARE add_users_branch_stmt FROM @add_users_branch;
EXECUTE add_users_branch_stmt;
DEALLOCATE PREPARE add_users_branch_stmt;

INSERT INTO users (username, password, role, branch) VALUES
('خالد', '056054', 'مدير عام', 'كل الافرع'),
('وليد السيد', '708090', 'مدير عام', 'كل الافرع'),
('يوسف', '405060', 'مدير عام', 'فرع اليمن'),
('محمود', '102030', 'مدير عام', 'فرع عجمان')
ON DUPLICATE KEY UPDATE
    password = VALUES(password),
    role = VALUES(role),
    branch = VALUES(branch);

-- 2. جدول حجز تذاكر الركاب الموحد
CREATE TABLE IF NOT EXISTS bus_bookings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_code VARCHAR(50) NOT NULL UNIQUE,
    created_by VARCHAR(100) NOT NULL,
    passenger_name VARCHAR(150) NOT NULL,
    passenger_count INT NOT NULL DEFAULT 1,
    phone VARCHAR(30) NOT NULL,
    passport_no VARCHAR(50) NOT NULL,
    boarding_from VARCHAR(50) NOT NULL,
    dropoff_to VARCHAR(50) NOT NULL,
    trip_date DATE NOT NULL,
    reporting_time VARCHAR(100) DEFAULT '07:00 صباحاً',
    price_display VARCHAR(50) NULL COMMENT 'السعر النصي للعرض إذا لزم',
    price_value DECIMAL(10,2) NOT NULL,
    payment_method VARCHAR(50) NOT NULL,
    audit_logs LONGTEXT NULL COMMENT 'سجل التعديلات بصيغة JSON',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. جدول فواتير الشحن والأمتعة الموحد
CREATE TABLE IF NOT EXISTS cargo_invoices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    invoice_no VARCHAR(50) NOT NULL UNIQUE,
    created_by VARCHAR(100) NOT NULL,
    invoice_date DATE NOT NULL,
    trip_date DATE NOT NULL COMMENT 'تاريخ الرحلة / التحريك',
    pay_location VARCHAR(100) NOT NULL,
    paid_status VARCHAR(50) NOT NULL,
    sender_name VARCHAR(150) NOT NULL,
    sender_phone VARCHAR(30) NOT NULL,
    sender_origin VARCHAR(50) NULL,
    sender_address TEXT NULL,
    receiver_name VARCHAR(150) NOT NULL,
    receiver_phone VARCHAR(30) NOT NULL,
    destination VARCHAR(50) NULL,
    receiver_address TEXT NULL,
    items_json LONGTEXT NOT NULL COMMENT 'تفاصيل الأصناف والكميات بصيغة JSON',
    grand_total DECIMAL(10,2) NOT NULL,
    audit_logs LONGTEXT NULL COMMENT 'سجل التعديلات بصيغة JSON',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. جدول الأمانات والسامان
CREATE TABLE IF NOT EXISTS trusts_and_amanat (
    id INT AUTO_INCREMENT PRIMARY KEY,
    reference_no VARCHAR(50) NOT NULL,
    branch_location VARCHAR(50) NOT NULL,
    receiver_info VARCHAR(100) NOT NULL,
    content_description TEXT NOT NULL,
    amount DECIMAL(10,2) DEFAULT 0.00,
    payment_location VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. جدول الفواتير المالية العامة
CREATE TABLE IF NOT EXISTS financial_invoices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    invoice_number VARCHAR(50) NOT NULL UNIQUE,
    invoice_date DATE NOT NULL,
    client_name VARCHAR(150) NOT NULL,
    service_type VARCHAR(100) NOT NULL,
    amount_display VARCHAR(50) NULL,
    amount_val DECIMAL(10,2) NOT NULL,
    status VARCHAR(50) NOT NULL,
    notes TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. جدول المديونيات والمطالبات اليدوية
CREATE TABLE IF NOT EXISTS manual_debts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    debtor_name VARCHAR(150) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    claim_type VARCHAR(100) DEFAULT 'مديونية يدوية',
    doc_no VARCHAR(50) NOT NULL,
    amount_display VARCHAR(50) NULL,
    amount_value DECIMAL(10,2) NOT NULL,
    pay_location VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
