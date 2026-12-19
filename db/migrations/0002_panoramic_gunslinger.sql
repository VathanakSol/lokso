CREATE TABLE `contacts` (
	`userId` text NOT NULL,
	`contactId` text NOT NULL,
	`encryptedPublicKey` text NOT NULL,
	PRIMARY KEY(`userId`, `contactId`),
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `audit_events` ADD `subjectId` text;--> statement-breakpoint
ALTER TABLE `space_keys` ADD `senderId` text;--> statement-breakpoint
ALTER TABLE `spaces` ADD `needsNewKey` integer DEFAULT false NOT NULL;