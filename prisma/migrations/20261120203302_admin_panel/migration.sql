-- CreateTable
CREATE TABLE "public"."app_settings" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "updatedBy" VARCHAR(255),

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "public"."admin_audit_logs" (
    "id" SERIAL NOT NULL,
    "actorEmail" VARCHAR(255) NOT NULL,
    "action" VARCHAR(100) NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_audit_logs_createdAt_idx" ON "public"."admin_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_actorEmail_createdAt_idx" ON "public"."admin_audit_logs"("actorEmail", "createdAt");
