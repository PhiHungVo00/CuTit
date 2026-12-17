-- Chỉ sau khi tắt cổng, dừng dịch vụ ghi và có bản sao đã kiểm. Không chạy trong luồng triển khai.
-- Mất các lần đồng ý V2, không xóa điểm V1. Nếu cần giữ schema, chỉ tắt cờ thay vì hạ DB.
DO $rollback$
BEGIN
  LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE;
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations) <> 22
     OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at >= 1797391695989) <> 2
     OR NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at = 1797391695989
       AND hash = 'bebf4960cc1a3705f73df7f686a0c48491fb6a4ce4399b269f81b1c12aa8ec85')
     OR NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations WHERE created_at = 1797485087065
       AND hash = '5ad45f7dfe2130958b8db7e62fed1341bdaabf96324c1eefc0202716fe98efb2') THEN
    RAISE EXCEPTION 'expected exact 0020 + 0021 tail';
  END IF;
  DROP TRIGGER event_share_withdraw ON public.private_event_entries;
  DROP TRIGGER event_share_preview ON public.private_event_previews;
  DROP TRIGGER event_share_account ON public.users;
  DROP TRIGGER event_share_member ON public.conversation_members;
  DROP TRIGGER event_share_block ON public.user_blocks;
  DROP TRIGGER event_share_rename ON public.social_profiles;
  DROP TRIGGER event_share_profile_remove ON public.social_profiles;
  DROP TRIGGER event_share_restriction ON public.chat_restrictions;
  DROP TRIGGER event_share_staff ON public.staff_roles;
  DROP FUNCTION public.revoke_private_event_sharing() RESTRICT;
  DROP TABLE public.private_event_sharing RESTRICT;
  DELETE FROM drizzle.__drizzle_migrations WHERE created_at = 1797485087065
    AND hash = '5ad45f7dfe2130958b8db7e62fed1341bdaabf96324c1eefc0202716fe98efb2';
END;
$rollback$;
