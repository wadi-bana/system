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
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO users (username, password, role) VALUES 
('خالد', '056054', 'مدير عام'),
('وليد السيد', '708090', 'مدير عام'),
('يوسف', '405060', 'مدير عام'),
('محمود', '102030', 'مدير عام')
ON DUPLICATE KEY UPDATE role = VALUES(role);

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

-- ==========================================================
-- الجداول التكميلية المدمجة (الفروع، الباصات، السائقون، الموظفون، الرحلات، تأشيرات العبور، السندات)
-- ==========================================================

-- 7. جدول الفروع
CREATE TABLE IF NOT EXISTS branches (
    branch_key VARCHAR(50) PRIMARY KEY,
    branch_name VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO branches (branch_key, branch_name) VALUES
('main', 'الفرع الرئيسي'),
('ajman', 'فرع عجمان'),
('bani_yas', 'فرع بني ياس'),
('aden', 'فرع عدن'),
('amman', 'فرع عمان')
ON DUPLICATE KEY UPDATE branch_name = VALUES(branch_name);

-- 8. جدول الموظفين والسائقين
CREATE TABLE IF NOT EXISTS employees (
    id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    role VARCHAR(100) NOT NULL,
    branch VARCHAR(100) NOT NULL,
    phone VARCHAR(30) NULL,
    salary DECIMAL(10,2) DEFAULT 0.00,
    audit_logs LONGTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. جدول الباصات والأسطول
CREATE TABLE IF NOT EXISTS buses (
    id VARCHAR(50) PRIMARY KEY,
    plate_no VARCHAR(50) NOT NULL UNIQUE,
    color VARCHAR(50) NULL,
    driver_id VARCHAR(50) NULL,
    driver_name VARCHAR(150) NULL,
    branch VARCHAR(100) NOT NULL,
    audit_logs LONGTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. جدول الرحلات
CREATE TABLE IF NOT EXISTS trips (
    id VARCHAR(50) PRIMARY KEY,
    trip_date DATE NOT NULL,
    route_from VARCHAR(100) NOT NULL,
    route_to VARCHAR(100) NOT NULL,
    bus_id VARCHAR(50) NULL,
    driver_id VARCHAR(50) NULL,
    branch VARCHAR(100) NOT NULL,
    status VARCHAR(50) DEFAULT 'مجدولة',
    notes TEXT NULL,
    audit_logs LONGTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. جدول تأشيرات العبور
CREATE TABLE IF NOT EXISTS transit_visas (
    id VARCHAR(50) PRIMARY KEY,
    visa_no VARCHAR(50) NOT NULL,
    passenger_name VARCHAR(150) NOT NULL,
    passport_no VARCHAR(50) NOT NULL,
    phone VARCHAR(30) NULL,
    trip_date DATE NULL,
    amount DECIMAL(10,2) DEFAULT 0.00,
    payment_status VARCHAR(50) NOT NULL,
    branch VARCHAR(100) NOT NULL,
    audit_logs LONGTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. جدول السندات المالية (قبض / صرف)
CREATE TABLE IF NOT EXISTS vouchers (
    id VARCHAR(50) PRIMARY KEY,
    voucher_type VARCHAR(50) NOT NULL,
    voucher_date DATE NOT NULL,
    party_name VARCHAR(150) NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    description TEXT NULL,
    branch VARCHAR(100) NOT NULL,
    audit_logs LONGTEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
