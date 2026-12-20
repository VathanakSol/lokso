CREATE TABLE `phone_resets` (
	`userId` text PRIMARY KEY NOT NULL,
	`credentialVersion` integer NOT NULL,
	`codeHash` text NOT NULL,
	`codeStart` text NOT NULL,
	`approvedBy` text,
	`readyAt` integer,
	`expiresAt` integer NOT NULL,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
