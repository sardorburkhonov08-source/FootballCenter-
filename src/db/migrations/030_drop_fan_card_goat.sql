-- 030: 🪪 Muxlislik kartasidan GOAT va sevimli futbolchi olib tashlandi (egasi talabi)
ALTER TABLE fan_cards DROP COLUMN IF EXISTS goat;
ALTER TABLE fan_cards DROP COLUMN IF EXISTS fav_player;
DELETE FROM settings WHERE key = 'fan_card_goats';
