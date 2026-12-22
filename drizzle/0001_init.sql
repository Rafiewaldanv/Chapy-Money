-- Skema awal Chapy Money versi Vercel.
-- Tabel user, session, account, verification, two_factor mengikuti
-- Better Auth dengan plugin username dan twoFactor.
-- Tabel transactions, budgets, goals adalah data aplikasi per pengguna.
CREATE TABLE IF NOT EXISTS `user` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `email` text NOT NULL,
  `email_verified` integer DEFAULT false NOT NULL,
  `image` text,
  `username` text,
  `display_username` text,
  `two_factor_enabled` integer DEFAULT false,
  `theme` text DEFAULT 'system' NOT NULL,
  `starter_budgets_seeded` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS `user_email_unique` ON `user` (`email`);
CREATE UNIQUE INDEX IF NOT EXISTS `user_username_unique` ON `user` (`username`);
CREATE TABLE IF NOT EXISTS `session` (
  `id` text PRIMARY KEY NOT NULL,
  `expires_at` integer NOT NULL,
  `token` text NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `ip_address` text,
  `user_agent` text,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade
);
CREATE UNIQUE INDEX IF NOT EXISTS `session_token_unique` ON `session` (`token`);
CREATE INDEX IF NOT EXISTS `session_user_id_idx` ON `session` (`user_id`);
CREATE TABLE IF NOT EXISTS `account` (
  `id` text PRIMARY KEY NOT NULL,
  `account_id` text NOT NULL,
  `provider_id` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `access_token` text,
  `refresh_token` text,
  `id_token` text,
  `access_token_expires_at` integer,
  `refresh_token_expires_at` integer,
  `scope` text,
  `password` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `account_user_id_idx` ON `account` (`user_id`);
CREATE TABLE IF NOT EXISTS `verification` (
  `id` text PRIMARY KEY NOT NULL,
  `identifier` text NOT NULL,
  `value` text NOT NULL,
  `expires_at` integer NOT NULL,
  `created_at` integer,
  `updated_at` integer
);
CREATE INDEX IF NOT EXISTS `verification_identifier_idx` ON `verification` (`identifier`);
CREATE TABLE IF NOT EXISTS `two_factor` (
  `id` text PRIMARY KEY NOT NULL,
  `secret` text NOT NULL,
  `backup_codes` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `verified` integer DEFAULT true,
  `failed_verification_count` integer DEFAULT 0,
  `locked_until` integer
);
CREATE INDEX IF NOT EXISTS `two_factor_user_id_idx` ON `two_factor` (`user_id`);
CREATE TABLE IF NOT EXISTS `transactions` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `user_id` text NOT NULL,
  `type` text NOT NULL,
  `amount` integer NOT NULL,
  `category` text NOT NULL,
  `account` text NOT NULL,
  `note` text DEFAULT '' NOT NULL,
  `date` text NOT NULL,
  `is_demo` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `transactions_user_date_idx` ON `transactions` (`user_id`, `date`);
CREATE TABLE IF NOT EXISTS `budgets` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `user_id` text NOT NULL,
  `category` text NOT NULL,
  `monthly_limit` integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS `budgets_user_category` ON `budgets` (`user_id`, `category`);
CREATE TABLE IF NOT EXISTS `goals` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `user_id` text NOT NULL,
  `name` text NOT NULL,
  `target` integer NOT NULL,
  `saved` integer DEFAULT 0 NOT NULL,
  `is_demo` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL
);
CREATE INDEX IF NOT EXISTS `goals_user_idx` ON `goals` (`user_id`);
