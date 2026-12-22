-- CreateTable
CREATE TABLE "integration_keys" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "scopes" TEXT[],
    "created_by_id" TEXT,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_request_logs" (
    "id" TEXT NOT NULL,
    "key_id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "query" TEXT,
    "status" INTEGER NOT NULL,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_request_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "integration_keys_key_hash_key" ON "integration_keys"("key_hash");

-- CreateIndex
CREATE INDEX "integration_request_logs_key_id_created_at_idx" ON "integration_request_logs"("key_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "integration_request_logs_created_at_idx" ON "integration_request_logs"("created_at");

-- AddForeignKey
ALTER TABLE "integration_keys" ADD CONSTRAINT "integration_keys_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_request_logs" ADD CONSTRAINT "integration_request_logs_key_id_fkey" FOREIGN KEY ("key_id") REFERENCES "integration_keys"("id") ON DELETE CASCADE ON UPDATE CASCADE;
