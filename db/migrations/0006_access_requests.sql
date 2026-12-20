CREATE TABLE `access_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`spaceId` text NOT NULL,
	`userId` text NOT NULL,
	`role` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`spaceId`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `access_requests_space_user` ON `access_requests` (`spaceId`,`userId`);--> statement-breakpoint
CREATE INDEX `access_requests_user` ON `access_requests` (`userId`);