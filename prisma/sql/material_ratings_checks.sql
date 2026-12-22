-- A material rating is of a tutoring session OR a repaso, never both, never
-- neither; and it is 1 to 5 stars. Also in migration 20261222000000.
ALTER TABLE material_ratings DROP CONSTRAINT IF EXISTS material_ratings_session_xor_event;
ALTER TABLE material_ratings ADD CONSTRAINT material_ratings_session_xor_event
  CHECK ((session_id IS NULL) <> (event_id IS NULL));
ALTER TABLE material_ratings DROP CONSTRAINT IF EXISTS material_ratings_rating_range;
ALTER TABLE material_ratings ADD CONSTRAINT material_ratings_rating_range
  CHECK (rating BETWEEN 1 AND 5);
