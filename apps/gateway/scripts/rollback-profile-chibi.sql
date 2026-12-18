-- Chỉ hạ sau khi đã tắt chia sẻ, dừng ghi, sao lưu và kiểm bản sao. Giữ điểm, ảnh và quyền V2.
-- Các công thức và quyền theo Hồ sơ V3 sẽ mất; nếu không cần hạ schema, chỉ tắt cổng.
DO $rollback$
BEGIN
  LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE;
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations) <> 23
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at >= 1797485087065) <> 2
     OR NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at = 1797485087065
       AND hash = '13600b040203abd98df12e3fe4eb83d512daad5e94d3f0f85d0200ac061ea6fe')
     OR NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at = 1797502247529
       AND hash = 'd3f765555a70d311ecbf8bb009a4b4e3597be03d20888b3a1c3cfda646a940f8') THEN
    RAISE EXCEPTION 'expected exact 0021 + 0022 tail';
  END IF;
  UPDATE public.private_event_sharing SET chibi = NULL, "grant" = NULL, revision = gen_random_uuid()
    WHERE chibi = 'profile';
  ALTER TABLE public.private_event_sharing DROP CONSTRAINT private_event_sharing_choice_v3_ck;
  ALTER TABLE public.private_event_sharing ADD CONSTRAINT private_event_sharing_choice_ck CHECK (
    (chibi IS NULL AND "grant" IS NULL) OR
    (chibi IS NOT NULL AND chibi IN ('bob','braids','pony','hat') AND "grant" IS NOT NULL AND "grant" ~ '^[0-9a-f]{64}$')
  );
  DROP TABLE public.profile_chibis RESTRICT;
  DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797502247529
    AND hash = 'd3f765555a70d311ecbf8bb009a4b4e3597be03d20888b3a1c3cfda646a940f8';
END;
$rollback$;
