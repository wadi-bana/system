IF DB_ID(N'wadi_bina_db') IS NULL
BEGIN
    CREATE DATABASE wadi_bina_db;
END;
GO
USE wadi_bina_db;
GO

-- جدول المستخدمين
IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.users (
        id INT IDENTITY(1,1) PRIMARY KEY,
        username NVARCHAR(50) NOT NULL UNIQUE,
        password NVARCHAR(255) NOT NULL,
        role NVARCHAR(20) NOT NULL CONSTRAINT DF_users_role DEFAULT N'موظف'
    );
END;
GO

-- إدخال المستخدمين المعتمدين
IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE username = N'خالد')
    INSERT INTO dbo.users (username, password, role) VALUES (N'خالد', N'056054', N'مدير عام');
IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE username = N'وليد السيد')
    INSERT INTO dbo.users (username, password, role) VALUES (N'وليد السيد', N'708090', N'مدير عام');
IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE username = N'يوسف')
    INSERT INTO dbo.users (username, password, role) VALUES (N'يوسف', N'405060', N'مدير عام');
IF NOT EXISTS (SELECT 1 FROM dbo.users WHERE username = N'محمود')
    INSERT INTO dbo.users (username, password, role) VALUES (N'محمود', N'102030', N'مدير عام');
GO

-- جدول حجوزات التذاكر
IF OBJECT_ID(N'dbo.bus_bookings', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.bus_bookings (
        id INT IDENTITY(1,1) PRIMARY KEY,
        code NVARCHAR(50) NOT NULL,
        created_by NVARCHAR(50),
        name NVARCHAR(100) NOT NULL,
        phone NVARCHAR(30),
        passport NVARCHAR(50),
        boarding_from NVARCHAR(50),
        dropoff_to NVARCHAR(50),
        travel_date DATE,
        passenger_count INT,
        reporting_time NVARCHAR(50),
        price NVARCHAR(50),
        price_value DECIMAL(10,2),
        payment_method NVARCHAR(50),
        created_at DATETIME DEFAULT GETDATE()
    );
END;
GO

-- جدول فواتير الشحن
IF OBJECT_ID(N'dbo.cargo_invoices', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.cargo_invoices (
        id INT IDENTITY(1,1) PRIMARY KEY,
        inv_no NVARCHAR(50) NOT NULL,
        invoice_date DATE,
        pay_location NVARCHAR(50),
        paid_status NVARCHAR(30),
        sender_name NVARCHAR(100),
        sender_phone NVARCHAR(30),
        sender_address NVARCHAR(MAX),
        receiver_name NVARCHAR(100),
        receiver_phone NVARCHAR(30),
        receiver_address NVARCHAR(MAX),
        items_json NVARCHAR(MAX),
        grand_total DECIMAL(10,2),
        created_by NVARCHAR(50)
    );
END;
GO

-- جدول الفواتير المالية العامة
IF OBJECT_ID(N'dbo.financial_invoices', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.financial_invoices (
        id INT IDENTITY(1,1) PRIMARY KEY,
        number NVARCHAR(50) NOT NULL,
        invoice_date DATE,
        client_name NVARCHAR(100),
        service_type NVARCHAR(100),
        amount NVARCHAR(50),
        amount_val DECIMAL(10,2),
        status NVARCHAR(30),
        notes NVARCHAR(MAX)
    );
END;
GO

-- جدول المديونيات اليدوية
IF OBJECT_ID(N'dbo.manual_debts', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.manual_debts (
        id INT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(100),
        phone NVARCHAR(30),
        claim_type NVARCHAR(50),
        doc_no NVARCHAR(50),
        amount NVARCHAR(50),
        amount_val DECIMAL(10,2),
        pay_location NVARCHAR(50)
    );
END;
GO