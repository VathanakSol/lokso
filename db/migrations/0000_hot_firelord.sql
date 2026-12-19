CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`actorId` text,
	`spaceId` text,
	`itemId` text,
	`action` text NOT NULL,
	`source` text NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_events_actor_idx` ON `audit_events` (`actorId`,`createdAt`);--> statement-breakpoint
CREATE INDEX `audit_events_space_idx` ON `audit_events` (`spaceId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`spaceId` text NOT NULL,
	`keyVersion` integer NOT NULL,
	`encryptedData` text NOT NULL,
	`createdBy` text,
	`updatedBy` text,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`spaceId`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updatedBy`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `items_space_idx` ON `items` (`spaceId`);--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`resetAt` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`tokenHash` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`stage` text NOT NULL,
	`credentialVersion` integer NOT NULL,
	`expiresAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`userId`);--> statement-breakpoint
CREATE INDEX `sessions_expires_idx` ON `sessions` (`expiresAt`);--> statement-breakpoint
CREATE TABLE `share_links` (
	`id` text PRIMARY KEY NOT NULL,
	`itemId` text NOT NULL,
	`createdBy` text NOT NULL,
	`ciphertext` text NOT NULL,
	`recipientEmail` text,
	`maxOpens` integer NOT NULL,
	`openCount` integer DEFAULT 0 NOT NULL,
	`expiresAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`itemId`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `share_links_item_idx` ON `share_links` (`itemId`);--> statement-breakpoint
CREATE TABLE `space_keys` (
	`spaceId` text NOT NULL,
	`userId` text NOT NULL,
	`keyVersion` integer NOT NULL,
	`wrappedKey` text NOT NULL,
	PRIMARY KEY(`spaceId`, `userId`, `keyVersion`),
	FOREIGN KEY (`spaceId`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `space_members` (
	`spaceId` text NOT NULL,
	`userId` text NOT NULL,
	`role` text NOT NULL,
	`expiresAt` integer,
	`createdAt` integer NOT NULL,
	PRIMARY KEY(`spaceId`, `userId`),
	FOREIGN KEY (`spaceId`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `space_members_user_idx` ON `space_members` (`userId`);--> statement-breakpoint
CREATE TABLE `spaces` (
	`id` text PRIMARY KEY NOT NULL,
	`encryptedName` text NOT NULL,
	`keyVersion` integer DEFAULT 1 NOT NULL,
	`createdBy` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`createdBy`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`kdfSalt` text NOT NULL,
	`kdfMemory` integer NOT NULL,
	`kdfIterations` integer NOT NULL,
	`kdfParallelism` integer NOT NULL,
	`authHash` text NOT NULL,
	`wrappedAccountKey` text NOT NULL,
	`recoveryAuthHash` text NOT NULL,
	`recoveryWrappedAccountKey` text NOT NULL,
	`publicKey` text NOT NULL,
	`wrappedPrivateKey` text NOT NULL,
	`credentialVersion` integer DEFAULT 1 NOT NULL,
	`totpSecret` text,
	`totpConfirmedAt` integer,
	`totpLastStep` integer DEFAULT 0 NOT NULL,
	`createdAt` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);