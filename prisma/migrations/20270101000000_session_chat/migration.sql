-- Chat de cada tutoría entre el tutor y sus estudiantes, con alertas para los
-- admins. Solo agrega dos tablas; no toca datos.

CREATE TABLE "session_chat_messages" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_chat_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "session_chat_messages_session_id_created_at_idx" ON "session_chat_messages"("session_id", "created_at");

ALTER TABLE "session_chat_messages" ADD CONSTRAINT "session_chat_messages_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "session_chat_messages" ADD CONSTRAINT "session_chat_messages_sender_id_fkey"
    FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "session_chat_messages" ADD CONSTRAINT "session_chat_messages_reviewed_by_id_fkey"
    FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Quién tiene el chat abierto y cuándo se le avisó por última vez.
CREATE TABLE "session_chat_members" (
    "session_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "last_seen_at" TIMESTAMP(3),
    "last_notified_at" TIMESTAMP(3),

    CONSTRAINT "session_chat_members_pkey" PRIMARY KEY ("session_id", "user_id")
);

ALTER TABLE "session_chat_members" ADD CONSTRAINT "session_chat_members_session_id_fkey"
    FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "session_chat_members" ADD CONSTRAINT "session_chat_members_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
