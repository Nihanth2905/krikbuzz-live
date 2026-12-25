CREATE TABLE "Subscription" (
 "endpoint" TEXT PRIMARY KEY,
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "keys" JSONB NOT NULL
);
CREATE INDEX "Subscription_userId_idx" ON "Subscription"("userId");
